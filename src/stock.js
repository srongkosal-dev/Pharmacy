const { query, sql } = require("./db");
const { HttpError } = require("./http");

/**
 * Changes a medicine's stock inside a transaction and records the movement.
 * A negative delta can never take stock below zero (guarded in the UPDATE).
 * Returns the new balance.
 */
async function moveStock(tx, { medicineId, delta, type, reference = null, note = null, employeeId = null, name }) {
  const r = await query(
    `UPDATE medicines SET qty = qty + @delta, updated_at = SYSUTCDATETIME()
     OUTPUT INSERTED.qty
     WHERE id = @id AND qty + @delta >= 0`,
    { id: [sql.Int, medicineId], delta: [sql.Int, delta] },
    tx,
  );
  if (!r.recordset.length) {
    throw new HttpError(409, `ស្តុកមិនគ្រប់គ្រាន់សម្រាប់ "${name || `#${medicineId}`}"`);
  }
  const balance = r.recordset[0].qty;
  await query(
    `INSERT INTO stock_movements (medicine_id, change_qty, balance_after, type, reference, note, employee_id)
     VALUES (@mid, @delta, @bal, @type, @ref, @note, @emp)`,
    {
      mid: [sql.Int, medicineId],
      delta: [sql.Int, delta],
      bal: [sql.Int, balance],
      type: [sql.VarChar(20), type],
      ref: [sql.NVarChar(100), reference],
      note: [sql.NVarChar(255), note],
      emp: [sql.Int, employeeId],
    },
    tx,
  );
  return balance;
}

module.exports = { moveStock };
