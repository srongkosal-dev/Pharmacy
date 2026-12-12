const jwt = require("jsonwebtoken");
const { config } = require("../config");
const { query, sql } = require("../db");
const { HttpError } = require("../http");

const ROLES = ["Admin", "Manager", "Pharmacist", "Cashier"];

// Short cache so a suspended account or changed role takes effect within seconds,
// without a database round-trip on every single request.
const CACHE_MS = 15000;
const userCache = new Map();

async function loadUser(id) {
  const hit = userCache.get(id);
  if (hit && hit.at > Date.now() - CACHE_MS) return hit.user;
  const r = await query("SELECT id, name, username, role, status FROM employees WHERE id = @id", {
    id: [sql.Int, id],
  });
  const user = r.recordset[0] || null;
  userCache.set(id, { at: Date.now(), user });
  return user;
}

function forgetUser(id) {
  userCache.delete(Number(id));
}

/** Verifies the Bearer JWT and re-checks the account is still active. */
async function authenticate(req, res, next) {
  try {
    const header = req.headers.authorization || "";
    if (!header.startsWith("Bearer ")) throw new HttpError(401, "សូមចូលគណនីជាមុនសិន");
    let payload;
    try {
      payload = jwt.verify(header.slice(7), config.jwtSecret);
    } catch {
      throw new HttpError(401, "សម័យប្រើប្រាស់បានផុតកំណត់ សូមចូលម្តងទៀត");
    }
    const user = await loadUser(Number(payload.id));
    if (!user) throw new HttpError(401, "រកមិនឃើញគណនីទេ");
    if (user.status !== "Active") throw new HttpError(401, "គណនីនេះត្រូវបានផ្អាក");
    req.user = { id: user.id, name: user.name, username: user.username, role: user.role };
    next();
  } catch (err) {
    next(err);
  }
}

/** Allows the request only for the listed roles. */
const authorize =
  (...roles) =>
  (req, res, next) => {
    if (!req.user) return next(new HttpError(401, "សូមចូលគណនីជាមុនសិន"));
    if (!roles.includes(req.user.role)) return next(new HttpError(403, "អ្នកមិនមានសិទ្ធិធ្វើសកម្មភាពនេះទេ"));
    next();
  };

/** Validates :id route params as positive integers. */
function validateId(req, res, next) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return next(new HttpError(400, "លេខសម្គាល់មិនត្រឹមត្រូវ"));
  req.params.id = id;
  next();
}

// Simple in-memory brute-force protection for the login route.
const attempts = new Map();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILS = 5;

function loginLimiter(req, res, next) {
  const key = `${req.ip}|${String(req.body?.username || "").toLowerCase()}`;
  const now = Date.now();
  const entry = attempts.get(key);
  if (entry && entry.until > now) {
    const mins = Math.ceil((entry.until - now) / 60000);
    return next(new HttpError(429, `ព្យាយាមខុសច្រើនដងពេក សូមរង់ចាំ ${mins} នាទី`));
  }
  req.loginFailed = () => {
    const e = attempts.get(key) || { count: 0, until: 0 };
    e.count += 1;
    if (e.count >= MAX_FAILS) {
      e.until = now + WINDOW_MS;
      e.count = 0;
    }
    attempts.set(key, e);
  };
  req.loginSucceeded = () => attempts.delete(key);
  next();
}

module.exports = { ROLES, authenticate, authorize, validateId, loginLimiter, forgetUser };
