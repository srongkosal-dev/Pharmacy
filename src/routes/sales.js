const router = require("express").Router();
const { query, sql, withTransaction } = require("../db");
const { ah, HttpError } = require("../http");
const { authorize, validateId } = require("../middleware/auth");
const { int, money, oneOf, str, dateRange } = require("../validate");
const { moveStock } = require("../stock");
const { getSettings } = require("../settings");

const PAYMENT_METHODS = ["Cash", "KHQR", "Card"];
// Cashiers and pharmacists only see the sales they made themselves.
const ownSalesOnly = (user) => !["Admin", "Manager"].includes(user.role);

async function loadInvoice(where, value, type) {
  const inv = await query(
    `SELECT i.*, e.name AS cashier_name, e.username AS cashier_username
     FROM invoices i LEFT JOIN employees e ON e.id = i.employee_id
     WHERE ${where} = @v`,
    { v: [type, value] },
  );
  if (!inv.recordset.length) throw new HttpError(404, "រកមិនឃើញវិក្កយបត្រ");
  const invoice = inv.recordset[0];
  const det = await query(
    `SELECT d.id, d.medicine_id, d.medicine_name, d.price, d.qty, d.subtotal, m.unit
     FROM invoice_details d LEFT JOIN medicines m ON m.id = d.medicine_id
     WHERE d.invoice_id = @id ORDER BY d.id`,
    { id: [sql.Int, invoice.id] },
  );
  return { invoice, details: det.recordset };
}

// POST /api/checkout – prices, totals and stock are all decided on the server.
router.post(
  "/checkout",
  authorize("Admin", "Pharmacist", "Cashier"),
  ah(async (req, res) => {
    const raw = Array.isArray(req.body.items) ? req.body.items : req.body.cartItems;
    if (!Array.isArray(raw) || raw.length === 0) throw new HttpError(400, "កន្ត្រកទទេ");
    if (raw.length > 100) throw new HttpError(400, "ទំនិញច្រើនពេកក្នុងវិក្កយបត្រតែមួយ");

    const wanted = new Map();
    for (const it of raw) {
      const id = int(it.medicine_id ?? it.id, { field: "ថ្នាំ", min: 1, required: true });
      const qty = int(it.qty, { field: "បរិមាណ", min: 1, max: 10000, required: true });
      wanted.set(id, (wanted.get(id) || 0) + qty);
    }
    const discount = money(req.body.discount, { field: "បញ្ចុះតម្លៃ" }) ?? 0;
    const method = oneOf(req.body.payment_method, PAYMENT_METHODS, { field: "វិធីបង់ប្រាក់", fallback: "Cash" });
    const paidIn = money(req.body.paid_amount, { field: "ប្រាក់ទទួល" });

    const invoiceNo = await withTransaction(async (tx) => {
      const ids = [...wanted.keys()];
      const p = {};
      ids.forEach((id, i) => (p[`m${i}`] = [sql.Int, id]));
      const meds = await query(
        `SELECT id, name, price, qty, is_active, DATEDIFF(day, CAST(GETDATE() AS date), expiry_date) AS days_left
         FROM medicines WITH (UPDLOCK, ROWLOCK)
         WHERE id IN (${ids.map((_, i) => `@m${i}`).join(",")})`,
        p,
        tx,
      );
      const byId = new Map(meds.recordset.map((m) => [m.id, m]));

      let subtotal = 0;
      const lines = [];
      for (const [id, qty] of wanted) {
        const m = byId.get(id);
        if (!m || !m.is_active) throw new HttpError(400, `ថ្នាំលេខ #${id} មិនមានសម្រាប់លក់ទេ`);
        if (m.days_left < 0) throw new HttpError(400, `មិនអាចលក់ "${m.name}" បានទេ ព្រោះផុតកំណត់ហើយ`);
        if (m.qty < qty) throw new HttpError(409, `ស្តុក "${m.name}" មិនគ្រប់គ្រាន់ (នៅសល់ ${m.qty})`);
        const line = Math.round(m.price * qty * 100) / 100;
        subtotal += line;
        lines.push({ ...m, sellQty: qty, line });
      }
      subtotal = Math.round(subtotal * 100) / 100;
      if (discount > subtotal) throw new HttpError(400, "បញ្ចុះតម្លៃមិនអាចលើសតម្លៃសរុបបានទេ");
      const total = Math.round((subtotal - discount) * 100) / 100;

      let paid = total;
      if (method === "Cash") {
        if (paidIn === null) throw new HttpError(400, "សូមបញ្ចូលប្រាក់ដែលបានទទួល");
        if (paidIn + 0.005 < total) throw new HttpError(400, "ប្រាក់ទទួលមិនគ្រប់ចំនួនទេ");
        paid = paidIn;
      }

      const { exchange_rate } = await getSettings(tx);
      const head = await query(
        `INSERT INTO invoices (invoice_no, employee_id, sale_date, subtotal, discount, total_amount, payment_method, paid_amount, exchange_rate)
         OUTPUT INSERTED.id
         VALUES (CONCAT('TMP-', NEWID()), @emp, CAST(GETDATE() AS date), @sub, @disc, @total, @method, @paid, @rate)`,
        {
          emp: [sql.Int, req.user.id],
          sub: [sql.Decimal(10, 2), subtotal],
          disc: [sql.Decimal(10, 2), discount],
          total: [sql.Decimal(10, 2), total],
          method: [sql.VarChar(20), method],
          paid: [sql.Decimal(10, 2), paid],
          rate: [sql.Int, exchange_rate],
        },
        tx,
      );
      const invoiceId = head.recordset[0].id;
      const no = await query(
        `UPDATE invoices SET invoice_no = CONCAT('INV-', CONVERT(char(8), GETDATE(), 112), '-', RIGHT(CONCAT('00000', id), 5))
         OUTPUT INSERTED.invoice_no WHERE id = @id`,
        { id: [sql.Int, invoiceId] },
        tx,
      );
      const invoice_no = no.recordset[0].invoice_no;

      for (const l of lines) {
        await query(
          `INSERT INTO invoice_details (invoice_id, medicine_id, medicine_name, price, qty, subtotal)
           VALUES (@inv, @mid, @name, @price, @qty, @sub)`,
          {
            inv: [sql.Int, invoiceId],
            mid: [sql.Int, l.id],
            name: [sql.NVarChar(255), l.name],
            price: [sql.Decimal(10, 2), l.price],
            qty: [sql.Int, l.sellQty],
            sub: [sql.Decimal(10, 2), l.line],
          },
          tx,
        );
        await moveStock(tx, { medicineId: l.id, delta: -l.sellQty, type: "SALE", reference: invoice_no, employeeId: req.user.id, name: l.name });
      }
      return invoice_no;
    });

    res.status(201).json({ message: "លក់បានជោគជ័យ", invoice_no: invoiceNo, ...(await loadInvoice("i.invoice_no", invoiceNo, sql.VarChar(50))) });
  }),
);

// GET /api/sales?from=&to=&q=&payment_method=&employee_id=
router.get(
  "/sales",
  ah(async (req, res) => {
    const { from, to } = dateRange(req.query, 30);
    const p = { from: [sql.Date, from], to: [sql.Date, to] };
    const where = ["i.sale_date BETWEEN @from AND @to"];
    const q = str(req.query.q, { field: "ស្វែងរក", max: 50 });
    if (q) {
      where.push("i.invoice_no LIKE @q");
      p.q = [sql.VarChar(60), `%${q.replace(/[%_[\]]/g, "")}%`];
    }
    const method = oneOf(req.query.payment_method, PAYMENT_METHODS, { field: "វិធីបង់ប្រាក់" });
    if (method) {
      where.push("i.payment_method = @method");
      p.method = [sql.VarChar(20), method];
    }
    if (ownSalesOnly(req.user)) {
      where.push("i.employee_id = @me");
      p.me = [sql.Int, req.user.id];
    } else {
      const emp = int(req.query.employee_id, { field: "បុគ្គលិក", min: 1 });
      if (emp) {
        where.push("i.employee_id = @emp");
        p.emp = [sql.Int, emp];
      }
    }
    const r = await query(
      `SELECT TOP 1000 i.id, i.invoice_no, i.sale_date, i.created_at, i.subtotal, i.discount, i.total_amount,
              i.payment_method, i.paid_amount, i.exchange_rate, e.name AS cashier_name,
              (SELECT COUNT(*) FROM invoice_details d WHERE d.invoice_id = i.id) AS line_count,
              (SELECT ISNULL(SUM(d.qty), 0) FROM invoice_details d WHERE d.invoice_id = i.id) AS item_count,
              (SELECT STRING_AGG(CONCAT(d.medicine_name, N' ×', d.qty), N', ') FROM invoice_details d WHERE d.invoice_id = i.id) AS items_summary
       FROM invoices i LEFT JOIN employees e ON e.id = i.employee_id
       WHERE ${where.join(" AND ")}
       ORDER BY i.id DESC`,
      p,
    );
    res.json({ from, to, rows: r.recordset });
  }),
);

const byNumber = ah(async (req, res) => {
  const no = str(req.params.invoice_no, { field: "លេខវិក្កយបត្រ", max: 50, required: true });
  res.json(await loadInvoice("i.invoice_no", no, sql.VarChar(50)));
});
router.get("/sales/invoice/:invoice_no", byNumber);
router.get("/sales/by-invoice/:invoice_no", byNumber); // original route, kept for compatibility

router.get(
  "/sales/:id",
  validateId,
  ah(async (req, res) => {
    const data = await loadInvoice("i.id", req.params.id, sql.Int);
    if (ownSalesOnly(req.user) && data.invoice.employee_id !== req.user.id) {
      throw new HttpError(403, "អ្នកអាចមើលបានតែវិក្កយបត្ររបស់ខ្លួនឯង");
    }
    res.json(data);
  }),
);

module.exports = router;
