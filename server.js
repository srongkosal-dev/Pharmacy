const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env") });
const express = require("express");
const sql = require("mssql");
const cors = require("cors");
const bodyParser = require("body-parser");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

const app = express();
app.use(cors());
app.use(bodyParser.json());

// ===================================================
// 🔌 DATABASE CONNECTION CONFIG
// ===================================================
const config = {
  user: process.env.DB_USER || "sa",
  password: process.env.DB_PASSWORD,
  server: process.env.DB_SERVER || "127.0.0.1",
  database: process.env.DB_NAME || "pharmacy_db",
  port: Number(process.env.DB_PORT || 1433),
  connectionTimeout: Number(process.env.DB_CONNECTION_TIMEOUT_MS || 15000),
  requestTimeout: Number(process.env.DB_REQUEST_TIMEOUT_MS || 15000),
  pool: {
    max: Number(process.env.DB_POOL_MAX || 10),
    min: 0,
    idleTimeoutMillis: 30000,
  },
  options: {
    encrypt: false,
    trustServerCertificate: true,
    enableArithAbort: true,
  },
};

// ===================================================
// 🔗 GET CONNECTION
// ===================================================
let poolPromise;

async function getConnection() {
  if (!config.password) {
    throw new Error(
      "Missing DB_PASSWORD. Set the SQL Server login password in the project .env file.",
    );
  }

  if (poolPromise) {
    const existingPool = await poolPromise;
    if (existingPool.connected) return existingPool;
    poolPromise = undefined;
  }

  const pool = new sql.ConnectionPool(config);
  console.log("Connecting to SQL Server...");
  poolPromise = pool.connect().catch(async (err) => {
    poolPromise = undefined;
    await pool.close().catch(() => {});
    console.error("Database connection error:", err.code || err.message);
    throw err;
  });

  const connectedPool = await poolPromise;
  console.log("Database connected successfully!");
  return connectedPool;
}

// ===================================================
// 🔐 MIDDLEWARE
// ===================================================
const authenticate = (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ error: "No token provided" });
  }
  const token = authHeader.split(" ")[1];
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decoded;
    next();
  } catch (err) {
    return res.status(403).json({ error: "Invalid or expired token" });
  }
};

const authorize = (...allowedRoles) => {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: "Unauthenticated" });
    if (!allowedRoles.includes(req.user.role)) {
      return res
        .status(403)
        .json({ error: "Access denied: insufficient permissions" });
    }
    next();
  };
};

const validateId = (req, res, next) => {
  const id = req.params.id;
  if (!id || isNaN(parseInt(id)) || parseInt(id) <= 0) {
    return res
      .status(400)
      .json({ error: "Invalid ID – must be a positive integer" });
  }
  req.params.id = parseInt(id);
  next();
};

// ===================================================
// 🔑 LOGIN
// ===================================================
app.post("/api/login", async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: "Username and password required" });
  }
  try {
    const pool = await getConnection();
    const result = await pool
      .request()
      .input("username", sql.VarChar, username)
      .query(
        "SELECT id, username, password, role, status FROM employees WHERE username = @username",
      );
    if (result.recordset.length === 0) {
      return res.status(401).json({ error: "Invalid credentials" });
    }
    const user = result.recordset[0];
    if (user.status !== "Active") {
      return res.status(403).json({ error: "Account is inactive" });
    }
    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ error: "Invalid credentials" });
    }
    const token = jwt.sign(
      { id: user.id, username: user.username, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: "8h" },
    );
    res.json({
      message: "Login successful",
      token,
      user: { id: user.id, username: user.username, role: user.role },
    });
  } catch (err) {
    console.error("Login error:", err);
    res.status(500).json({ error: err.message });
  }
});

// ===================================================
// 💊 MEDICINES
// ===================================================
app.get("/api/medicines", authenticate, async (req, res) => {
  try {
    const pool = await getConnection();
    const result = await pool
      .request()
      .query("SELECT * FROM dbo.medicines ORDER BY id DESC");
    res.json(result.recordset);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/medicines/:id", authenticate, validateId, async (req, res) => {
  try {
    const pool = await getConnection();
    const request = pool.request();
    request.input("id", sql.Int, req.params.id);
    const result = await request.query(
      "SELECT * FROM dbo.medicines WHERE id = @id",
    );
    if (result.recordset.length === 0)
      return res.status(404).json({ error: "Medicine not found" });
    res.json(result.recordset[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post(
  "/api/medicines",
  authenticate,
  authorize("Admin", "Manager"),
  async (req, res) => {
    const { name, price, qty, expiry_date } = req.body;
    if (!name || !price || !qty || !expiry_date) {
      return res.status(400).json({ error: "All fields are required" });
    }
    try {
      const pool = await getConnection();
      const request = pool.request();
      request.input("name", sql.VarChar, name);
      request.input("price", sql.Decimal(10, 2), price);
      request.input("qty", sql.Int, qty);
      request.input("expiry_date", sql.Date, expiry_date);
      const result = await request.query(
        `INSERT INTO dbo.medicines (name, price, qty, expiry_date) 
       VALUES (@name, @price, @qty, @expiry_date);
       SELECT SCOPE_IDENTITY() AS id;`,
      );
      res.json({
        message: "✅ Medicine added successfully",
        id: result.recordset[0].id,
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

app.put(
  "/api/medicines/:id",
  authenticate,
  authorize("Admin", "Manager"),
  validateId,
  async (req, res) => {
    const { name, price, qty, expiry_date } = req.body;
    const id = req.params.id;
    try {
      const pool = await getConnection();
      const request = pool.request();
      request.input("id", sql.Int, id);
      request.input("name", sql.VarChar, name);
      request.input("price", sql.Decimal(10, 2), price);
      request.input("qty", sql.Int, qty);
      request.input("expiry_date", sql.Date, expiry_date);
      await request.query(
        `UPDATE dbo.medicines SET name = @name, price = @price, qty = @qty, expiry_date = @expiry_date WHERE id = @id`,
      );
      res.json({ message: "✅ Medicine updated successfully" });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

app.delete(
  "/api/medicines/:id",
  authenticate,
  authorize("Admin", "Manager"),
  validateId,
  async (req, res) => {
    try {
      const pool = await getConnection();
      const request = pool.request();
      request.input("id", sql.Int, req.params.id);
      await request.query("DELETE FROM dbo.medicines WHERE id = @id");
      res.json({ message: "✅ Medicine deleted successfully" });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

// ===================================================
// 👥 EMPLOYEES
// ===================================================
app.get(
  "/api/employees",
  authenticate,
  authorize("Admin"),
  async (req, res) => {
    try {
      const pool = await getConnection();
      const result = await pool
        .request()
        .query(
          "SELECT id, name, username, role, phone, status FROM employees ORDER BY id DESC",
        );
      res.json(result.recordset);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

app.post(
  "/api/employees",
  authenticate,
  authorize("Admin"),
  async (req, res) => {
    const { name, username, password, role, phone } = req.body;
    if (!name || !username || !password || !role || !phone) {
      return res.status(400).json({ error: "All fields are required" });
    }
    try {
      const hashedPassword = await bcrypt.hash(password, 10);
      const pool = await getConnection();
      const request = pool.request();
      request.input("name", sql.VarChar, name);
      request.input("username", sql.VarChar, username);
      request.input("password", sql.VarChar, hashedPassword);
      request.input("role", sql.VarChar, role);
      request.input("phone", sql.VarChar, phone);
      await request.query(
        `INSERT INTO employees (name, username, password, role, phone, status) 
       VALUES (@name, @username, @password, @role, @phone, 'Active')`,
      );
      res.json({ message: "Employee registered successfully!" });
    } catch (err) {
      if (
        err.message.includes("UNIQUE KEY") ||
        err.message.includes("duplicate")
      ) {
        res.status(400).json({ error: "Username or phone already exists!" });
      } else {
        res.status(500).json({ error: err.message });
      }
    }
  },
);

app.put(
  "/api/employees/:id",
  authenticate,
  authorize("Admin"),
  validateId,
  async (req, res) => {
    const { name, username, role, phone, status } = req.body;
    const id = req.params.id;
    try {
      const pool = await getConnection();
      const request = pool.request();
      request.input("id", sql.Int, id);
      request.input("name", sql.VarChar, name);
      request.input("username", sql.VarChar, username);
      request.input("role", sql.VarChar, role);
      request.input("phone", sql.VarChar, phone);
      request.input("status", sql.VarChar, status);
      await request.query(
        `UPDATE employees SET name = @name, username = @username, role = @role, phone = @phone, status = @status WHERE id = @id`,
      );
      res.json({ message: "✅ Employee updated successfully" });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

app.delete(
  "/api/employees/:id",
  authenticate,
  authorize("Admin"),
  validateId,
  async (req, res) => {
    try {
      const pool = await getConnection();
      const id = req.params.id;
      const checkInv = await pool
        .request()
        .input("id", sql.Int, id)
        .query(
          "SELECT COUNT(*) AS count FROM invoices WHERE employee_id = @id",
        );
      if (checkInv.recordset[0].count > 0) {
        return res.status(400).json({
          error:
            "Cannot delete employee with existing invoices. Reassign or delete invoices first.",
        });
      }
      await pool
        .request()
        .input("id", sql.Int, id)
        .query("DELETE FROM employees WHERE id = @id");
      res.json({ message: "✅ Employee deleted successfully" });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

// ===================================================
// 🛒 CHECKOUT
// ===================================================
app.post("/api/checkout", authenticate, async (req, res) => {
  const { cartItems, totalAmount } = req.body;
  const employee_id = req.user.id;
  if (!cartItems || cartItems.length === 0) {
    return res.status(400).json({ error: "Cart is empty" });
  }
  const invoice_no = `INV-${Date.now()}`;
  const sale_date = new Date().toISOString().split("T")[0];
  const transaction = new sql.Transaction();
  try {
    await transaction.begin();
    const invoiceRequest = new sql.Request(transaction);
    invoiceRequest.input("invoice_no", sql.VarChar, invoice_no);
    invoiceRequest.input("employee_id", sql.Int, employee_id);
    invoiceRequest.input("sale_date", sql.Date, sale_date);
    invoiceRequest.input("total_amount", sql.Decimal(10, 2), totalAmount);
    const invoiceResult = await invoiceRequest.query(`
      INSERT INTO invoices (invoice_no, employee_id, sale_date, total_amount)
      OUTPUT INSERTED.id
      VALUES (@invoice_no, @employee_id, @sale_date, @total_amount)
    `);
    const newInvoiceId = invoiceResult.recordset[0].id;
    for (const item of cartItems) {
      const checkStockReq = new sql.Request(transaction);
      checkStockReq.input("med_id", sql.Int, item.id);
      const stockRes = await checkStockReq.query(
        "SELECT qty, name FROM medicines WHERE id = @med_id",
      );
      const currentStock = stockRes.recordset[0];
      if (!currentStock || currentStock.qty < item.qty) {
        throw new Error(`⚠️ Insufficient stock for [${item.name}]`);
      }
      const detailRequest = new sql.Request(transaction);
      const subtotal = item.price * item.qty;
      detailRequest.input("invoice_id", sql.Int, newInvoiceId);
      detailRequest.input("medicine_id", sql.Int, item.id);
      detailRequest.input("medicine_name", sql.VarChar, item.name);
      detailRequest.input("price", sql.Decimal(10, 2), item.price);
      detailRequest.input("qty", sql.Int, item.qty);
      detailRequest.input("subtotal", sql.Decimal(10, 2), subtotal);
      await detailRequest.query(`
        INSERT INTO invoice_details (invoice_id, medicine_id, medicine_name, price, qty, subtotal)
        VALUES (@invoice_id, @medicine_id, @medicine_name, @price, @qty, @subtotal)
      `);
      const updateStockReq = new sql.Request(transaction);
      updateStockReq.input("med_id", sql.Int, item.id);
      updateStockReq.input("sell_qty", sql.Int, item.qty);
      await updateStockReq.query(
        "UPDATE medicines SET qty = qty - @sell_qty WHERE id = @med_id",
      );
    }
    await transaction.commit();
    res.json({ message: "Checkout successful!", invoice_no });
  } catch (err) {
    await transaction.rollback();
    res.status(500).json({ error: err.message });
  }
});

// ===================================================
// 📊 SALES - CORRECT ROUTE ORDER (CRITICAL!)
// ===================================================

// ✅ 1. GET all sales
app.get("/api/sales", authenticate, async (req, res) => {
  try {
    const pool = await getConnection();
    const query = `
      SELECT i.id, i.invoice_no, i.sale_date, i.total_amount,
        STRING_AGG(CONCAT(id.medicine_name, ' (x', id.qty, ')'), ', ') AS items_summary
      FROM invoices i
      INNER JOIN invoice_details id ON i.id = id.invoice_id
      GROUP BY i.id, i.invoice_no, i.sale_date, i.total_amount
      ORDER BY i.id DESC
    `;
    const result = await pool.request().query(query);
    res.json(result.recordset);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ✅ 2. Get invoice by invoice_no (string) - SPECIFIC PATH
app.get("/api/sales/by-invoice/:invoice_no", authenticate, async (req, res) => {
  try {
    console.log("📨 Fetching invoice by number:", req.params.invoice_no);

    const pool = await getConnection();
    const request = pool.request();
    request.input("invoice_no", sql.VarChar, req.params.invoice_no);

    const invoiceResult = await request.query(
      "SELECT * FROM invoices WHERE invoice_no = @invoice_no",
    );

    if (invoiceResult.recordset.length === 0) {
      return res.status(404).json({ error: "Invoice not found" });
    }

    const invoice = invoiceResult.recordset[0];

    const detailsRequest = pool.request();
    detailsRequest.input("invoice_id", sql.Int, invoice.id);
    const detailsResult = await detailsRequest.query(
      "SELECT * FROM invoice_details WHERE invoice_id = @invoice_id",
    );

    res.json({
      invoice: invoice,
      details: detailsResult.recordset,
    });
  } catch (err) {
    console.error("Error fetching invoice by number:", err);
    res.status(500).json({ error: err.message });
  }
});

// ✅ 3. Daily sales - MUST BE BEFORE /:id !
app.get(
  "/api/sales/daily",
  authenticate,
  authorize("Admin", "Manager", "Cashier"),
  async (req, res) => {
    try {
      console.log("📊 Fetching daily sales...");
      const pool = await getConnection();
      const query = `
      SELECT CAST(sale_date AS DATE) as date,
        COUNT(*) as total_invoices,
        SUM(total_amount) as total_revenue,
        AVG(total_amount) as average_sale
      FROM invoices
      GROUP BY CAST(sale_date AS DATE)
      ORDER BY date DESC
    `;
      const result = await pool.request().query(query);
      res.json(result.recordset);
    } catch (err) {
      console.error("Error fetching daily sales:", err);
      res.status(500).json({ error: err.message });
    }
  },
);

// ✅ 4. Get invoice by numeric ID - MUST BE LAST!
app.get("/api/sales/:id", authenticate, validateId, async (req, res) => {
  try {
    console.log("📄 Fetching invoice by ID:", req.params.id);

    const pool = await getConnection();
    const invoiceReq = pool.request();
    invoiceReq.input("id", sql.Int, req.params.id);
    const invoice = await invoiceReq.query(
      "SELECT * FROM invoices WHERE id = @id",
    );
    if (invoice.recordset.length === 0)
      return res.status(404).json({ error: "Invoice not found" });
    const detailsReq = pool.request();
    detailsReq.input("invoice_id", sql.Int, req.params.id);
    const details = await detailsReq.query(
      "SELECT * FROM invoice_details WHERE invoice_id = @invoice_id",
    );
    res.json({ invoice: invoice.recordset[0], details: details.recordset });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ===================================================
// 📊 REPORTS
// ===================================================
app.get(
  "/api/reports/sales-monthly",
  authenticate,
  authorize("Admin", "Manager"),
  async (req, res) => {
    try {
      const pool = await getConnection();
      const query = `
      SELECT YEAR(sale_date) as year, MONTH(sale_date) as month,
        COUNT(*) as total_invoices,
        SUM(total_amount) as total_revenue
      FROM invoices
      GROUP BY YEAR(sale_date), MONTH(sale_date)
      ORDER BY year DESC, month DESC
    `;
      const result = await pool.request().query(query);
      res.json(result.recordset);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

app.get(
  "/api/reports/inventory-value",
  authenticate,
  authorize("Admin", "Manager"),
  async (req, res) => {
    try {
      const pool = await getConnection();
      const result = await pool
        .request()
        .query("SELECT SUM(price * qty) as total_value FROM medicines");
      res.json({ totalValue: result.recordset[0].total_value || 0 });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

app.get(
  "/api/reports/top-selling",
  authenticate,
  authorize("Admin", "Manager"),
  async (req, res) => {
    try {
      const pool = await getConnection();
      const query = `
      SELECT TOP 10
        id.medicine_name,
        SUM(id.qty) as total_sold,
        SUM(id.subtotal) as total_revenue
      FROM invoice_details id
      GROUP BY id.medicine_name
      ORDER BY total_sold DESC
    `;
      const result = await pool.request().query(query);
      res.json(result.recordset);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

app.get("/api/inventory/low-stock", authenticate, async (req, res) => {
  try {
    const pool = await getConnection();
    const query = `
      SELECT id, name, qty, expiry_date,
        CASE WHEN qty <= 10 THEN 'Critical' WHEN qty <= 20 THEN 'Low' ELSE 'OK' END as stock_status
      FROM medicines
      WHERE qty <= 20
      ORDER BY qty ASC
    `;
    const result = await pool.request().query(query);
    res.json(result.recordset);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ===================================================
// 🏢 SUPPLIERS
// ===================================================
app.get(
  "/api/suppliers",
  authenticate,
  authorize("Admin", "Manager"),
  async (req, res) => {
    try {
      const pool = await getConnection();
      const result = await pool
        .request()
        .query("SELECT * FROM suppliers ORDER BY id DESC");
      res.json(result.recordset);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

app.post(
  "/api/suppliers",
  authenticate,
  authorize("Admin", "Manager"),
  async (req, res) => {
    const { name, contact, phone, email, address } = req.body;
    if (!name) return res.status(400).json({ error: "Name is required" });
    try {
      const pool = await getConnection();
      const request = pool.request();
      request.input("name", sql.VarChar, name);
      request.input("contact", sql.VarChar, contact || null);
      request.input("phone", sql.VarChar, phone || null);
      request.input("email", sql.VarChar, email || null);
      request.input("address", sql.VarChar, address || null);
      await request.query(
        `INSERT INTO suppliers (name, contact, phone, email, address) 
       VALUES (@name, @contact, @phone, @email, @address)`,
      );
      res.json({ message: "Supplier added successfully" });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

app.put(
  "/api/suppliers/:id",
  authenticate,
  authorize("Admin", "Manager"),
  validateId,
  async (req, res) => {
    const { name, contact, phone, email, address } = req.body;
    const id = req.params.id;
    try {
      const pool = await getConnection();
      const request = pool.request();
      request.input("id", sql.Int, id);
      request.input("name", sql.VarChar, name);
      request.input("contact", sql.VarChar, contact || null);
      request.input("phone", sql.VarChar, phone || null);
      request.input("email", sql.VarChar, email || null);
      request.input("address", sql.VarChar, address || null);
      await request.query(
        `UPDATE suppliers SET name = @name, contact = @contact, phone = @phone, email = @email, address = @address WHERE id = @id`,
      );
      res.json({ message: "Supplier updated successfully" });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

app.delete(
  "/api/suppliers/:id",
  authenticate,
  authorize("Admin", "Manager"),
  validateId,
  async (req, res) => {
    try {
      const pool = await getConnection();
      const id = req.params.id;
      const check = await pool
        .request()
        .input("id", sql.Int, id)
        .query(
          "SELECT COUNT(*) AS count FROM purchase_orders WHERE supplier_id = @id",
        );
      if (check.recordset[0].count > 0) {
        return res.status(400).json({
          error: "Cannot delete supplier with existing purchase orders.",
        });
      }
      await pool
        .request()
        .input("id", sql.Int, id)
        .query("DELETE FROM suppliers WHERE id = @id");
      res.json({ message: "Supplier deleted successfully" });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

// ===================================================
// 📋 PURCHASE ORDERS
// ===================================================
app.post(
  "/api/purchase-orders",
  authenticate,
  authorize("Manager"),
  async (req, res) => {
    const { supplier_id, items, notes } = req.body;
    if (!supplier_id || !items || items.length === 0) {
      return res.status(400).json({ error: "Supplier and items are required" });
    }
    const employee_id = req.user.id;
    const transaction = new sql.Transaction();
    try {
      await transaction.begin();
      const headerReq = new sql.Request(transaction);
      headerReq.input("supplier_id", sql.Int, supplier_id);
      headerReq.input("created_by", sql.Int, employee_id);
      headerReq.input("notes", sql.VarChar, notes || null);
      const headerResult = await headerReq.query(`
      INSERT INTO purchase_orders (supplier_id, created_by, notes, status)
      OUTPUT INSERTED.id
      VALUES (@supplier_id, @created_by, @notes, 'Pending')
    `);
      const orderId = headerResult.recordset[0].id;
      for (const item of items) {
        const itemReq = new sql.Request(transaction);
        itemReq.input("order_id", sql.Int, orderId);
        itemReq.input("medicine_id", sql.Int, item.medicine_id);
        itemReq.input("qty", sql.Int, item.qty);
        itemReq.input("unit_price", sql.Decimal(10, 2), item.unit_price);
        await itemReq.query(`
        INSERT INTO purchase_order_items (purchase_order_id, medicine_id, qty, unit_price)
        VALUES (@order_id, @medicine_id, @qty, @unit_price)
      `);
      }
      const totalReq = new sql.Request(transaction);
      totalReq.input("order_id", sql.Int, orderId);
      await totalReq.query(`
      UPDATE purchase_orders 
      SET total_amount = (SELECT SUM(total_line) FROM purchase_order_items WHERE purchase_order_id = @order_id)
      WHERE id = @order_id
    `);
      await transaction.commit();
      res.json({ message: "Purchase order created successfully", orderId });
    } catch (err) {
      await transaction.rollback();
      res.status(500).json({ error: err.message });
    }
  },
);

app.get(
  "/api/purchase-orders",
  authenticate,
  authorize("Admin", "Manager"),
  async (req, res) => {
    try {
      const pool = await getConnection();
      const result = await pool.request().query(`
      SELECT po.*, s.name as supplier_name, e.name as creator_name
      FROM purchase_orders po
      LEFT JOIN suppliers s ON po.supplier_id = s.id
      LEFT JOIN employees e ON po.created_by = e.id
      ORDER BY po.id DESC
    `);
      res.json(result.recordset);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

app.put(
  "/api/purchase-orders/:id/approve",
  authenticate,
  authorize("Manager"),
  validateId,
  async (req, res) => {
    const id = req.params.id;
    const employee_id = req.user.id;
    try {
      const pool = await getConnection();
      const request = pool.request();
      request.input("id", sql.Int, id);
      request.input("approved_by", sql.Int, employee_id);
      request.input("approved_date", sql.DateTime, new Date());
      await request.query(`
      UPDATE purchase_orders 
      SET status = 'Approved', approved_by = @approved_by, approved_date = @approved_date
      WHERE id = @id AND status = 'Pending'
    `);
      res.json({ message: "Purchase order approved" });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

app.put(
  "/api/purchase-orders/:id/receive",
  authenticate,
  authorize("Manager"),
  validateId,
  async (req, res) => {
    const id = req.params.id;
    const transaction = new sql.Transaction();
    try {
      await transaction.begin();
      const itemsReq = new sql.Request(transaction);
      itemsReq.input("order_id", sql.Int, id);
      const items = await itemsReq.query(`
      SELECT medicine_id, qty FROM purchase_order_items WHERE purchase_order_id = @order_id
    `);
      for (const item of items.recordset) {
        const updateStock = new sql.Request(transaction);
        updateStock.input("med_id", sql.Int, item.medicine_id);
        updateStock.input("qty", sql.Int, item.qty);
        await updateStock.query(
          "UPDATE medicines SET qty = qty + @qty WHERE id = @med_id",
        );
      }
      const statusReq = new sql.Request(transaction);
      statusReq.input("order_id", sql.Int, id);
      await statusReq.query(
        "UPDATE purchase_orders SET status = 'Received' WHERE id = @order_id",
      );
      await transaction.commit();
      res.json({ message: "Order received and stock updated" });
    } catch (err) {
      await transaction.rollback();
      res.status(500).json({ error: err.message });
    }
  },
);

// ===================================================
// 💊 PRESCRIPTIONS
// ===================================================
app.get(
  "/api/prescriptions",
  authenticate,
  authorize("Pharmacist"),
  async (req, res) => {
    try {
      const pool = await getConnection();
      const result = await pool.request().query(`
      SELECT p.*, 
        (SELECT COUNT(*) FROM prescription_items WHERE prescription_id = p.id) as item_count
      FROM prescriptions p
      WHERE p.status = 'Pending'
      ORDER BY p.prescription_date DESC
    `);
      res.json(result.recordset);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

app.get(
  "/api/prescriptions/:id",
  authenticate,
  authorize("Pharmacist"),
  validateId,
  async (req, res) => {
    try {
      const pool = await getConnection();
      const presReq = pool.request();
      presReq.input("id", sql.Int, req.params.id);
      const pres = await presReq.query(
        "SELECT * FROM prescriptions WHERE id = @id",
      );
      if (pres.recordset.length === 0)
        return res.status(404).json({ error: "Prescription not found" });
      const itemsReq = pool.request();
      itemsReq.input("prescription_id", sql.Int, req.params.id);
      const items = await itemsReq.query(`
      SELECT pi.*, m.name as medicine_name 
      FROM prescription_items pi
      JOIN medicines m ON pi.medicine_id = m.id
      WHERE pi.prescription_id = @prescription_id
    `);
      res.json({ prescription: pres.recordset[0], items: items.recordset });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

app.post(
  "/api/prescriptions",
  authenticate,
  authorize("Pharmacist"),
  async (req, res) => {
    const { patient_name, doctor_name, prescription_date, items, notes } =
      req.body;
    if (
      !patient_name ||
      !doctor_name ||
      !prescription_date ||
      !items ||
      items.length === 0
    ) {
      return res
        .status(400)
        .json({ error: "All fields and at least one item are required" });
    }
    const transaction = new sql.Transaction();
    try {
      await transaction.begin();
      const headerReq = new sql.Request(transaction);
      headerReq.input("patient_name", sql.VarChar, patient_name);
      headerReq.input("doctor_name", sql.VarChar, doctor_name);
      headerReq.input("prescription_date", sql.Date, prescription_date);
      headerReq.input("notes", sql.VarChar, notes || null);
      const result = await headerReq.query(`
      INSERT INTO prescriptions (patient_name, doctor_name, prescription_date, notes, status)
      OUTPUT INSERTED.id
      VALUES (@patient_name, @doctor_name, @prescription_date, @notes, 'Pending')
    `);
      const presId = result.recordset[0].id;
      for (const item of items) {
        const itemReq = new sql.Request(transaction);
        itemReq.input("prescription_id", sql.Int, presId);
        itemReq.input("medicine_id", sql.Int, item.medicine_id);
        itemReq.input("qty", sql.Int, item.qty);
        itemReq.input("dosage", sql.VarChar, item.dosage || null);
        await itemReq.query(`
        INSERT INTO prescription_items (prescription_id, medicine_id, qty, dosage)
        VALUES (@prescription_id, @medicine_id, @qty, @dosage)
      `);
      }
      await transaction.commit();
      res.json({ message: "Prescription added successfully", id: presId });
    } catch (err) {
      await transaction.rollback();
      res.status(500).json({ error: err.message });
    }
  },
);

app.put(
  "/api/prescriptions/:id/dispense",
  authenticate,
  authorize("Pharmacist"),
  validateId,
  async (req, res) => {
    const id = req.params.id;
    const employee_id = req.user.id;
    const transaction = new sql.Transaction();
    try {
      await transaction.begin();
      const itemsReq = new sql.Request(transaction);
      itemsReq.input("pres_id", sql.Int, id);
      const items = await itemsReq.query(`
      SELECT medicine_id, qty FROM prescription_items WHERE prescription_id = @pres_id
    `);
      for (const item of items.recordset) {
        const stockReq = new sql.Request(transaction);
        stockReq.input("med_id", sql.Int, item.medicine_id);
        const stock = await stockReq.query(
          "SELECT qty FROM medicines WHERE id = @med_id",
        );
        if (!stock.recordset[0] || stock.recordset[0].qty < item.qty) {
          throw new Error(
            `Insufficient stock for medicine ID ${item.medicine_id}`,
          );
        }
        const updateReq = new sql.Request(transaction);
        updateReq.input("med_id", sql.Int, item.medicine_id);
        updateReq.input("qty", sql.Int, item.qty);
        await updateReq.query(
          "UPDATE medicines SET qty = qty - @qty WHERE id = @med_id",
        );
      }
      const statusReq = new sql.Request(transaction);
      statusReq.input("pres_id", sql.Int, id);
      statusReq.input("emp_id", sql.Int, employee_id);
      statusReq.input("date", sql.DateTime, new Date());
      await statusReq.query(`
      UPDATE prescriptions 
      SET status = 'Dispensed', dispensed_by = @emp_id, dispensed_date = @date
      WHERE id = @pres_id
    `);
      await transaction.commit();
      res.json({ message: "Prescription dispensed successfully" });
    } catch (err) {
      await transaction.rollback();
      res.status(500).json({ error: err.message });
    }
  },
);

// ===================================================
// 🏠 TEST
// ===================================================
app.get("/api/test", async (req, res) => {
  try {
    const pool = await getConnection();
    const result = await pool
      .request()
      .query(
        "SELECT @@VERSION as version, GETDATE() as server_time, DB_NAME() as database_name",
      );
    res.json({
      status: "✅ Connected successfully",
      database: result.recordset[0].database_name,
      serverTime: result.recordset[0].server_time,
      version: result.recordset[0].version,
    });
  } catch (err) {
    res
      .status(500)
      .json({ status: "❌ Connection failed", error: err.message });
  }
});

// ===================================================
// 🚀 START
// ===================================================
const PORT = process.env.PORT || 5000;
async function startServer() {
  try {
    await getConnection();
    console.log(`\n${"=".repeat(50)}`);
    console.log(`🚀 Server running on http://localhost:${PORT}`);
    console.log(`${"=".repeat(50)}`);
    console.log(`\n📋 Available Endpoints:\n`);
    console.log(`🔑 Login: POST /api/login`);
    console.log(`💊 Medicines: GET, POST, PUT, DELETE /api/medicines`);
    console.log(
      `👥 Employees: GET, POST, PUT, DELETE /api/employees (Admin only)`,
    );
    console.log(`🏢 Suppliers: CRUD /api/suppliers (Admin/Manager)`);
    console.log(`📋 Purchase Orders: POST, GET /api/purchase-orders (Manager)`);
    console.log(
      `💊 Prescriptions: GET, POST, PUT /api/prescriptions (Pharmacist)`,
    );
    console.log(`🛒 Checkout: POST /api/checkout (any authenticated)`);
    console.log(`📊 Sales: GET /api/sales (all)`);
    console.log(
      `🧾 Invoice by No: GET /api/sales/by-invoice/:invoice_no (any authenticated) ✅`,
    );
    console.log(
      `📊 Daily Sales: GET /api/sales/daily (Admin/Manager/Cashier) ✅`,
    );
    console.log(`📄 Invoice by ID: GET /api/sales/:id (any authenticated)`);
    console.log(`📈 Reports: /api/reports/* (Admin/Manager)`);
    console.log(`📦 Low stock: /api/inventory/low-stock (all)`);
    console.log(`\n${"=".repeat(50)}`);
    app.listen(PORT);
  } catch (err) {
    console.error("❌ Failed to start server:", err.message);
    process.exit(1);
  }
}
startServer();
