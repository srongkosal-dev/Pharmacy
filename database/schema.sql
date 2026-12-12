/*
  PharmaSys – base schema (SQL Server 2017+)
  -------------------------------------------------------------
  Creates the original PharmaSys tables when they do not exist yet.
  Safe to run on an existing database: every CREATE is guarded.
  After this file, run the scripts in database/migrations in order
  (or simply: npm run migrate).
*/

IF OBJECT_ID('dbo.employees', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.employees (
    id          INT IDENTITY(1,1) PRIMARY KEY,
    name        VARCHAR(255)  NOT NULL,
    username    VARCHAR(100)  NOT NULL UNIQUE,
    password    NVARCHAR(255) NOT NULL,
    role        VARCHAR(20)   NOT NULL,
    phone       VARCHAR(50)   NOT NULL UNIQUE,
    status      VARCHAR(20)   NOT NULL DEFAULT ('Active') CHECK (status IN ('Active', 'Suspended')),
    created_at  DATETIME2     NULL DEFAULT (SYSUTCDATETIME()),
    CONSTRAINT CK_employees_role CHECK (role IN ('Admin', 'Manager', 'Pharmacist', 'Cashier'))
  );
END
GO

IF OBJECT_ID('dbo.medicines', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.medicines (
    id           INT IDENTITY(1,1) PRIMARY KEY,
    name         VARCHAR(255)  NOT NULL,
    price        DECIMAL(10,2) NOT NULL CHECK (price >= 0),
    qty          INT           NOT NULL DEFAULT (0) CHECK (qty >= 0),
    expiry_date  DATE          NOT NULL,
    created_at   DATETIME2     NULL DEFAULT (SYSUTCDATETIME())
  );
END
GO

IF OBJECT_ID('dbo.invoices', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.invoices (
    id            INT IDENTITY(1,1) PRIMARY KEY,
    invoice_no    VARCHAR(50)   NOT NULL UNIQUE,
    employee_id   INT           NOT NULL,
    sale_date     DATE          NOT NULL,
    total_amount  DECIMAL(10,2) NOT NULL CHECK (total_amount >= 0),
    created_at    DATETIME2     NULL DEFAULT (SYSUTCDATETIME()),
    CONSTRAINT FK_invoices_employee FOREIGN KEY (employee_id) REFERENCES dbo.employees(id)
  );
END
GO

IF OBJECT_ID('dbo.invoice_details', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.invoice_details (
    id             INT IDENTITY(1,1) PRIMARY KEY,
    invoice_id     INT           NOT NULL,
    medicine_id    INT           NOT NULL,
    medicine_name  VARCHAR(255)  NOT NULL,
    price          DECIMAL(10,2) NOT NULL CHECK (price >= 0),
    qty            INT           NOT NULL CHECK (qty > 0),
    subtotal       DECIMAL(10,2) NOT NULL CHECK (subtotal >= 0),
    CONSTRAINT FK_details_invoice  FOREIGN KEY (invoice_id)  REFERENCES dbo.invoices(id) ON DELETE CASCADE,
    CONSTRAINT FK_details_medicine FOREIGN KEY (medicine_id) REFERENCES dbo.medicines(id)
  );
END
GO

IF OBJECT_ID('dbo.suppliers', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.suppliers (
    id          INT IDENTITY(1,1) PRIMARY KEY,
    name        NVARCHAR(100) NOT NULL,
    contact     NVARCHAR(100) NULL,
    phone       NVARCHAR(20)  NULL,
    email       NVARCHAR(100) NULL,
    address     NVARCHAR(255) NULL,
    created_at  DATETIME      NULL DEFAULT (GETDATE())
  );
END
GO

IF OBJECT_ID('dbo.purchase_orders', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.purchase_orders (
    id             INT IDENTITY(1,1) PRIMARY KEY,
    supplier_id    INT            NOT NULL,
    order_date     DATE           NULL DEFAULT (CONVERT(DATE, GETDATE())),
    status         NVARCHAR(20)   NULL DEFAULT ('Pending'),
    total_amount   DECIMAL(10,2)  NULL,
    notes          NVARCHAR(500)  NULL,
    approved_by    INT            NULL,
    approved_date  DATETIME       NULL,
    created_by     INT            NOT NULL,
    created_at     DATETIME       NULL DEFAULT (GETDATE()),
    CONSTRAINT FK_po_supplier    FOREIGN KEY (supplier_id) REFERENCES dbo.suppliers(id),
    CONSTRAINT FK_po_created_by  FOREIGN KEY (created_by)  REFERENCES dbo.employees(id),
    CONSTRAINT FK_po_approved_by FOREIGN KEY (approved_by) REFERENCES dbo.employees(id)
  );
END
GO

IF OBJECT_ID('dbo.purchase_order_items', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.purchase_order_items (
    id                 INT IDENTITY(1,1) PRIMARY KEY,
    purchase_order_id  INT           NOT NULL,
    medicine_id        INT           NOT NULL,
    qty                INT           NOT NULL,
    unit_price         DECIMAL(10,2) NOT NULL,
    total_line         AS (qty * unit_price),
    CONSTRAINT FK_poi_order    FOREIGN KEY (purchase_order_id) REFERENCES dbo.purchase_orders(id) ON DELETE CASCADE,
    CONSTRAINT FK_poi_medicine FOREIGN KEY (medicine_id)       REFERENCES dbo.medicines(id)
  );
END
GO

IF OBJECT_ID('dbo.prescriptions', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.prescriptions (
    id                 INT IDENTITY(1,1) PRIMARY KEY,
    patient_name       NVARCHAR(100) NOT NULL,
    doctor_name        NVARCHAR(100) NOT NULL,
    prescription_date  DATE          NOT NULL,
    status             NVARCHAR(20)  NULL DEFAULT ('Pending'),
    notes              NVARCHAR(500) NULL,
    dispensed_by       INT           NULL,
    dispensed_date     DATETIME      NULL,
    created_at         DATETIME      NULL DEFAULT (GETDATE()),
    CONSTRAINT FK_pres_dispensed_by FOREIGN KEY (dispensed_by) REFERENCES dbo.employees(id)
  );
END
GO

IF OBJECT_ID('dbo.prescription_items', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.prescription_items (
    id               INT IDENTITY(1,1) PRIMARY KEY,
    prescription_id  INT          NOT NULL,
    medicine_id      INT          NOT NULL,
    qty              INT          NOT NULL,
    dosage           NVARCHAR(50) NULL,
    CONSTRAINT FK_pi_prescription FOREIGN KEY (prescription_id) REFERENCES dbo.prescriptions(id) ON DELETE CASCADE,
    CONSTRAINT FK_pi_medicine     FOREIGN KEY (medicine_id)     REFERENCES dbo.medicines(id)
  );
END
GO
