const router = require("express").Router();
const { query, sql } = require("../db");
const { ah, HttpError } = require("../http");
const { authorize, validateId } = require("../middleware/auth");
const { str } = require("../validate");

router.get(
  "/",
  ah(async (req, res) => {
    const r = await query(`
      SELECT c.id, c.name, c.description,
        (SELECT COUNT(*) FROM medicines m WHERE m.category_id = c.id AND m.is_active = 1) AS medicine_count
      FROM categories c ORDER BY c.name`);
    res.json(r.recordset);
  }),
);

const body = (b) => ({
  name: str(b.name, { field: "ឈ្មោះប្រភេទ", max: 100, required: true }),
  description: str(b.description, { field: "ការពិពណ៌នា", max: 255 }),
});

router.post(
  "/",
  authorize("Admin", "Manager"),
  ah(async (req, res) => {
    const c = body(req.body);
    const r = await query("INSERT INTO categories (name, description) OUTPUT INSERTED.id VALUES (@n, @d)", {
      n: [sql.NVarChar(100), c.name],
      d: [sql.NVarChar(255), c.description],
    });
    res.status(201).json({ id: r.recordset[0].id, message: "បានបន្ថែមប្រភេទ" });
  }),
);

router.put(
  "/:id",
  authorize("Admin", "Manager"),
  validateId,
  ah(async (req, res) => {
    const c = body(req.body);
    const r = await query("UPDATE categories SET name = @n, description = @d WHERE id = @id", {
      id: [sql.Int, req.params.id],
      n: [sql.NVarChar(100), c.name],
      d: [sql.NVarChar(255), c.description],
    });
    if (!r.rowsAffected[0]) throw new HttpError(404, "រកមិនឃើញប្រភេទ");
    res.json({ message: "បានកែប្រភេទ" });
  }),
);

router.delete(
  "/:id",
  authorize("Admin", "Manager"),
  validateId,
  ah(async (req, res) => {
    const used = await query("SELECT COUNT(*) AS n FROM medicines WHERE category_id = @id", { id: [sql.Int, req.params.id] });
    if (used.recordset[0].n > 0) throw new HttpError(409, "មិនអាចលុបបានទេ ព្រោះមានថ្នាំនៅក្នុងប្រភេទនេះ");
    const r = await query("DELETE FROM categories WHERE id = @id", { id: [sql.Int, req.params.id] });
    if (!r.rowsAffected[0]) throw new HttpError(404, "រកមិនឃើញប្រភេទ");
    res.json({ message: "បានលុបប្រភេទ" });
  }),
);

module.exports = router;
