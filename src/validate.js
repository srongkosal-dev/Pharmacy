const { HttpError } = require("./http");

const str = (v, { field, max = 255, required = false } = {}) => {
  if (v === undefined || v === null || String(v).trim() === "") {
    if (required) throw new HttpError(400, `សូមបំពេញ ${field}`);
    return null;
  }
  const s = String(v).trim();
  if (s.length > max) throw new HttpError(400, `${field} វែងពេក (អតិបរមា ${max} តួអក្សរ)`);
  return s;
};

const int = (v, { field, min = 0, max = 1e9, required = false } = {}) => {
  if (v === undefined || v === null || v === "") {
    if (required) throw new HttpError(400, `សូមបំពេញ ${field}`);
    return null;
  }
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, `${field} ត្រូវតែជាចំនួនគត់ពី ${min} ដល់ ${max}`);
  return n;
};

const money = (v, { field, min = 0, max = 99999999, required = false } = {}) => {
  if (v === undefined || v === null || v === "") {
    if (required) throw new HttpError(400, `សូមបំពេញ ${field}`);
    return null;
  }
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw new HttpError(400, `${field} មិនត្រឹមត្រូវ`);
  return Math.round(n * 100) / 100;
};

const date = (v, { field, required = false } = {}) => {
  if (v === undefined || v === null || v === "") {
    if (required) throw new HttpError(400, `សូមបំពេញ ${field}`);
    return null;
  }
  const s = String(v).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) throw new HttpError(400, `${field} មិនត្រឹមត្រូវ`);
  return s;
};

const oneOf = (v, list, { field, required = false, fallback = null } = {}) => {
  if (v === undefined || v === null || v === "") {
    if (required) throw new HttpError(400, `សូមជ្រើស ${field}`);
    return fallback;
  }
  if (!list.includes(v)) throw new HttpError(400, `${field} មិនត្រឹមត្រូវ`);
  return v;
};

/** Parses ?from=&to= (YYYY-MM-DD); defaults to the last `days` days. */
const dateRange = (q, days = 30) => {
  const pad = (d) => d.toISOString().slice(0, 10);
  const now = new Date(Date.now() - new Date().getTimezoneOffset() * 60000);
  const to = date(q.to, { field: "ថ្ងៃបញ្ចប់" }) || pad(now);
  const from = date(q.from, { field: "ថ្ងៃចាប់ផ្តើម" }) || pad(new Date(now.getTime() - (days - 1) * 86400000));
  if (from > to) throw new HttpError(400, "ថ្ងៃចាប់ផ្តើមត្រូវតែមុនថ្ងៃបញ្ចប់");
  return { from, to };
};

module.exports = { str, int, money, date, oneOf, dateRange };
