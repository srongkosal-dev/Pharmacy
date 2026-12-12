const router = require("express").Router();
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { config } = require("../config");
const { query, sql } = require("../db");
const { ah, HttpError } = require("../http");
const { authenticate, loginLimiter, forgetUser } = require("../middleware/auth");
const { str } = require("../validate");

const publicUser = (u) => ({ id: u.id, name: u.name, username: u.username, role: u.role });

router.post(
  "/login",
  loginLimiter,
  ah(async (req, res) => {
    const username = str(req.body.username, { field: "ឈ្មោះអ្នកប្រើ", max: 100, required: true });
    const password = str(req.body.password, { field: "ពាក្យសម្ងាត់", max: 200, required: true });
    const r = await query("SELECT id, name, username, password, role, status FROM employees WHERE username = @u", {
      u: [sql.VarChar(100), username],
    });
    const user = r.recordset[0];
    // Only bcrypt hashes are accepted; legacy plain-text rows can never log in.
    const ok = user && /^\$2[aby]\$/.test(user.password) && (await bcrypt.compare(password, user.password));
    if (!ok) {
      req.loginFailed();
      throw new HttpError(401, "ឈ្មោះអ្នកប្រើ ឬពាក្យសម្ងាត់មិនត្រឹមត្រូវ");
    }
    if (user.status !== "Active") throw new HttpError(403, "គណនីនេះត្រូវបានផ្អាក សូមទាក់ទងអ្នកគ្រប់គ្រង");
    req.loginSucceeded();
    const token = jwt.sign({ id: user.id, role: user.role }, config.jwtSecret, { expiresIn: config.jwtExpiresIn });
    res.json({ token, user: publicUser(user) });
  }),
);

router.get("/me", authenticate, (req, res) => res.json({ user: req.user }));

router.post(
  "/me/password",
  authenticate,
  ah(async (req, res) => {
    const current = str(req.body.current_password, { field: "ពាក្យសម្ងាត់បច្ចុប្បន្ន", max: 200, required: true });
    const next = str(req.body.new_password, { field: "ពាក្យសម្ងាត់ថ្មី", max: 200, required: true });
    if (next.length < 6) throw new HttpError(400, "ពាក្យសម្ងាត់ថ្មីត្រូវមានយ៉ាងហោចណាស់ 6 តួអក្សរ");
    const r = await query("SELECT password FROM employees WHERE id = @id", { id: [sql.Int, req.user.id] });
    const hash = r.recordset[0]?.password || "";
    if (!/^\$2[aby]\$/.test(hash) || !(await bcrypt.compare(current, hash))) {
      throw new HttpError(400, "ពាក្យសម្ងាត់បច្ចុប្បន្នមិនត្រឹមត្រូវ");
    }
    await query("UPDATE employees SET password = @p WHERE id = @id", {
      p: [sql.NVarChar(255), await bcrypt.hash(next, 10)],
      id: [sql.Int, req.user.id],
    });
    forgetUser(req.user.id);
    res.json({ message: "បានប្តូរពាក្យសម្ងាត់" });
  }),
);

module.exports = router;
