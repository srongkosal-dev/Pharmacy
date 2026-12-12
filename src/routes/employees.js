const router = require("express").Router();
const bcrypt = require("bcryptjs");
const { query, sql } = require("../db");
const { ah, HttpError } = require("../http");
const { ROLES, validateId, forgetUser } = require("../middleware/auth");
const { str, oneOf } = require("../validate");

// All routes here are mounted behind authorize("Admin").

router.get(
  "/",
  ah(async (req, res) => {
    const r = await query(`
      SELECT e.id, e.name, e.username, e.role, e.phone, e.status, e.created_at,
             (SELECT COUNT(*) FROM invoices i WHERE i.employee_id = e.id) AS invoice_count,
             (SELECT MAX(i.created_at) FROM invoices i WHERE i.employee_id = e.id) AS last_sale_at
      FROM employees e ORDER BY e.status, e.role, e.name`);
    res.json(r.recordset);
  }),
);

function readBody(b) {
  const e = {
    name: str(b.name, { field: "ឈ្មោះ", max: 255, required: true }),
    username: str(b.username, { field: "ឈ្មោះអ្នកប្រើ", max: 100, required: true }),
    role: oneOf(b.role, ROLES, { field: "តួនាទី", required: true }),
    phone: str(b.phone, { field: "លេខទូរស័ព្ទ", max: 50, required: true }),
    status: oneOf(b.status, ["Active", "Suspended"], { field: "ស្ថានភាព", fallback: "Active" }),
  };
  if (!/^@?[A-Za-z0-9._-]{3,100}$/.test(e.username)) {
    throw new HttpError(400, "ឈ្មោះអ្នកប្រើត្រូវមាន 3 តួអក្សរឡើងទៅ (អក្សរឡាតាំង លេខ . _ -)");
  }
  if (!/^[0-9+\s-]{6,20}$/.test(e.phone)) throw new HttpError(400, "លេខទូរស័ព្ទមិនត្រឹមត្រូវ");
  return e;
}

function readPassword(v, required) {
  const p = str(v, { field: "ពាក្យសម្ងាត់", max: 200, required });
  if (p && p.length < 6) throw new HttpError(400, "ពាក្យសម្ងាត់ត្រូវមានយ៉ាងហោចណាស់ 6 តួអក្សរ");
  return p;
}

async function activeAdminsExcept(id) {
  const r = await query("SELECT COUNT(*) AS n FROM employees WHERE role = 'Admin' AND status = 'Active' AND id <> @id", {
    id: [sql.Int, id],
  });
  return r.recordset[0].n;
}

router.post(
  "/",
  ah(async (req, res) => {
    const e = readBody(req.body);
    const password = readPassword(req.body.password, true);
    const r = await query(
      `INSERT INTO employees (name, username, password, role, phone, status)
       OUTPUT INSERTED.id VALUES (@name, @username, @password, @role, @phone, @status)`,
      {
        name: [sql.NVarChar(255), e.name],
        username: [sql.VarChar(100), e.username],
        password: [sql.NVarChar(255), await bcrypt.hash(password, 10)],
        role: [sql.VarChar(20), e.role],
        phone: [sql.VarChar(50), e.phone],
        status: [sql.VarChar(20), e.status],
      },
    );
    res.status(201).json({ id: r.recordset[0].id, message: "បានបង្កើតគណនីបុគ្គលិក" });
  }),
);

router.put(
  "/:id",
  validateId,
  ah(async (req, res) => {
    const id = req.params.id;
    const e = readBody(req.body);
    const password = readPassword(req.body.password, false);
    if (id === req.user.id && (e.role !== "Admin" || e.status !== "Active")) {
      throw new HttpError(400, "អ្នកមិនអាចដកសិទ្ធិ Admin ឬផ្អាកគណនីខ្លួនឯងបានទេ");
    }
    if ((e.role !== "Admin" || e.status !== "Active") && (await activeAdminsExcept(id)) === 0) {
      const cur = await query("SELECT role, status FROM employees WHERE id = @id", { id: [sql.Int, id] });
      const c = cur.recordset[0];
      if (c && c.role === "Admin" && c.status === "Active") throw new HttpError(400, "ត្រូវមាន Admin សកម្មយ៉ាងហោចណាស់ម្នាក់");
    }
    const p = {
      id: [sql.Int, id],
      name: [sql.NVarChar(255), e.name],
      username: [sql.VarChar(100), e.username],
      role: [sql.VarChar(20), e.role],
      phone: [sql.VarChar(50), e.phone],
      status: [sql.VarChar(20), e.status],
    };
    if (password) p.password = [sql.NVarChar(255), await bcrypt.hash(password, 10)];
    const r = await query(
      `UPDATE employees SET name = @name, username = @username, role = @role, phone = @phone, status = @status
       ${password ? ", password = @password" : ""} WHERE id = @id`,
      p,
    );
    if (!r.rowsAffected[0]) throw new HttpError(404, "រកមិនឃើញបុគ្គលិក");
    forgetUser(id);
    res.json({ message: password ? "បានកែព័ត៌មាន និងប្តូរពាក្យសម្ងាត់" : "បានកែព័ត៌មានបុគ្គលិក" });
  }),
);

router.delete(
  "/:id",
  validateId,
  ah(async (req, res) => {
    const id = req.params.id;
    if (id === req.user.id) throw new HttpError(400, "អ្នកមិនអាចលុបគណនីខ្លួនឯងបានទេ");
    const used = await query(
      `SELECT (SELECT COUNT(*) FROM invoices WHERE employee_id = @id)
            + (SELECT COUNT(*) FROM purchase_orders WHERE created_by = @id OR approved_by = @id OR received_by = @id)
            + (SELECT COUNT(*) FROM prescriptions WHERE dispensed_by = @id)
            + (SELECT COUNT(*) FROM stock_movements WHERE employee_id = @id) AS n`,
      { id: [sql.Int, id] },
    );
    if (used.recordset[0].n > 0) {
      throw new HttpError(409, "បុគ្គលិកនេះមានប្រវត្តិការងារ មិនអាចលុបបានទេ — សូមផ្អាកគណនីជំនួសវិញ");
    }
    const r = await query("DELETE FROM employees WHERE id = @id", { id: [sql.Int, id] });
    if (!r.rowsAffected[0]) throw new HttpError(404, "រកមិនឃើញបុគ្គលិក");
    forgetUser(id);
    res.json({ message: "បានលុបបុគ្គលិក" });
  }),
);

module.exports = router;
