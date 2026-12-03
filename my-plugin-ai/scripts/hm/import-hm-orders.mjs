// Imports data/hm/hm-orders.csv into the app's order history for one shop, with the same code
// the Data page uses (app/csv-import.server.js). The product codes (HM-<article_id>) are the
// shop's SKU prefixes, so no matching on the Data > Match page is needed.
//
// Usage (from my-plugin-ai/):
//   node --import ./scripts/lib/register-app-imports.mjs scripts/hm/import-hm-orders.mjs --shop stylee-yq09h1ad.myshopify.com

import fs from "fs";
import process from "node:process";
import prisma from "../../app/db.server.js";
import { importCsvOrders } from "../../app/csv-import.server.js";

const shopIndex = process.argv.indexOf("--shop");
const shop = shopIndex > 0 ? process.argv[shopIndex + 1] : null;
if (!shop) throw new Error("--shop is required");

const path = "data/hm/hm-orders.csv";
const file = new File([fs.readFileSync(path)], "hm-orders.csv", { type: "text/csv" });
try {
  const result = await importCsvOrders({
    shop,
    file,
    fileName: "hm-orders.csv",
    delimiter: ",",
    columnMap: {
      orderId: "order_id",
      productCode: "product_code",
      productName: "product_name",
      quantity: "quantity",
      date: "order_date",
      price: "price",
      customerId: "customer_id",
    },
    dateFormat: "iso",
    mode: "replace",
  });
  console.log(result);
} finally {
  await prisma.$disconnect();
}
