// Trains one shop from the command line with the same code as the Train button
// (app/training.server.js), using the shop's offline session for the Admin API.
//
// Usage (from my-plugin-ai/):
//   node --import ./scripts/lib/register-app-imports.mjs scripts/demo/train-shop.mjs --shop <shop> [--strategy fpgrowth]

import process from "node:process";
import prisma from "../../app/db.server.js";
import { runTraining } from "../../app/training.server.js";

const arg = (name) => {
  const index = process.argv.indexOf(name);
  return index > 0 ? process.argv[index + 1] : null;
};
const shop = arg("--shop");
if (!shop) throw new Error("--shop is required");
const strategy = arg("--strategy");

const session = await prisma.session.findFirst({ where: { shop, isOnline: false } });
if (!session) throw new Error(`No offline session for ${shop}`);
const admin = {
  graphql: (query, { variables } = {}) =>
    fetch(`https://${shop}/admin/api/2025-10/graphql.json`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": session.accessToken },
      body: JSON.stringify({ query, variables }),
    }),
};

try {
  if (strategy) {
    await prisma.shopSettings.upsert({ where: { shop }, update: { strategy }, create: { shop, strategy } });
  }
  const response = await runTraining({ shop, adminForSync: admin });
  const body = await response.json();
  console.log(body.success ? body.stats : body);
} finally {
  await prisma.$disconnect();
}
