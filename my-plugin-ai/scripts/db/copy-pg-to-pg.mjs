// Moves the app's data from one Postgres database to another through a local backup, for when the
// old database must be deleted before the new one can exist (Render allows one free database).
// Database URLs are read from .env.dbmove (git-ignored), never from the command line:
//   OLD_PG_URL=postgresql://...   (External Database URL of the old database)
//   NEW_PG_URL=postgresql://...   (External Database URL of the new database)
//
// Usage (from my-plugin-ai/):
//   node scripts/db/copy-pg-to-pg.mjs dump      old database -> backup/dbmove/<Table>.json
//   node scripts/db/copy-pg-to-pg.mjs restore   backup -> new database (deploy the app to it first,
//                                               so the tables exist; existing rows are replaced)

import fs from "node:fs";
import path from "node:path";
import pg from "pg";

const TABLES = [
    "Session",
    "ShopSettings",
    "CsvImport",
    "CsvProduct",
    "OrderHistory",
    "RecommendationRule",
    "RecommendationEvent",
];
const BATCH = 500;
const DIR = "backup/dbmove";

function readEnv(file) {
    const env = {};
    for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
        const m = line.match(/^\s*([A-Z_]+)\s*=\s*"?([^"]*)"?\s*$/);
        if (m) env[m[1]] = m[2];
    }
    return env;
}

const connect = async (url) => {
    if (!url) throw new Error("Missing database URL in .env.dbmove");
    const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
    await client.connect();
    return client;
};

async function dump(url) {
    const db = await connect(url);
    fs.mkdirSync(DIR, { recursive: true });
    try {
        for (const table of TABLES) {
            const { rows } = await db.query(`SELECT * FROM "${table}"`);
            fs.writeFileSync(path.join(DIR, `${table}.json`), JSON.stringify(rows));
            console.log(`${table}: ${rows.length} rows saved`);
        }
    } finally {
        await db.end();
    }
}

async function restore(url) {
    const db = await connect(url);
    try {
        const cols = async (table) =>
            new Map(
                (
                    await db.query(
                        "select column_name, data_type from information_schema.columns where table_schema='public' and table_name=$1",
                        [table],
                    )
                ).rows.map((r) => [r.column_name, r.data_type]),
            );
        await db.query("BEGIN");
        for (const table of [...TABLES].reverse()) await db.query(`DELETE FROM "${table}"`);
        for (const table of TABLES) {
            const rows = JSON.parse(fs.readFileSync(path.join(DIR, `${table}.json`), "utf8"));
            const types = await cols(table);
            if (!types.size) throw new Error(`New database has no table ${table}: deploy the app to it first`);
            for (let i = 0; i < rows.length; i += BATCH) {
                const chunk = rows.slice(i, i + BATCH);
                const use = Object.keys(chunk[0]).filter((c) => types.has(c));
                const values = [];
                const tuples = chunk.map(
                    (row) =>
                        `(${use
                            .map((c) => {
                                const v = row[c];
                                values.push(v !== null && typeof v === "object" ? JSON.stringify(v) : v);
                                return `$${values.length}`;
                            })
                            .join(",")})`,
                );
                await db.query(
                    `INSERT INTO "${table}" (${use.map((c) => `"${c}"`).join(",")}) VALUES ${tuples.join(",")}`,
                    values,
                );
            }
            const count = Number((await db.query(`SELECT count(*) FROM "${table}"`)).rows[0].count);
            console.log(`${table}: ${count}/${rows.length} rows restored`);
            if (count !== rows.length) throw new Error(`${table}: row count mismatch`);
        }
        const seqs = (
            await db.query(
                "select table_name, column_name, pg_get_serial_sequence('\"'||table_name||'\"', column_name) seq from information_schema.columns where table_schema='public' and column_default like 'nextval%'",
            )
        ).rows;
        for (const { table_name: t, column_name: c, seq } of seqs) {
            if (seq) await db.query(`SELECT setval('${seq}', GREATEST((SELECT COALESCE(MAX("${c}"),0) FROM "${t}"),1))`);
        }
        await db.query("COMMIT");
        console.log("Done.");
    } catch (error) {
        await db.query("ROLLBACK").catch(() => {});
        throw error;
    } finally {
        await db.end();
    }
}

const mode = process.argv[2];
const env = readEnv(".env.dbmove");
(mode === "dump" ? dump(env.OLD_PG_URL) : mode === "restore" ? restore(env.NEW_PG_URL) : Promise.reject(new Error("Use: dump | restore")))
    .catch((error) => {
        console.error(error.message);
        process.exit(1);
    });
