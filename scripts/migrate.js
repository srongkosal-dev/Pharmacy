/**
 * Creates the database if needed, then runs database/schema.sql and every
 * database/migrations/*.sql file in name order. All scripts are idempotent.
 *
 *   npm run migrate
 */
const fs = require("fs");
const path = require("path");
const sql = require("mssql");
const { config, assertConfig } = require("../src/config");

const dir = path.join(__dirname, "..", "database");
const files = [
  path.join(dir, "schema.sql"),
  ...fs
    .readdirSync(path.join(dir, "migrations"))
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => path.join(dir, "migrations", f)),
];

const batches = (text) =>
  text
    .split(/^\s*GO\s*$/im)
    .map((b) => b.trim())
    .filter(Boolean);

async function main() {
  if (!config.db.password) assertConfig();
  const dbName = config.db.database;
  if (!/^[A-Za-z0-9_]+$/.test(dbName)) throw new Error("DB_NAME may only contain letters, digits and _");

  const master = await new sql.ConnectionPool({ ...config.db, database: "master" }).connect();
  await master.request().query(`IF DB_ID(N'${dbName}') IS NULL CREATE DATABASE [${dbName}]`);
  await master.close();

  const pool = await new sql.ConnectionPool({ ...config.db, requestTimeout: 120000 }).connect();
  for (const file of files) {
    for (const batch of batches(fs.readFileSync(file, "utf8"))) await pool.request().batch(batch);
    console.log(`✔ ${path.relative(dir, file)}`);
  }
  await pool.close();
  console.log(`Database "${dbName}" is up to date.`);
}

main().catch((err) => {
  console.error("Migration failed:", err.message);
  process.exit(1);
});
