const router = require("express").Router();
const { query, sql, withTransaction } = require("../db");
const { ah, HttpError } = require("../http");
const { validateId } = require("../middleware/auth");
const { str, int, date, oneOf } = require("../validate");
const { moveStock } = require("../stock");

// Mounted behind authorize("Admin", "Pharmacist").

router.get(
  "/",
  ah(async (req, res) => {
    const status = oneOf(req.query.status, ["Pending", "Dispensed", "Cancelled"], { field: "ស្ថានភាព" });
    const r = await query(
      `SELECT TOP 500 p.id, p.patient_name, p.doctor_name, p.prescription_date, p.status, p.notes,
              p.dispensed_date, e.name AS dispensed_by_name,
              (SELECT COUNT(*) FROM prescription_items pi WHERE pi.prescription_id = p.id) AS item_count
       FROM prescriptions p LEFT JOIN employees e ON e.id = p.dispensed_by
       ${status ? "WHERE p.status = @status" : ""}
       ORDER BY CASE WHEN p.status = 'Pending' THEN 0 ELSE 1 END, p.prescription_date DESC, p.id DESC`,
      status ? { status: [sql.NVarChar(20), status] } : {},
    );
    res.json(r.recordset);
  }),
);

router.get(
  "/:id",
  validateId,
  ah(async (req, res) => {
    const p = await query(
      `SELECT p.*, e.name AS dispensed_by_name FROM prescriptions p
       LEFT JOIN employees e ON e.id = p.dispensed_by WHERE p.id = @id`,
      { id: [sql.Int, req.params.id] },
    );
    if (!p.recordset.length) throw new HttpError(404, "រកមិនឃើញវេជ្ជបញ្ជា");
    const items = await query(
      `SELECT pi.id, pi.medicine_id, m.name AS medicine_name, m.unit, m.qty AS in_stock, pi.qty, pi.dosage
       FROM prescription_items pi JOIN medicines m ON m.id = pi.medicine_id
       WHERE pi.prescription_id = @id ORDER BY pi.id`,
      { id: [sql.Int, req.params.id] },
    );
    res.json({ prescription: p.recordset[0], items: items.recordset });
  }),
);

router.post(
  "/",
  ah(async (req, res) => {
    const b = req.body;
    const head = {
      patient: str(b.patient_name, { field: "ឈ្មោះអ្នកជំងឺ", max: 100, required: true }),
      doctor: str(b.doctor_name, { field: "ឈ្មោះគ្រូពេទ្យ", max: 100, required: true }),
      date: date(b.prescription_date, { field: "កាលបរិច្ឆេទ", required: true }),
      notes: str(b.notes, { field: "កំណត់សម្គាល់", max: 500 }),
    };
    if (!Array.isArray(b.items) || !b.items.length) throw new HttpError(400, "សូមបន្ថែមថ្នាំយ៉ាងហោចណាស់មួយ");
    const items = b.items.slice(0, 50).map((it) => ({
      medicine_id: int(it.medicine_id, { field: "ថ្នាំ", min: 1, required: true }),
      qty: int(it.qty, { field: "បរិមាណ", min: 1, max: 10000, required: true }),
      dosage: str(it.dosage, { field: "កម្រិតប្រើ", max: 50 }),
    }));
    const id = await withTransaction(async (tx) => {
      const r = await query(
        `INSERT INTO prescriptions (patient_name, doctor_name, prescription_date, notes, status)
         OUTPUT INSERTED.id VALUES (@p, @d, @date, @n, 'Pending')`,
        {
          p: [sql.NVarChar(100), head.patient],
          d: [sql.NVarChar(100), head.doctor],
          date: [sql.Date, head.date],
          n: [sql.NVarChar(500), head.notes],
        },
        tx,
      );
      const presId = r.recordset[0].id;
      for (const it of items) {
        await query(
          "INSERT INTO prescription_items (prescription_id, medicine_id, qty, dosage) VALUES (@p, @m, @q, @d)",
          { p: [sql.Int, presId], m: [sql.Int, it.medicine_id], q: [sql.Int, it.qty], d: [sql.NVarChar(50), it.dosage] },
          tx,
        );
      }
      return presId;
    });
    res.status(201).json({ id, message: "បានរក្សាទុកវេជ្ជបញ្ជា" });
  }),
);

router.put(
  "/:id/dispense",
  validateId,
  ah(async (req, res) => {
    const id = req.params.id;
    await withTransaction(async (tx) => {
      const p = await query("SELECT status FROM prescriptions WITH (UPDLOCK) WHERE id = @id", { id: [sql.Int, id] }, tx);
      if (!p.recordset.length) throw new HttpError(404, "រកមិនឃើញវេជ្ជបញ្ជា");
      if (p.recordset[0].status !== "Pending") throw new HttpError(409, "វេជ្ជបញ្ជានេះមិនស្ថិតក្នុងស្ថានភាពរង់ចាំទេ");
      const items = await query(
        `SELECT pi.medicine_id, pi.qty, m.name, DATEDIFF(day, CAST(GETDATE() AS date), m.expiry_date) AS days_left
         FROM prescription_items pi JOIN medicines m ON m.id = pi.medicine_id WHERE pi.prescription_id = @id`,
        { id: [sql.Int, id] },
        tx,
      );
      for (const it of items.recordset) {
        if (it.days_left < 0) throw new HttpError(400, `មិនអាចចែកថ្នាំ "${it.name}" បានទេ ព្រោះផុតកំណត់ហើយ`);
        await moveStock(tx, { medicineId: it.medicine_id, delta: -it.qty, type: "DISPENSE", reference: `RX-${id}`, employeeId: req.user.id, name: it.name });
      }
      await query(
        "UPDATE prescriptions SET status = 'Dispensed', dispensed_by = @by, dispensed_date = GETUTCDATE() WHERE id = @id",
        { id: [sql.Int, id], by: [sql.Int, req.user.id] },
        tx,
      );
    });
    res.json({ message: "បានចែកថ្នាំតាមវេជ្ជបញ្ជា" });
  }),
);

router.put(
  "/:id/cancel",
  validateId,
  ah(async (req, res) => {
    const r = await query("UPDATE prescriptions SET status = 'Cancelled' WHERE id = @id AND status = 'Pending'", {
      id: [sql.Int, req.params.id],
    });
    if (!r.rowsAffected[0]) throw new HttpError(409, "អាចបោះបង់បានតែវេជ្ជបញ្ជាដែលកំពុងរង់ចាំ");
    res.json({ message: "បានបោះបង់វេជ្ជបញ្ជា" });
  }),
);

module.exports = router;
