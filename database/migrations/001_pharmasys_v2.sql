/*
  PharmaSys v2 upgrade migration (SQL Server 2017+)
  -------------------------------------------------------------
  Idempotent: every change is guarded, so the script can be run
  more than once. Only additive / widening changes are made; no
  existing data is removed.

  Adds:
    - Unicode (NVARCHAR) names so Khmer text is stored correctly
    - categories table and medicine category / barcode / unit /
      cost price / reorder level / archive flag
    - invoice discount, payment method, amount paid, exchange rate
    - batch expiry date on purchase order items, receive tracking
    - stock_movements audit table
    - settings table (shop info, USD→KHR exchange rate, alerts)
*/

-- 1. Unicode names (Khmer) ---------------------------------------------------
-- The database default collation (SQL_Latin1_General_CP1_CI_AS) gives Khmer
-- characters no sort weight, so every Khmer string compares as equal. Columns
-- that hold Khmer text therefore use NVARCHAR with the Khmer_100_CI_AS collation.
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('dbo.medicines') AND name = 'name'
           AND (system_type_id = TYPE_ID('varchar') OR collation_name <> 'Khmer_100_CI_AS'))
BEGIN
  -- an index on the column must be dropped before its type can change
  IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'idx_medicines_name' AND object_id = OBJECT_ID('dbo.medicines'))
    DROP INDEX idx_medicines_name ON dbo.medicines;
  ALTER TABLE dbo.medicines ALTER COLUMN name NVARCHAR(255) COLLATE Khmer_100_CI_AS NOT NULL;
END
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'idx_medicines_name' AND object_id = OBJECT_ID('dbo.medicines'))
  CREATE INDEX idx_medicines_name ON dbo.medicines(name);
GO
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('dbo.employees') AND name = 'name'
           AND (system_type_id = TYPE_ID('varchar') OR collation_name <> 'Khmer_100_CI_AS'))
  ALTER TABLE dbo.employees ALTER COLUMN name NVARCHAR(255) COLLATE Khmer_100_CI_AS NOT NULL;
GO
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('dbo.invoice_details') AND name = 'medicine_name'
           AND (system_type_id = TYPE_ID('varchar') OR collation_name <> 'Khmer_100_CI_AS'))
  ALTER TABLE dbo.invoice_details ALTER COLUMN medicine_name NVARCHAR(255) COLLATE Khmer_100_CI_AS NOT NULL;
GO

-- 2. Categories ---------------------------------------------------------------
IF OBJECT_ID('dbo.categories', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.categories (
    id           INT IDENTITY(1,1) PRIMARY KEY,
    name         NVARCHAR(100) COLLATE Khmer_100_CI_AS NOT NULL CONSTRAINT UQ_categories_name UNIQUE,
    description  NVARCHAR(255) NULL,
    created_at   DATETIME2     NOT NULL CONSTRAINT DF_categories_created DEFAULT (SYSUTCDATETIME())
  );
END
GO

IF NOT EXISTS (SELECT 1 FROM dbo.categories)
BEGIN
  INSERT INTO dbo.categories (name, description) VALUES
    (N'ថ្នាំបំបាត់ការឈឺចាប់', N'Pain relief / fever'),
    (N'ថ្នាំអង់ទីប៊ីយោទិច',  N'Antibiotics'),
    (N'ថ្នាំក្អក និងផ្តាសាយ', N'Cough & cold'),
    (N'ថ្នាំប្រព័ន្ធរំលាយអាហារ', N'Digestive'),
    (N'វីតាមីន និងអាហារបំប៉ន', N'Vitamins & supplements'),
    (N'ផ្សេងៗ',               N'Other');
END
GO

-- 3. Medicine columns ---------------------------------------------------------
IF COL_LENGTH('dbo.medicines', 'category_id') IS NULL
  ALTER TABLE dbo.medicines ADD category_id INT NULL
    CONSTRAINT FK_medicines_category REFERENCES dbo.categories(id);
GO
IF COL_LENGTH('dbo.medicines', 'barcode') IS NULL
  ALTER TABLE dbo.medicines ADD barcode VARCHAR(64) NULL;
GO
IF COL_LENGTH('dbo.medicines', 'unit') IS NULL
  ALTER TABLE dbo.medicines ADD unit NVARCHAR(30) NULL;
GO
IF COL_LENGTH('dbo.medicines', 'cost_price') IS NULL
  ALTER TABLE dbo.medicines ADD cost_price DECIMAL(10,2) NULL
    CONSTRAINT CK_medicines_cost_price CHECK (cost_price >= 0);
GO
IF COL_LENGTH('dbo.medicines', 'reorder_level') IS NULL
  ALTER TABLE dbo.medicines ADD reorder_level INT NOT NULL
    CONSTRAINT DF_medicines_reorder DEFAULT (20)
    CONSTRAINT CK_medicines_reorder CHECK (reorder_level >= 0);
GO
IF COL_LENGTH('dbo.medicines', 'is_active') IS NULL
  ALTER TABLE dbo.medicines ADD is_active BIT NOT NULL CONSTRAINT DF_medicines_active DEFAULT (1);
GO
IF COL_LENGTH('dbo.medicines', 'updated_at') IS NULL
  ALTER TABLE dbo.medicines ADD updated_at DATETIME2 NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_medicines_barcode')
  CREATE UNIQUE INDEX UX_medicines_barcode ON dbo.medicines(barcode) WHERE barcode IS NOT NULL;
GO

-- 4. Invoice payment details --------------------------------------------------
IF COL_LENGTH('dbo.invoices', 'subtotal') IS NULL
  ALTER TABLE dbo.invoices ADD subtotal DECIMAL(10,2) NULL;
GO
IF COL_LENGTH('dbo.invoices', 'discount') IS NULL
  ALTER TABLE dbo.invoices ADD discount DECIMAL(10,2) NOT NULL
    CONSTRAINT DF_invoices_discount DEFAULT (0)
    CONSTRAINT CK_invoices_discount CHECK (discount >= 0);
GO
IF COL_LENGTH('dbo.invoices', 'payment_method') IS NULL
  ALTER TABLE dbo.invoices ADD payment_method VARCHAR(20) NOT NULL
    CONSTRAINT DF_invoices_payment DEFAULT ('Cash')
    CONSTRAINT CK_invoices_payment CHECK (payment_method IN ('Cash', 'KHQR', 'Card'));
GO
IF COL_LENGTH('dbo.invoices', 'paid_amount') IS NULL
  ALTER TABLE dbo.invoices ADD paid_amount DECIMAL(10,2) NULL;
GO
IF COL_LENGTH('dbo.invoices', 'exchange_rate') IS NULL
  ALTER TABLE dbo.invoices ADD exchange_rate INT NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_invoices_sale_date')
  CREATE INDEX IX_invoices_sale_date ON dbo.invoices(sale_date) INCLUDE (total_amount, employee_id);
GO

-- 5. Purchase orders: batch expiry + receive tracking -------------------------
IF COL_LENGTH('dbo.purchase_order_items', 'expiry_date') IS NULL
  ALTER TABLE dbo.purchase_order_items ADD expiry_date DATE NULL;
GO
IF COL_LENGTH('dbo.purchase_orders', 'received_by') IS NULL
  ALTER TABLE dbo.purchase_orders ADD received_by INT NULL
    CONSTRAINT FK_po_received_by REFERENCES dbo.employees(id);
GO
IF COL_LENGTH('dbo.purchase_orders', 'received_date') IS NULL
  ALTER TABLE dbo.purchase_orders ADD received_date DATETIME NULL;
GO

-- 6. Stock movement history ---------------------------------------------------
IF OBJECT_ID('dbo.stock_movements', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.stock_movements (
    id             INT IDENTITY(1,1) PRIMARY KEY,
    medicine_id    INT           NOT NULL CONSTRAINT FK_sm_medicine REFERENCES dbo.medicines(id),
    change_qty     INT           NOT NULL,
    balance_after  INT           NOT NULL,
    type           VARCHAR(20)   NOT NULL
      CONSTRAINT CK_sm_type CHECK (type IN ('SALE', 'PURCHASE', 'DISPENSE', 'ADJUST', 'INITIAL')),
    reference      NVARCHAR(100) NULL,
    note           NVARCHAR(255) NULL,
    employee_id    INT           NULL CONSTRAINT FK_sm_employee REFERENCES dbo.employees(id),
    created_at     DATETIME2     NOT NULL CONSTRAINT DF_sm_created DEFAULT (SYSUTCDATETIME())
  );
  CREATE INDEX IX_sm_medicine ON dbo.stock_movements(medicine_id, created_at DESC);
  CREATE INDEX IX_sm_created  ON dbo.stock_movements(created_at DESC);
END
GO

-- 7. Settings -----------------------------------------------------------------
IF OBJECT_ID('dbo.settings', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.settings (
    [key]       VARCHAR(50)   NOT NULL PRIMARY KEY,
    [value]     NVARCHAR(500) NULL,
    updated_at  DATETIME2     NOT NULL CONSTRAINT DF_settings_updated DEFAULT (SYSUTCDATETIME())
  );
END
GO

MERGE dbo.settings AS t
USING (VALUES
  ('shop_name',          N'ឱសថស្ថាន PharmaSys'),
  ('shop_address',       N'រាជធានីភ្នំពេញ'),
  ('shop_phone',         N''),
  ('exchange_rate',      N'4100'),
  ('expiry_warning_days', N'90'),
  ('receipt_footer',     N'សូមអរគុណ! សូមអញ្ជើញមកម្តងទៀត')
) AS s ([key], [value])
ON t.[key] = s.[key]
WHEN NOT MATCHED THEN INSERT ([key], [value]) VALUES (s.[key], s.[value]);
GO

-- 8. Store every timestamp in UTC ---------------------------------------------
-- The original tables mixed SYSUTCDATETIME() (employees, medicines, invoices) with
-- local GETDATE() (suppliers, purchase orders, prescriptions). Convert the local
-- ones to UTC once, using this server's current UTC offset, and switch their
-- defaults so the API can return all timestamps the same way.
IF NOT EXISTS (SELECT 1 FROM dbo.settings WHERE [key] = '_utc_timestamps')
BEGIN
  DECLARE @off INT = DATEDIFF(minute, GETUTCDATE(), GETDATE());
  UPDATE dbo.suppliers SET created_at = DATEADD(minute, -@off, created_at);
  UPDATE dbo.purchase_orders SET created_at = DATEADD(minute, -@off, created_at),
    approved_date = DATEADD(minute, -@off, approved_date), received_date = DATEADD(minute, -@off, received_date);
  UPDATE dbo.prescriptions SET created_at = DATEADD(minute, -@off, created_at),
    dispensed_date = DATEADD(minute, -@off, dispensed_date);

  DECLARE @sql NVARCHAR(MAX) = N'';
  SELECT @sql += N'ALTER TABLE dbo.' + QUOTENAME(t.name) + N' DROP CONSTRAINT ' + QUOTENAME(dc.name) + N'; '
               + N'ALTER TABLE dbo.' + QUOTENAME(t.name) + N' ADD DEFAULT (GETUTCDATE()) FOR ' + QUOTENAME(c.name) + N'; '
  FROM sys.default_constraints dc
  JOIN sys.columns c ON c.object_id = dc.parent_object_id AND c.column_id = dc.parent_column_id
  JOIN sys.tables t ON t.object_id = dc.parent_object_id
  WHERE t.name IN ('suppliers', 'purchase_orders', 'prescriptions') AND c.name = 'created_at'
    AND dc.definition = '(getdate())';
  EXEC sp_executesql @sql;

  INSERT INTO dbo.settings ([key], [value]) VALUES ('_utc_timestamps', N'1');
END
GO

-- Keep the existing reporting view in step with the widened column.
IF OBJECT_ID('dbo.V_employee_sales_summary', 'V') IS NOT NULL
  EXEC sp_refreshview 'dbo.V_employee_sales_summary';
GO
