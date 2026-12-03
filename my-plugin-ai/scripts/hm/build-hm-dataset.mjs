// Builds the H&M demo store data from the Kaggle "H&M Personalized Fashion Recommendations"
// dataset (non-commercial / academic use; see docs/HM_DATASET.md).
//
// Unlike the UCI data, the products sold in the order history ARE the shop's products:
// the catalog uses the real H&M product names, colours, descriptions and photos, and the
// article_id is the SKU prefix, so imported orders match shop products without manual matching.
//
// Input (data/hm/, from Kaggle): articles.csv, transactions_train.csv, images/<000>/<id>.jpg
//
// Steps (from my-plugin-ai/):
//   1. node scripts/hm/build-hm-dataset.mjs select     -> data/hm/candidates.txt (image paths to download)
//   2. node scripts/hm/download-hm-images.mjs          -> data/hm/images/... (only the candidates)
//   3. node scripts/hm/build-hm-dataset.mjs build      -> data/hm/hm-catalog.json + data/hm/hm-orders.csv
//
// Options: --products 450  --candidates 700  --from 2020-03-23  --to 2020-09-22
//          --max-orders 60000  --price-factor 590  --per-type 35  --seed 7
//
// Baskets: H&M has no order id. Products one customer bought on one day form one order
// (order id = first 12 chars of customer_id + "_" + date), the usual choice for this dataset.

import fs from "fs";
import path from "path";
import readline from "readline";
import { parse } from "csv-parse/sync";

const DIR = path.join("data", "hm");
const args = parseArgs(process.argv.slice(2));

function parseArgs(argv) {
  const out = {
    step: argv[0],
    products: 450,
    candidates: 700,
    from: "2020-03-23",
    to: "2020-09-22",
    maxOrders: 60000,
    priceFactor: 590,
    perType: 35,
    seed: 7,
  };
  for (let i = 1; i < argv.length; i++) {
    const key = argv[i].replace(/^--/, "").replace(/-(\w)/g, (_, c) => c.toUpperCase());
    if (!(key in out)) throw new Error(`Unknown option ${argv[i]}`);
    out[key] = typeof out[key] === "number" ? Number(argv[++i]) : argv[++i];
  }
  if (!["select", "build"].includes(out.step)) throw new Error("First argument must be select or build");
  return out;
}

// ---- Product mapping ------------------------------------------------------------------

const GENDER = { Ladieswear: "Women", Divided: "Women", Menswear: "Men", Sport: "Unisex" };
const TYPE_DEPARTMENT = {
  Dress: "Dresses", "Jumpsuit/Playsuit": "Dresses",
  Jacket: "Outerwear", Coat: "Outerwear", Blazer: "Outerwear",
  Trousers: "Bottoms", Shorts: "Bottoms", Skirt: "Bottoms", Leggings: "Bottoms",
  Bag: "Bags", Backpack: "Bags",
  "Hat/beanie": "Hats & Caps", "Cap/peaked": "Hats & Caps", "Hat/brim": "Hats & Caps",
};
const GROUP_DEPARTMENT = {
  "Garment Upper body": "Tops",
  "Garment Lower body": "Bottoms",
  "Garment Full body": "Dresses",
  Shoes: "Shoes",
  Accessories: "Accessories",
};
const DEPARTMENT_TAG = {
  Tops: "Tops", Outerwear: "Outerwear", Bottoms: "Bottoms", Dresses: "Dresses",
  Shoes: "Shoes", Bags: "Bags", "Hats & Caps": "Hats & Caps", Accessories: "Accessories",
};
const SIZES = {
  Shoes: ["36", "37", "38", "39", "40", "41", "42"],
  Bags: ["One size"], "Hats & Caps": ["One size"], Accessories: ["One size"],
};
const SKIP_TYPES = new Set(["Underwear bottom", "Bra", "Socks", "Underwear Tights", "Bikini top", "Swimwear bottom",
  "Pyjama set", "Night gown", "Underwear body", "Hair clip", "Hair string", "Hair/alice band", "Unknown"]);

function department(article) {
  return TYPE_DEPARTMENT[article.product_type_name] ?? GROUP_DEPARTMENT[article.product_group_name] ?? null;
}

function eligible(article) {
  return Boolean(GENDER[article.index_group_name] && department(article) && !SKIP_TYPES.has(article.product_type_name));
}

const imagePath = (id) => `images/${id.slice(0, 3)}/${id}.jpg`;
const titleCase = (text) => String(text).toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

function loadArticles() {
  const rows = parse(fs.readFileSync(path.join(DIR, "articles.csv")), { columns: true, skip_empty_lines: true });
  return new Map(rows.map((row) => [row.article_id.padStart(10, "0"), row]));
}

// Streams transactions inside the date window. Columns: t_dat,customer_id,article_id,price,sales_channel_id
async function eachTransaction(onRow) {
  const input = fs.createReadStream(path.join(DIR, "transactions_train.csv"));
  const lines = readline.createInterface({ input, crlfDelay: Infinity });
  let header = true;
  for await (const line of lines) {
    if (header) { header = false; continue; }
    const [date, customer, article, price] = line.split(",");
    if (date < args.from || date > args.to) continue;
    onRow(date, customer, article.padStart(10, "0"), Number(price));
  }
}

// ---- Step 1: pick popular, varied products ------------------------------------------------

async function select() {
  const articles = loadArticles();
  const counts = new Map();
  await eachTransaction((date, customer, id) => {
    if (!counts.has(id)) {
      const article = articles.get(id);
      if (!article || !eligible(article)) return;
    }
    counts.set(id, (counts.get(id) ?? 0) + 1);
  });

  // Most sold first, at most perType products of one product type and one product_code
  // (H&M sells the same model in several colours: keep at most 2 colours per model).
  const perType = new Map();
  const perModel = new Map();
  const picked = [];
  for (const [id] of [...counts.entries()].sort((a, b) => b[1] - a[1])) {
    const article = articles.get(id);
    const type = article.product_type_name;
    const model = article.product_code;
    if ((perType.get(type) ?? 0) >= args.perType || (perModel.get(model) ?? 0) >= 2) continue;
    perType.set(type, (perType.get(type) ?? 0) + 1);
    perModel.set(model, (perModel.get(model) ?? 0) + 1);
    picked.push(id);
    if (picked.length >= args.candidates) break;
  }
  fs.writeFileSync(path.join(DIR, "candidates.txt"), `${picked.map(imagePath).join("\n")}\n`);
  console.log(`${counts.size} eligible products sold between ${args.from} and ${args.to}; wrote ${picked.length} candidates to data/hm/candidates.txt`);
}

// ---- Step 2 (build): catalog + orders -------------------------------------------------------

function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const toPrice = (value) => Math.max(4.99, Math.round(value * args.priceFactor) - 0.01);
const escapeHtml = (text) => String(text ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const csvCell = (value) => (/[",\n]/.test(String(value)) ? `"${String(value).replace(/"/g, '""')}"` : String(value));

function toProduct(id, article, price) {
  const dept = department(article);
  const gender = GENDER[article.index_group_name];
  const color = titleCase(article.colour_group_name);
  const name = titleCase(article.prod_name);
  const title = name.toLowerCase().includes(color.toLowerCase()) ? name : `${name} - ${color}`;
  const sizes = SIZES[dept] ?? ["XS", "S", "M", "L", "XL"];
  const description = article.detail_desc
    ? `<p>${escapeHtml(article.detail_desc)}</p>`
    : `<p>${escapeHtml(article.product_type_name)} in ${escapeHtml(color.toLowerCase())}.</p>`;
  return {
    handle: `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}-${id}`,
    title,
    descriptionHtml: `${description}<h3>Details</h3><ul><li><strong>Type:</strong> ${escapeHtml(article.product_type_name)}</li>`
      + `<li><strong>Colour:</strong> ${escapeHtml(color)}</li><li><strong>Pattern:</strong> ${escapeHtml(article.graphical_appearance_name)}</li>`
      + `<li><strong>Section:</strong> ${escapeHtml(article.section_name)}</li></ul>`
      + "<p><small>Product data and photo: H&amp;M Personalized Fashion Recommendations dataset (Kaggle), used for non-commercial research.</small></p>",
    vendor: `${gender === "Unisex" ? "Sport" : gender} collection`,
    productType: titleCase(article.product_type_name),
    tags: [gender, DEPARTMENT_TAG[dept], titleCase(article.product_type_name), color, "hm-dataset"],
    seo: { title: `${title} | My Favsion`, description: String(article.detail_desc || title).slice(0, 155) },
    metafields: [
      { namespace: "custom", key: "color", type: "single_line_text_field", value: color },
      { namespace: "custom", key: "department", type: "single_line_text_field", value: dept },
      { namespace: "custom", key: "gender", type: "single_line_text_field", value: gender },
      { namespace: "custom", key: "hm_article_id", type: "single_line_text_field", value: id },
    ],
    weightGrams: dept === "Shoes" ? 700 : 300,
    baseSku: `HM-${id}`,
    attributes: { gender, department: dept, color },
    image: { source: "H&M Kaggle", itemId: id, path: imagePath(id), alt: title },
    option: { name: "Size", values: sizes },
    variants: sizes.map((size) => ({
      option: size,
      // One-size products keep the bare HM-<id> SKU, so the product key is always HM-<id>.
      sku: sizes.length === 1 ? `HM-${id}` : `HM-${id}-${size.replace(/\s+/g, "")}`,
      price,
      compareAtPrice: null,
    })),
  };
}

const COLLECTIONS = [
  ["Women", "women", ["Women", "Unisex"]], ["Men", "men", ["Men", "Unisex"]],
  ["Tops", "tops", ["Tops"]], ["Outerwear", "outerwear", ["Outerwear"]], ["Bottoms", "bottoms", ["Bottoms"]],
  ["Dresses", "dresses", ["Dresses"]], ["Shoes", "shoes", ["Shoes"]], ["Bags", "bags", ["Bags"]],
  ["Hats & Caps", "hats-and-caps", ["Hats & Caps"]], ["Accessories", "accessories", ["Accessories"]],
].map(([title, handle, tags]) => ({
  title,
  handle,
  disjunctive: true,
  rules: tags.map((condition) => ({ column: "TAG", relation: "EQUALS", condition })),
  descriptionHtml: `<p>Shop ${title.toLowerCase()}.</p>`,
}));

async function build() {
  const articles = loadArticles();
  const candidates = fs.readFileSync(path.join(DIR, "candidates.txt"), "utf8").split("\n").filter(Boolean);
  // Candidates are in sales order; keep the first N that have a downloaded photo.
  const ids = candidates
    .filter((file) => fs.existsSync(path.join(DIR, file)))
    .map((file) => path.basename(file, ".jpg"))
    .slice(0, args.products);
  if (ids.length === 0) throw new Error("No candidate photos found in data/hm/images. Run download-hm-images.mjs first.");
  const chosen = new Set(ids);

  // Orders: baskets of chosen products per customer and day.
  const baskets = new Map();
  const prices = new Map();
  await eachTransaction((date, customer, id, price) => {
    if (!chosen.has(id)) return;
    const key = `${customer.slice(0, 12)}_${date}`;
    if (!baskets.has(key)) baskets.set(key, { customer: customer.slice(0, 16), date, lines: new Map() });
    const lines = baskets.get(key).lines;
    lines.set(id, (lines.get(id) ?? 0) + 1);
    const list = prices.get(id) ?? [];
    if (list.length < 200) list.push(price);
    prices.set(id, list);
  });

  // Keep every basket with 2+ products (they teach "bought together") and fill the rest
  // with a random sample of single-product baskets, up to maxOrders.
  const random = seededRandom(args.seed);
  const all = [...baskets.entries()];
  const multi = all.filter(([, basket]) => basket.lines.size >= 2);
  const single = all.filter(([, basket]) => basket.lines.size < 2).sort(() => random() - 0.5);
  const kept = [...multi, ...single].slice(0, args.maxOrders).sort((a, b) => a[1].date.localeCompare(b[1].date));

  const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
  const priceOf = new Map(ids.map((id) => [id, toPrice(median(prices.get(id) ?? [0.03]))]));

  const products = ids.map((id) => toProduct(id, articles.get(id), priceOf.get(id)));
  fs.writeFileSync(path.join(DIR, "hm-catalog.json"), `${JSON.stringify({
    store: "My Favsion",
    source: "H&M Personalized Fashion Recommendations (Kaggle, non-commercial research use)",
    generatedFrom: `transactions ${args.from}..${args.to}`,
    products,
    collections: COLLECTIONS,
  }, null, 1)}\n`);

  const header = "order_id,product_code,product_name,quantity,order_date,price,customer_id";
  const out = [header];
  for (const [orderId, basket] of kept) {
    for (const [id, quantity] of basket.lines) {
      const article = articles.get(id);
      out.push([orderId, `HM-${id}`, titleCase(article.prod_name), quantity, basket.date, priceOf.get(id).toFixed(2), basket.customer]
        .map(csvCell).join(","));
    }
  }
  fs.writeFileSync(path.join(DIR, "hm-orders.csv"), `${out.join("\n")}\n`);

  const byDept = {};
  for (const product of products) byDept[product.attributes.department] = (byDept[product.attributes.department] ?? 0) + 1;
  console.log(`Catalog: ${products.length} products`, byDept);
  console.log(`Orders: ${kept.length} kept (${multi.length} with 2+ products) of ${baskets.size} baskets; ${out.length - 1} lines`);
}

await (args.step === "select" ? select() : build());
