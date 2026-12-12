const path = require("path");
const express = require("express");
const cors = require("cors");
const { config } = require("./config");
const { getPool } = require("./db");
const { ah, notFound, errorHandler } = require("./http");
const { authenticate, authorize } = require("./middleware/auth");

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", "loopback");

app.use((req, res, next) => {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "same-origin",
  });
  next();
});
// The UI is served from this same server, so CORS is only needed for other origins listed in CORS_ORIGIN.
if (config.corsOrigins.length) app.use("/api", cors({ origin: config.corsOrigins }));
app.use(express.json({ limit: "200kb" }));

// Health check (public, reveals no server details)
app.get(
  "/api/health",
  ah(async (req, res) => {
    const pool = await getPool();
    await pool.request().query("SELECT 1 AS ok");
    res.json({ status: "ok", database: "connected", time: new Date().toISOString() });
  }),
);

app.use("/api", require("./routes/auth"));
app.use("/api/medicines", authenticate, require("./routes/medicines"));
app.use("/api/categories", authenticate, require("./routes/categories"));
app.use("/api/employees", authenticate, authorize("Admin"), require("./routes/employees"));
app.use("/api/suppliers", authenticate, authorize("Admin", "Manager"), require("./routes/suppliers"));
app.use("/api/purchase-orders", authenticate, authorize("Admin", "Manager"), require("./routes/purchaseOrders"));
app.use("/api/prescriptions", authenticate, authorize("Admin", "Pharmacist"), require("./routes/prescriptions"));
app.use("/api/stock-movements", authenticate, authorize("Admin", "Manager", "Pharmacist"), require("./routes/stockMovements"));
app.use("/api/settings", authenticate, require("./routes/settings"));
app.use("/api", authenticate, require("./routes/sales"));
app.use("/api", authenticate, require("./routes/reports"));
app.use("/api", notFound);

app.use(express.static(path.join(__dirname, "..", "public"), { extensions: ["html"] }));
app.use(errorHandler);

module.exports = app;
