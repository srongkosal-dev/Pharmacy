const router = require("express").Router();
const { query, sql, withTransaction } = require("../db");
const { ah, HttpError } = require("../http");
const { validateId } = require("../middleware/auth");
const { str, int, money, date, oneOf } = require("../validate");
const { moveStock } = require("../stock");

// Mounted behind authorize("Admin", "Manager").
// Flow: Pending → Approved → Received (stock added), or Pending/Approved → Cancelled.

const STATUSES = ["Pending", "Approved", "Received", "Cancelled"];

router.get(
  "/",
  ah(async (req, res) => {
    const status = oneOf(req.query.status, STATUSES, { field: "ស្ថានភាព" });
    const r = await query(
      `SELECT po.id, po.supplier_id, po.order_date, po.status, po.total_amount, po.notes,
              po.approved_date, po.received_date, po.created_at,
              s.name AS supplier_name, c.name AS creator_name, a.name AS approver_name, rc.name AS receiver_name,
              (SELECT COUNT(*) FROM purchase_order_items i WHERE i.purchase_order_id = po.id) AS item_count
       FROM purchase_orders po
       LEFT JOIN suppliers s ON s.id = po.supplier_id
       LEFT JOIN employees c ON c.id = po.created_by
       LEFT JOIN employees a ON a.id = po.approved_by
       LEFT JOIN employees rc ON rc.id = po.received_by
       ${status ? "WHERE po.status = @status" : ""}
       ORDER BY po.id DESC`,
      status ? { status: [sql.NVarChar(20), status] } : {},
    );
    res.json(r.recordset);
  }),
);

router.get(
  "/:id",
  validateId,
  ah(async (req, res) => {
    const h = await query(
      `SELECT po.*, s.name AS supplier_name, s.phone AS supplier_phone, c.name AS creator_name,
              a.name AS approver_name, rc.name AS receiver_name
       FROM purchase_orders po
       LEFT JOIN suppliers s ON s.id = po.supplier_id
       LEFT JOIN employees c ON c.id = po.created_by
       LEFT JOIN employees a ON a.id = po.approved_by
       LEFT JOIN employees rc ON rc.id = po.received_by
       WHERE po.id = @id`,
      { id: [sql.Int, req.params.id] },
    );
    if (!h.recordset.length) throw new HttpError(404, "រកមិនឃើញការបញ្ជាទិញ");
    const items = await query(
      `SELECT i.id, i.medicine_id, m.name AS medicine_name, m.unit, i.qty, i.unit_price, i.total_line, i.expiry_date
       FROM purchase_order_items i JOIN medicines m ON m.id = i.medicine_id
       WHERE i.purchase_order_id = @id ORDER BY i.id`,
      { id: [sql.Int, req.params.id] },
    );
    res.json({ order: h.recordset[0], items: items.recordset });
  }),
);

router.post(
  "/",
  ah(async (req, res) => {
    const supplierId = int(req.body.supplier_id, { field: "អ្នកផ្គត់ផ្គង់", min: 1, required: true });
    const notes = str(req.body.notes, { field: "កំណត់សម្គាល់", max: 500 });
    const raw = req.body.items;
    if (!Array.isArray(raw) || !raw.length) throw new HttpError(400, "សូមបន្ថែមទំនិញយ៉ាងហោចណាស់មួយ");
    if (raw.length > 200) throw new HttpError(400, "ទំនិញច្រើនពេក");
    const items = raw.map((it) => ({
      medicine_id: int(it.medicine_id, { field: "ថ្នាំ", min: 1, required: true }),
      qty: int(it.qty, { field: "បរិមាណ", min: 1, max: 1000000, required: true }),
      unit_price: money(it.unit_price, { field: "តម្លៃទិញ", required: true }),
      expiry_date: date(it.expiry_date, { field: "ថ្ងៃផុតកំណត់" }),
    }));

    const id = await withTransaction(async (tx) => {
      const sup = await query("SELECT id FROM suppliers WHERE id = @id", { id: [sql.Int, supplierId] }, tx);
      if (!sup.recordset.length) throw new HttpError(400, "រកមិនឃើញអ្នកផ្គត់ផ្គង់");
      const h = await query(
        `INSERT INTO purchase_orders (supplier_id, created_by, notes, status)
         OUTPUT INSERTED.id VALUES (@sup, @by, @notes, 'Pending')`,
        { sup: [sql.Int, supplierId], by: [sql.Int, req.user.id], notes: [sql.NVarChar(500), notes] },
        tx,
      );
      const orderId = h.recordset[0].id;
      for (const it of items) {
        const med = await query("SELECT id FROM medicines WHERE id = @id", { id: [sql.Int, it.medicine_id] }, tx);
        if (!med.recordset.length) throw new HttpError(400, `រកមិនឃើញថ្នាំលេខ #${it.medicine_id}`);
        await query(
          `INSERT INTO purchase_order_items (purchase_order_id, medicine_id, qty, unit_price, expiry_date)
           VALUES (@o, @m, @q, @p, @e)`,
          {
            o: [sql.Int, orderId],
            m: [sql.Int, it.medicine_id],
            q: [sql.Int, it.qty],
            p: [sql.Decimal(10, 2), it.unit_price],
            e: [sql.Date, it.expiry_date],
          },
          tx,
        );
      }
      await query(
        `UPDATE purchase_orders SET total_amount = (SELECT SUM(total_line) FROM purchase_order_items WHERE purchase_order_id = @o) WHERE id = @o`,
        { o: [sql.Int, orderId] },
        tx,
      );
      return orderId;
    });
    res.status(201).json({ id, message: "បានបង្កើតការបញ្ជាទិញ" });
  }),
);

router.put(
  "/:id/approve",
  validateId,
  ah(async (req, res) => {
    const r = await query(
      `UPDATE purchase_orders SET status = 'Approved', approved_by = @by, approved_date = GETUTCDATE()
       WHERE id = @id AND status = 'Pending'`,
      { id: [sql.Int, req.params.id], by: [sql.Int, req.user.id] },
    );
    if (!r.rowsAffected[0]) throw new HttpError(409, "អាចអនុម័តបានតែការបញ្ជាទិញដែលកំពុងរង់ចាំ");
    res.json({ message: "បានអនុម័តការបញ្ជាទិញ" });
  }),
);

router.put(
  "/:id/cancel",
  validateId,
  ah(async (req, res) => {
    const r = await query(
      "UPDATE purchase_orders SET status = 'Cancelled' WHERE id = @id AND status IN ('Pending', 'Approved')",
      { id: [sql.Int, req.params.id] },
    );
    if (!r.rowsAffected[0]) throw new HttpError(409, "មិនអាចបោះបង់ការបញ្ជាទិញនេះបានទេ");
    res.json({ message: "បានបោះបង់ការបញ្ជាទិញ" });
  }),
);

// Receiving adds the stock, records PURCHASE movements, updates the latest cost price,
// and keeps the soonest expiry date on the medicine so expiry alerts stay conservative.
router.put(
  "/:id/receive",
  validateId,
  ah(async (req, res) => {
    const id = req.params.id;
    await withTransaction(async (tx) => {
      const h = await query("SELECT status FROM purchase_orders WITH (UPDLOCK) WHERE id = @id", { id: [sql.Int, id] }, tx);
      if (!h.recordset.length) throw new HttpError(404, "រកមិនឃើញការបញ្ជាទិញ");
      if (h.recordset[0].status !== "Approved") throw new HttpError(409, "ត្រូវអនុម័តការបញ្ជាទិញជាមុនសិន ទើបអាចទទួលទំនិញបាន");
      const items = await query(
        `SELECT i.medicine_id, i.qty, i.unit_price, i.expiry_date, m.name
         FROM purchase_order_items i JOIN medicines m ON m.id = i.medicine_id WHERE i.purchase_order_id = @id`,
        { id: [sql.Int, id] },
        tx,
      );
      for (const it of items.recordset) {
        await query(
          `UPDATE medicines SET
             cost_price = @cost,
             expiry_date = CASE
               WHEN @exp IS NULL THEN expiry_date
               WHEN qty = 0 OR expiry_date < CAST(GETDATE() AS date) THEN @exp
               WHEN @exp < expiry_date THEN @exp
               ELSE expiry_date END
           WHERE id = @mid`,
          { mid: [sql.Int, it.medicine_id], cost: [sql.Decimal(10, 2), it.unit_price], exp: [sql.Date, it.expiry_date] },
          tx,
        );
        await moveStock(tx, {
          medicineId: it.medicine_id,
          delta: it.qty,
          type: "PURCHASE",
          reference: `PO-${id}`,
          employeeId: req.user.id,
          name: it.name,
        });
      }
      await query(
        "UPDATE purchase_orders SET status = 'Received', received_by = @by, received_date = GETUTCDATE() WHERE id = @id",
        { id: [sql.Int, id], by: [sql.Int, req.user.id] },
        tx,
      );
    });
    res.json({ message: "បានទទួលទំនិញ និងបន្ថែមស្តុក" });
  }),
);

module.exports = router;
