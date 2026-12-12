/** Error with an HTTP status and a message that is safe to show to the user. */
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Wraps an async route so rejected promises reach the error handler. */
const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function notFound(req, res) {
  res.status(404).json({ error: "រកមិនឃើញ API នេះទេ" });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err && err.type === "entity.parse.failed") return res.status(400).json({ error: "JSON មិនត្រឹមត្រូវ" });
  if (err && /UNIQUE KEY|duplicate key/i.test(err.message || "")) {
    return res.status(409).json({ error: "ទិន្នន័យនេះមានរួចហើយ (ស្ទួន)" });
  }
  if (err && /REFERENCE constraint/i.test(err.message || "")) {
    return res.status(409).json({ error: "មិនអាចលុបបានទេ ព្រោះទិន្នន័យនេះកំពុងត្រូវបានប្រើ" });
  }
  console.error(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl}:`, err);
  const dbDown = err && /ESOCKET|ETIMEOUT|ELOGIN|ECONNCLOSED|Failed to connect/i.test(`${err.code} ${err.message}`);
  res.status(dbDown ? 503 : 500).json({
    error: dbDown ? "មិនអាចភ្ជាប់ទៅមូលដ្ឋានទិន្នន័យបានទេ" : "មានបញ្ហានៅលើម៉ាស៊ីនមេ សូមព្យាយាមម្តងទៀត",
  });
}

module.exports = { HttpError, ah, notFound, errorHandler };
