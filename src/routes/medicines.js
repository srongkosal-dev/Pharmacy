const router = require("express").Router();
const { query, sql, withTransaction } = require("../db");
const { ah, HttpError } = require("../http");
const { authorize, validateId } = require("../middleware/auth");
const { str, int, money, date } = require("../validate");
const { moveStock } = require("../stock");
const { getSettings } = require("../settings");

const SELECT = `
  SELECT m.id, m.name, m.barcode, m.unit, m.price, m.cost_price, m.qty, m.reorder_level,
         m.expiry_date, m.is_active, m.category_id, c.name AS category_name, m.created_at, m.updated_at,
         DATEDIFF(day, CAST(GETDATE() AS date), m.expiry_date) AS days_left
  FROM medicines m
  LEFT JOIN categories c ON c.id = m.category_id`;

// GET /api/medicines?archived=1 – active medicines (or archived ones)
router.get(
  "/",
  ah(async (req, res) => {
    const archived = req.query.archived === "1";
    const r = await query(`${SELECT} WHERE m.is_active = @a ORDER BY m.name`, { a: [sql.Bit, archived ? 0 : 1] });
    res.json(r.recordset);
  }),
);

// GET /api/medicines/alerts – expired, expiring soon and low-stock medicines
router.get(
  "/alerts",
  ah(async (req, res) => {
    const { expiry_warning_days: days } = await getSettings();
    const r = await query(`${SELECT} WHERE m.is_active = 1 ORDER BY m.expiry_date`);
    const rows = r.recordset;
    res.json({
      warning_days: days,
      expired: rows.filter((m) => m.days_left < 0),
      expiring: rows.filter((m) => m.days_left >= 0 && m.days_left <= days),
      low_stock: rows.filter((m) => m.qty <= m.reorder_level).sort((a, b) => a.qty - b.qty),
    });
  }),
);

// GET /api/medicines/barcode/:code – exact barcode lookup for the POS scanner
router.get(
  "/barcode/:code",
  ah(async (req, res) => {
    const code = str(req.params.code, { field: "បាកូដ", max: 64, required: true });
    const r = await query(`${SELECT} WHERE m.barcode = @b AND m.is_active = 1`, { b: [sql.VarChar(64), code] });
    if (!r.recordset.length) throw new HttpError(404, `រកមិនឃើញថ្នាំដែលមានបាកូដ ${code}`);
    res.json(r.recordset[0]);
  }),
);

router.get(
  "/:id",
  validateId,
  ah(async (req, res) => {
    const r = await query(`${SELECT} WHERE m.id = @id`, { id: [sql.Int, req.params.id] });
    if (!r.recordset.length) throw new HttpError(404, "រកមិនឃើញថ្នាំ");
    res.json(r.recordset[0]);
  }),
);

function readBody(b) {
  const m = {
    name: str(b.name, { field: "ឈ្មោះថ្នាំ", max: 255, required: true }),
    category_id: int(b.category_id, { field: "ប្រភេទ", min: 1 }),
    barcode: str(b.barcode, { field: "បាកូដ", max: 64 }),
    unit: str(b.unit, { field: "ឯកតា", max: 30 }),
    price: money(b.price, { field: "តម្លៃលក់", required: true }),
    cost_price: money(b.cost_price, { field: "តម្លៃដើម" }),
    reorder_level: int(b.reorder_level, { field: "កម្រិតស្តុកទាប", max: 100000 }) ?? 20,
    expiry_date: date(b.expiry_date, { field: "ថ្ងៃផុតកំណត់", required: true }),
  };
  if (m.barcode && !/^[\w-]+$/.test(m.barcode)) throw new HttpError(400, "បាកូដអាចមានតែអក្សរ លេខ និងសញ្ញា -");
  return m;
}

const params = (m) => ({
  name: [sql.NVarChar(255), m.name],
  cat: [sql.Int, m.category_id],
  barcode: [sql.VarChar(64), m.barcode],
  unit: [sql.NVarChar(30), m.unit],
  price: [sql.Decimal(10, 2), m.price],
  cost: [sql.Decimal(10, 2), m.cost_price],
  reorder: [sql.Int, m.reorder_level],
  expiry: [sql.Date, m.expiry_date],
});

router.post(
  "/",
  authorize("Admin", "Manager"),
  ah(async (req, res) => {
    const m = readBody(req.body);
    const qty = int(req.body.qty, { field: "បរិមាណ", max: 1000000 }) ?? 0;
    const id = await withTransaction(async (tx) => {
      const r = await query(
        `INSERT INTO medicines (name, category_id, barcode, unit, price, cost_price, reorder_level, expiry_date, qty)
         OUTPUT INSERTED.id
         VALUES (@name, @cat, @barcode, @unit, @price, @cost, @reorder, @expiry, 0)`,
        params(m),
        tx,
      );
      const newId = r.recordset[0].id;
      if (qty > 0) {
        await moveStock(tx, { medicineId: newId, delta: qty, type: "INITIAL", note: "ស្តុកដំបូង", employeeId: req.user.id });
      }
      return newId;
    });
    res.status(201).json({ id, message: "បានបន្ថែមថ្នាំ" });
  }),
);

// Quantity is not edited here: stock changes go through /adjust, sales or purchases
// so that every change is recorded in stock_movements.
router.put(
  "/:id",
  authorize("Admin", "Manager"),
  validateId,
  ah(async (req, res) => {
    const m = readBody(req.body);
    const r = await query(
      `UPDATE medicines SET name = @name, category_id = @cat, barcode = @barcode, unit = @unit, price = @price,
         cost_price = @cost, reorder_level = @reorder, expiry_date = @expiry, updated_at = SYSUTCDATETIME()
       WHERE id = @id`,
      { ...params(m), id: [sql.Int, req.params.id] },
    );
    if (!r.rowsAffected[0]) throw new HttpError(404, "រកមិនឃើញថ្នាំ");
    res.json({ message: "បានកែព័ត៌មានថ្នាំ" });
  }),
);

// POST /api/medicines/:id/adjust { new_qty, note } – stock count correction
router.post(
  "/:id/adjust",
  authorize("Admin", "Manager", "Pharmacist"),
  validateId,
  ah(async (req, res) => {
    const newQty = int(req.body.new_qty, { field: "បរិមាណថ្មី", max: 1000000, required: true });
    const note = str(req.body.note, { field: "មូលហេតុ", max: 255, required: true });
    const balance = await withTransaction(async (tx) => {
      const cur = await query("SELECT qty, name FROM medicines WITH (UPDLOCK) WHERE id = @id", { id: [sql.Int, req.params.id] }, tx);
      if (!cur.recordset.length) throw new HttpError(404, "រកមិនឃើញថ្នាំ");
      const { qty, name } = cur.recordset[0];
      if (qty === newQty) return qty;
      return moveStock(tx, { medicineId: req.params.id, delta: newQty - qty, type: "ADJUST", note, employeeId: req.user.id, name });
    });
    res.json({ message: "បានកែតម្រូវស្តុក", qty: balance });
  }),
);

// DELETE – removes a medicine that was never used; otherwise archives it to keep history intact.
router.delete(
  "/:id",
  authorize("Admin", "Manager"),
  validateId,
  ah(async (req, res) => {
    const id = req.params.id;
    const used = await query(
      `SELECT (SELECT COUNT(*) FROM invoice_details WHERE medicine_id = @id)
            + (SELECT COUNT(*) FROM purchase_order_items WHERE medicine_id = @id)
            + (SELECT COUNT(*) FROM prescription_items WHERE medicine_id = @id) AS n`,
      { id: [sql.Int, id] },
    );
    if (used.recordset[0].n > 0) {
      const r = await query("UPDATE medicines SET is_active = 0, updated_at = SYSUTCDATETIME() WHERE id = @id", { id: [sql.Int, id] });
      if (!r.rowsAffected[0]) throw new HttpError(404, "រកមិនឃើញថ្នាំ");
      return res.json({ archived: true, message: "ថ្នាំនេះមានប្រវត្តិលក់ ដូច្នេះត្រូវបានរក្សាទុកក្នុងបណ្ណសារ" });
    }
    await withTransaction(async (tx) => {
      await query("DELETE FROM stock_movements WHERE medicine_id = @id", { id: [sql.Int, id] }, tx);
      const r = await query("DELETE FROM medicines WHERE id = @id", { id: [sql.Int, id] }, tx);
      if (!r.rowsAffected[0]) throw new HttpError(404, "រកមិនឃើញថ្នាំ");
    });
    res.json({ archived: false, message: "បានលុបថ្នាំ" });
  }),
);

router.post(
  "/:id/restore",
  authorize("Admin", "Manager"),
  validateId,
  ah(async (req, res) => {
    const r = await query("UPDATE medicines SET is_active = 1, updated_at = SYSUTCDATETIME() WHERE id = @id", { id: [sql.Int, req.params.id] });
    if (!r.rowsAffected[0]) throw new HttpError(404, "រកមិនឃើញថ្នាំ");
    res.json({ message: "បានស្តារថ្នាំពីបណ្ណសារ" });
  }),
);

module.exports = router;
