const sql = require("mssql");
const { config } = require("./config");

let poolPromise;

/** Returns the shared, connected connection pool (reconnects if it dropped). */
async function getPool() {
  if (poolPromise) {
    const pool = await poolPromise;
    if (pool.connected) return pool;
    poolPromise = undefined;
  }
  const pool = new sql.ConnectionPool(config.db);
  poolPromise = pool.connect().catch(async (err) => {
    poolPromise = undefined;
    await pool.close().catch(() => {});
    throw err;
  });
  return poolPromise;
}

/**
 * Runs a parameterised query.
 * params: { name: [sql.Type, value] } – every value goes through mssql parameters.
 */
async function query(text, params = {}, executor) {
  const request = executor ? new sql.Request(executor) : (await getPool()).request();
  for (const [name, [type, value]] of Object.entries(params)) request.input(name, type, value);
  const result = await request.query(text);
  return result;
}

/** Runs fn(tx) inside a transaction; commits on success, rolls back on error. */
async function withTransaction(fn) {
  const pool = await getPool();
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const out = await fn(tx);
    await tx.commit();
    return out;
  } catch (err) {
    try {
      await tx.rollback();
    } catch {
      /* already rolled back by SQL Server */
    }
    throw err;
  }
}

module.exports = { sql, getPool, query, withTransaction };
