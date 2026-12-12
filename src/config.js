const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env"), quiet: true });

const num = (v, d) => (v === undefined || v === "" ? d : Number(v));

const config = {
  port: num(process.env.PORT, 5000),
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || "8h",
  corsOrigins: (process.env.CORS_ORIGIN || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  db: {
    user: process.env.DB_USER || "sa",
    password: process.env.DB_PASSWORD,
    server: process.env.DB_SERVER || "127.0.0.1",
    database: process.env.DB_NAME || "pharmacy_db",
    port: num(process.env.DB_PORT, 1433),
    connectionTimeout: num(process.env.DB_CONNECTION_TIMEOUT_MS, 15000),
    requestTimeout: num(process.env.DB_REQUEST_TIMEOUT_MS, 15000),
    pool: { max: num(process.env.DB_POOL_MAX, 10), min: 0, idleTimeoutMillis: 30000 },
    options: {
      encrypt: process.env.DB_ENCRYPT === "true",
      trustServerCertificate: process.env.DB_TRUST_CERT !== "false",
      enableArithAbort: true,
    },
  },
};

function assertConfig() {
  const missing = [];
  if (!config.jwtSecret || config.jwtSecret.length < 16) missing.push("JWT_SECRET (at least 16 characters)");
  if (!config.db.password) missing.push("DB_PASSWORD");
  if (missing.length) {
    throw new Error(`Missing configuration in .env: ${missing.join(", ")}. See .env.example.`);
  }
}

module.exports = { config, assertConfig };
