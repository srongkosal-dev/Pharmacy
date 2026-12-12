const router = require("express").Router();
const { query, sql } = require("../db");
const { ah } = require("../http");
const { authorize } = require("../middleware/auth");
const { str, int } = require("../validate");
const { getSettings } = require("../settings");

router.get("/", ah(async (req, res) => res.json(await getSettings())));

router.put(
  "/",
  authorize("Admin"),
  ah(async (req, res) => {
    const b = req.body;
    const values = {
      shop_name: str(b.shop_name, { field: "ឈ្មោះហាង", max: 100, required: true }),
      shop_address: str(b.shop_address, { field: "អាសយដ្ឋាន", max: 255 }) || "",
      shop_phone: str(b.shop_phone, { field: "ទូរស័ព្ទ", max: 50 }) || "",
      exchange_rate: String(int(b.exchange_rate, { field: "អត្រាប្តូរប្រាក់", min: 1000, max: 10000, required: true })),
      expiry_warning_days: String(int(b.expiry_warning_days, { field: "ចំនួនថ្ងៃព្រមានផុតកំណត់", min: 1, max: 365, required: true })),
      receipt_footer: str(b.receipt_footer, { field: "សារនៅចុងបង្កាន់ដៃ", max: 200 }) || "",
    };
    for (const [key, value] of Object.entries(values)) {
      await query(
        `MERGE settings AS t USING (SELECT @k AS [key]) AS s ON t.[key] = s.[key]
         WHEN MATCHED THEN UPDATE SET [value] = @v, updated_at = SYSUTCDATETIME()
         WHEN NOT MATCHED THEN INSERT ([key], [value]) VALUES (@k, @v);`,
        { k: [sql.VarChar(50), key], v: [sql.NVarChar(500), value] },
      );
    }
    res.json({ message: "បានរក្សាទុកការកំណត់", settings: await getSettings() });
  }),
);

module.exports = router;
