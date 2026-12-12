const router = require("express").Router();
const { query, sql } = require("../db");
const { ah } = require("../http");
const { int, oneOf, dateRange } = require("../validate");

// Mounted behind authorize("Admin", "Manager", "Pharmacist").
router.get(
  "/",
  ah(async (req, res) => {
    const { from, to } = dateRange(req.query, 30);
    const p = { from: [sql.Date, from], to: [sql.Date, to] };
    const where = ["CAST(DATEADD(minute, DATEDIFF(minute, GETUTCDATE(), GETDATE()), sm.created_at) AS date) BETWEEN @from AND @to"];
    const med = int(req.query.medicine_id, { field: "ថ្នាំ", min: 1 });
    if (med) {
      where.push("sm.medicine_id = @med");
      p.med = [sql.Int, med];
    }
    const type = oneOf(req.query.type, ["SALE", "PURCHASE", "DISPENSE", "ADJUST", "INITIAL"], { field: "ប្រភេទ" });
    if (type) {
      where.push("sm.type = @type");
      p.type = [sql.VarChar(20), type];
    }
    const r = await query(
      `SELECT TOP 1000 sm.id, sm.medicine_id, m.name AS medicine_name, m.unit, sm.change_qty, sm.balance_after,
              sm.type, sm.reference, sm.note, sm.created_at, e.name AS employee_name
       FROM stock_movements sm
       JOIN medicines m ON m.id = sm.medicine_id
       LEFT JOIN employees e ON e.id = sm.employee_id
       WHERE ${where.join(" AND ")}
       ORDER BY sm.id DESC`,
      p,
    );
    res.json({ from, to, rows: r.recordset });
  }),
);

module.exports = router;
