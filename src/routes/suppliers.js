const router = require("express").Router();
const { query, sql } = require("../db");
const { ah, HttpError } = require("../http");
const { validateId } = require("../middleware/auth");
const { str } = require("../validate");

// Mounted behind authorize("Admin", "Manager").

router.get(
  "/",
  ah(async (req, res) => {
    const r = await query(`
      SELECT s.*,
        (SELECT COUNT(*) FROM purchase_orders po WHERE po.supplier_id = s.id) AS order_count,
        (SELECT ISNULL(SUM(po.total_amount), 0) FROM purchase_orders po WHERE po.supplier_id = s.id AND po.status = 'Received') AS received_total
      FROM suppliers s ORDER BY s.name`);
    res.json(r.recordset);
  }),
);

function readBody(b) {
  const s = {
    name: str(b.name, { field: "ឈ្មោះក្រុមហ៊ុន", max: 100, required: true }),
    contact: str(b.contact, { field: "អ្នកទំនាក់ទំនង", max: 100 }),
    phone: str(b.phone, { field: "ទូរស័ព្ទ", max: 20 }),
    email: str(b.email, { field: "អ៊ីមែល", max: 100 }),
    address: str(b.address, { field: "អាសយដ្ឋាន", max: 255 }),
  };
  if (s.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.email)) throw new HttpError(400, "អ៊ីមែលមិនត្រឹមត្រូវ");
  return s;
}
const params = (s) => ({
  name: [sql.NVarChar(100), s.name],
  contact: [sql.NVarChar(100), s.contact],
  phone: [sql.NVarChar(20), s.phone],
  email: [sql.NVarChar(100), s.email],
  address: [sql.NVarChar(255), s.address],
});

router.post(
  "/",
  ah(async (req, res) => {
    const r = await query(
      `INSERT INTO suppliers (name, contact, phone, email, address) OUTPUT INSERTED.id
       VALUES (@name, @contact, @phone, @email, @address)`,
      params(readBody(req.body)),
    );
    res.status(201).json({ id: r.recordset[0].id, message: "បានបន្ថែមអ្នកផ្គត់ផ្គង់" });
  }),
);

router.put(
  "/:id",
  validateId,
  ah(async (req, res) => {
    const r = await query(
      `UPDATE suppliers SET name = @name, contact = @contact, phone = @phone, email = @email, address = @address WHERE id = @id`,
      { ...params(readBody(req.body)), id: [sql.Int, req.params.id] },
    );
    if (!r.rowsAffected[0]) throw new HttpError(404, "រកមិនឃើញអ្នកផ្គត់ផ្គង់");
    res.json({ message: "បានកែអ្នកផ្គត់ផ្គង់" });
  }),
);

router.delete(
  "/:id",
  validateId,
  ah(async (req, res) => {
    const used = await query("SELECT COUNT(*) AS n FROM purchase_orders WHERE supplier_id = @id", { id: [sql.Int, req.params.id] });
    if (used.recordset[0].n > 0) throw new HttpError(409, "មិនអាចលុបបានទេ ព្រោះមានការបញ្ជាទិញពីអ្នកផ្គត់ផ្គង់នេះ");
    const r = await query("DELETE FROM suppliers WHERE id = @id", { id: [sql.Int, req.params.id] });
    if (!r.rowsAffected[0]) throw new HttpError(404, "រកមិនឃើញអ្នកផ្គត់ផ្គង់");
    res.json({ message: "បានលុបអ្នកផ្គត់ផ្គង់" });
  }),
);

module.exports = router;
