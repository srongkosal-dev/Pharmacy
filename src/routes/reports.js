const router = require("express").Router();
const { query, sql } = require("../db");
const { ah } = require("../http");
const { authorize } = require("../middleware/auth");
const { dateRange } = require("../validate");
const { getSettings } = require("../settings");

const localDate = (d = new Date()) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);

/** Returns every date between from and to (inclusive) as YYYY-MM-DD. */
function daysBetween(from, to) {
  const out = [];
  for (let d = new Date(`${from}T00:00:00Z`); d <= new Date(`${to}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) {
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

async function dailySeries(from, to, scope) {
  const r = await query(
    `SELECT CONVERT(char(10), sale_date, 23) AS day, COUNT(*) AS invoices, SUM(total_amount) AS revenue
     FROM invoices WHERE sale_date BETWEEN @from AND @to ${scope.sql}
     GROUP BY sale_date`,
    { from: [sql.Date, from], to: [sql.Date, to], ...scope.params },
  );
  const map = new Map(r.recordset.map((x) => [x.day, x]));
  return daysBetween(from, to).map((day) => ({
    day,
    invoices: map.get(day)?.invoices || 0,
    revenue: Number(map.get(day)?.revenue || 0),
  }));
}

async function topMedicines(from, to, scope, limit = 10) {
  const r = await query(
    `SELECT TOP (${Number(limit)}) d.medicine_id, MAX(d.medicine_name) AS name, SUM(d.qty) AS qty, SUM(d.subtotal) AS revenue
     FROM invoice_details d JOIN invoices i ON i.id = d.invoice_id
     WHERE i.sale_date BETWEEN @from AND @to ${scope.sql.replace(/employee_id/g, "i.employee_id")}
     GROUP BY d.medicine_id ORDER BY SUM(d.qty) DESC, SUM(d.subtotal) DESC`,
    { from: [sql.Date, from], to: [sql.Date, to], ...scope.params },
  );
  return r.recordset;
}

const scopeFor = (user) =>
  ["Admin", "Manager"].includes(user.role)
    ? { own: false, sql: "", params: {} }
    : { own: true, sql: "AND employee_id = @me", params: { me: [sql.Int, user.id] } };

// GET /api/dashboard – numbers for the signed-in user's home screen (scoped by role)
router.get(
  "/dashboard",
  ah(async (req, res) => {
    const scope = scopeFor(req.user);
    const today = localDate();
    const from14 = localDate(new Date(Date.now() - 13 * 86400000));
    const from30 = localDate(new Date(Date.now() - 29 * 86400000));
    const settings = await getSettings();

    const totals = await query(
      `SELECT
         ISNULL(SUM(CASE WHEN sale_date = CAST(GETDATE() AS date) THEN total_amount END), 0) AS today_revenue,
         COUNT(CASE WHEN sale_date = CAST(GETDATE() AS date) THEN 1 END) AS today_invoices,
         ISNULL(SUM(CASE WHEN sale_date = DATEADD(day, -1, CAST(GETDATE() AS date)) THEN total_amount END), 0) AS yesterday_revenue,
         ISNULL(SUM(CASE WHEN sale_date >= DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1) THEN total_amount END), 0) AS month_revenue,
         COUNT(CASE WHEN sale_date >= DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1) THEN 1 END) AS month_invoices
       FROM invoices WHERE sale_date >= DATEADD(day, -40, CAST(GETDATE() AS date)) ${scope.sql}`,
      scope.params,
    );

    const stock = await query(
      `SELECT
         COUNT(*) AS medicines,
         SUM(CASE WHEN expiry_date < CAST(GETDATE() AS date) THEN 1 ELSE 0 END) AS expired,
         SUM(CASE WHEN expiry_date >= CAST(GETDATE() AS date) AND DATEDIFF(day, CAST(GETDATE() AS date), expiry_date) <= @days THEN 1 ELSE 0 END) AS expiring,
         SUM(CASE WHEN qty <= reorder_level THEN 1 ELSE 0 END) AS low_stock,
         SUM(CASE WHEN qty = 0 THEN 1 ELSE 0 END) AS out_of_stock,
         ISNULL(SUM(price * qty), 0) AS retail_value,
         ISNULL(SUM(ISNULL(cost_price, 0) * qty), 0) AS cost_value
       FROM medicines WHERE is_active = 1`,
      { days: [sql.Int, settings.expiry_warning_days] },
    );

    const lists = await query(
      `SELECT TOP 6 id, name, qty, reorder_level, unit FROM medicines WHERE is_active = 1 AND qty <= reorder_level ORDER BY qty, name;
       SELECT TOP 6 id, name, qty, expiry_date, DATEDIFF(day, CAST(GETDATE() AS date), expiry_date) AS days_left
       FROM medicines WHERE is_active = 1 AND qty > 0 AND DATEDIFF(day, CAST(GETDATE() AS date), expiry_date) <= @days
       ORDER BY expiry_date;`,
      { days: [sql.Int, settings.expiry_warning_days] },
    );

    const extra = {};
    if (["Admin", "Manager"].includes(req.user.role)) {
      const r = await query(
        `SELECT (SELECT COUNT(*) FROM purchase_orders WHERE status IN ('Pending', 'Approved')) AS open_purchase_orders,
                (SELECT COUNT(*) FROM employees WHERE status = 'Active') AS active_employees`,
      );
      Object.assign(extra, r.recordset[0]);
    }
    if (["Admin", "Pharmacist"].includes(req.user.role)) {
      const r = await query("SELECT COUNT(*) AS pending_prescriptions FROM prescriptions WHERE status = 'Pending'");
      Object.assign(extra, r.recordset[0]);
    }

    const s = stock.recordset[0];
    res.json({
      scope: scope.own ? "own" : "all",
      today,
      totals: totals.recordset[0],
      stock: { ...s, retail_value: Number(s.retail_value), cost_value: Number(s.cost_value) },
      ...extra,
      series: await dailySeries(from14, today, scope),
      top_medicines: await topMedicines(from30, today, scope, 5),
      low_stock: lists.recordsets[0],
      expiring: lists.recordsets[1],
      warning_days: settings.expiry_warning_days,
    });
  }),
);

// GET /api/reports/summary?from=&to= – sales report for a date range
router.get(
  "/reports/summary",
  authorize("Admin", "Manager"),
  ah(async (req, res) => {
    const { from, to } = dateRange(req.query, 30);
    const p = { from: [sql.Date, from], to: [sql.Date, to] };
    const scope = { sql: "", params: {} };

    const t = await query(
      `SELECT COUNT(*) AS invoices, ISNULL(SUM(total_amount), 0) AS revenue, ISNULL(SUM(discount), 0) AS discount,
              ISNULL(AVG(total_amount), 0) AS average,
              (SELECT ISNULL(SUM(d.qty), 0) FROM invoice_details d JOIN invoices i2 ON i2.id = d.invoice_id
               WHERE i2.sale_date BETWEEN @from AND @to) AS items_sold,
              (SELECT ISNULL(SUM(d.qty * ISNULL(m.cost_price, 0)), 0) FROM invoice_details d
               JOIN invoices i2 ON i2.id = d.invoice_id JOIN medicines m ON m.id = d.medicine_id
               WHERE i2.sale_date BETWEEN @from AND @to AND m.cost_price IS NOT NULL) AS known_cost,
              (SELECT ISNULL(SUM(d.subtotal), 0) FROM invoice_details d
               JOIN invoices i2 ON i2.id = d.invoice_id JOIN medicines m ON m.id = d.medicine_id
               WHERE i2.sale_date BETWEEN @from AND @to AND m.cost_price IS NOT NULL) AS known_cost_sales
       FROM invoices WHERE sale_date BETWEEN @from AND @to`,
      p,
    );
    const payments = await query(
      `SELECT payment_method, COUNT(*) AS invoices, SUM(total_amount) AS revenue
       FROM invoices WHERE sale_date BETWEEN @from AND @to GROUP BY payment_method ORDER BY revenue DESC`,
      p,
    );
    const staff = await query(
      `SELECT e.id, e.name, e.role, COUNT(*) AS invoices, SUM(i.total_amount) AS revenue
       FROM invoices i JOIN employees e ON e.id = i.employee_id
       WHERE i.sale_date BETWEEN @from AND @to GROUP BY e.id, e.name, e.role ORDER BY revenue DESC`,
      p,
    );
    const categories = await query(
      `SELECT ISNULL(c.name, N'មិនបានកំណត់') AS name, SUM(d.qty) AS qty, SUM(d.subtotal) AS revenue
       FROM invoice_details d JOIN invoices i ON i.id = d.invoice_id
       LEFT JOIN medicines m ON m.id = d.medicine_id LEFT JOIN categories c ON c.id = m.category_id
       WHERE i.sale_date BETWEEN @from AND @to GROUP BY c.name ORDER BY revenue DESC`,
      p,
    );
    const totals = t.recordset[0];
    res.json({
      from,
      to,
      totals: {
        invoices: totals.invoices,
        revenue: Number(totals.revenue),
        discount: Number(totals.discount),
        average: Number(totals.average),
        items_sold: totals.items_sold,
        // Gross profit only for lines whose medicine has a cost price recorded.
        gross_profit_known: Number(totals.known_cost_sales) - Number(totals.known_cost),
        profit_coverage: Number(totals.revenue) ? Number(totals.known_cost_sales) / Number(totals.revenue) : 0,
      },
      series: await dailySeries(from, to, scope),
      payments: payments.recordset,
      staff: staff.recordset,
      categories: categories.recordset,
      top_medicines: await topMedicines(from, to, scope, 10),
    });
  }),
);

// GET /api/reports/monthly – last 12 months of revenue
router.get(
  "/reports/monthly",
  authorize("Admin", "Manager"),
  ah(async (req, res) => {
    const r = await query(
      `SELECT YEAR(sale_date) AS year, MONTH(sale_date) AS month, COUNT(*) AS invoices, SUM(total_amount) AS revenue
       FROM invoices WHERE sale_date >= DATEADD(month, -11, DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1))
       GROUP BY YEAR(sale_date), MONTH(sale_date) ORDER BY year, month`,
    );
    res.json(r.recordset);
  }),
);

module.exports = router;
