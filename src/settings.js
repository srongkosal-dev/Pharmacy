const { query } = require("./db");

const DEFAULTS = {
  shop_name: "ឱសថស្ថាន PharmaSys",
  shop_address: "",
  shop_phone: "",
  exchange_rate: "4100",
  expiry_warning_days: "90",
  receipt_footer: "សូមអរគុណ!",
};

async function getSettings(executor) {
  const r = await query("SELECT [key], [value] FROM settings", {}, executor);
  const out = { ...DEFAULTS };
  for (const row of r.recordset) if (!row.key.startsWith("_")) out[row.key] = row.value ?? "";
  return {
    ...out,
    exchange_rate: Number(out.exchange_rate) || 4100,
    expiry_warning_days: Number(out.expiry_warning_days) || 90,
  };
}

module.exports = { DEFAULTS, getSettings };
