/**
 * Creates (or resets the password of) an Admin account.
 *
 *   npm run create-admin -- <username> <password> ["Full name"] [phone]
 */
const bcrypt = require("bcryptjs");
const sql = require("mssql");
const { config } = require("../src/config");

async function main() {
  const [username, password, name = "System Admin", phone = "000000000"] = process.argv.slice(2);
  if (!username || !password) {
    console.log('Usage: npm run create-admin -- <username> <password> ["Full name"] [phone]');
    process.exit(1);
  }
  if (password.length < 6) throw new Error("Password must be at least 6 characters");
  const hash = await bcrypt.hash(password, 10);
  const pool = await new sql.ConnectionPool(config.db).connect();
  const r = await pool
    .request()
    .input("u", sql.VarChar(100), username)
    .input("p", sql.NVarChar(255), hash)
    .input("n", sql.NVarChar(255), name)
    .input("ph", sql.VarChar(50), phone)
    .query(`
      IF EXISTS (SELECT 1 FROM employees WHERE username = @u)
        BEGIN UPDATE employees SET password = @p, role = 'Admin', status = 'Active' WHERE username = @u; SELECT 'updated' AS r; END
      ELSE
        BEGIN INSERT INTO employees (name, username, password, role, phone, status) VALUES (@n, @u, @p, 'Admin', @ph, 'Active'); SELECT 'created' AS r; END`);
  await pool.close();
  console.log(`Admin account "${username}" ${r.recordset[0].r}.`);
}

main().catch((err) => {
  console.error("Failed:", err.message);
  process.exit(1);
});
