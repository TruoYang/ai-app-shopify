// Copies a shop's offline session from the production Postgres (Render) into the local SQLite
// database, so local scripts (catalog seeding, demo orders, training, replay) can call the
// Admin API of a store where the app was installed through the deployed app.
//
// Usage (from my-plugin-ai/):
//   $env:PG_URL = "<Render External Database URL>"
//   npm run db:pull-session -- --shop stylee-yq09h1ad.myshopify.com
//   Remove-Item Env:PG_URL

import process from "node:process";
import pg from "pg";
import prisma from "../../app/db.server.js";

const shopIndex = process.argv.indexOf("--shop");
const shop = shopIndex > 0 ? process.argv[shopIndex + 1] : null;
if (!shop) throw new Error("--shop is required");
if (!process.env.PG_URL) throw new Error("Set PG_URL to the Render Postgres External Database URL");

const client = new pg.Client({ connectionString: process.env.PG_URL, ssl: { rejectUnauthorized: false } });
await client.connect();
try {
  const { rows } = await client.query('SELECT * FROM "Session" WHERE "shop" = $1 AND "isOnline" = false', [shop]);
  if (rows.length === 0) throw new Error(`No offline session for ${shop} on the server. Install the app on that store and open it once.`);
  for (const row of rows) {
    const data = { ...row, userId: row.userId == null ? null : BigInt(row.userId) };
    await prisma.session.upsert({ where: { id: row.id }, update: data, create: data });
  }
  console.log(`Copied ${rows.length} session(s) for ${shop} (scopes: ${rows[0].scope}).`);
} finally {
  await client.end();
  await prisma.$disconnect();
}
