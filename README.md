# PharmaSys: Pharmacy Management System

A web app for running a small pharmacy in Cambodia. The interface is in Khmer and uses the Kantumruy Pro font. Sales are priced in US dollars with a Khmer riel equivalent. Each staff role sees only its own screens, and the server enforces the same rules on every API call.

**Stack:** Node.js, Express 5, Microsoft SQL Server (`mssql`), JWT and bcrypt. The single-page front end uses plain JavaScript ES modules with Chart.js and Font Awesome, and has no build step.

---

## Features

### Point of sale (POS)
- Search by name or scan a barcode. A barcode scanner works like a keyboard: scan, then press Enter.
- A cart with stock limits. Each item shows a low-stock or out-of-stock hint.
- Discounts, either a fixed amount or a percentage.
- Payment by **Cash**, **KHQR** or **Card**. Cash can be paid in a mix of USD and KHR, and change is shown in both currencies. KHR amounts are rounded to 100៛.
- The **server** sets every price and total. It locks the stock rows while it checks them, refuses expired medicines, and refuses cash payments that are too low. Stock can never go below zero.
- A printable receipt with totals in USD and KHR, the shop name, address, phone and footer, and invoice numbers in the format `INV-YYYYMMDD-NNNNN`.
- Keyboard shortcut: F9 completes the sale.

> KHQR and Card only **record** which payment method was used. The app is not connected to a bank or the Bakong/KHQR API, so the cashier checks the payment in the banking app first.

### Sales history and invoices
- Filter by date range (with presets), invoice number or payment method. Export to CSV, which opens correctly in Excel with Khmer text.
- Open any invoice and reprint its receipt.
- Cashiers and pharmacists see only their own sales. Admins and managers see every sale.

### Inventory
- Medicines with category, barcode, unit, cost price, selling price, expiry date and a reorder level for each medicine.
- Manage categories, with six Khmer categories included.
- **Expiry and low-stock alerts.** One page lists medicines that are expired, about to expire (the number of days is a setting) or below their reorder level. A badge in the menu shows the count.
- **Stock adjustment** with a required reason, for damage, loss or a stock count.
- **Stock movement log.** Every change in stock (sale, purchase receipt, prescription, adjustment, initial stock) is recorded with the user, the time and the balance afterwards.
- A medicine that already has sales history is archived instead of deleted, so old invoices stay correct. Archived medicines can be restored.

### Purchasing
- Suppliers (CRUD).
- Purchase orders go from Pending to Approved to Received, or to Cancelled. **Receiving** an order adds the items to stock, updates the cost price, records the expiry date of the new batch and writes a stock movement for each line.

### Prescriptions
- Record a prescription with patient, doctor and items, then **dispense** it. Dispensing checks stock and expiry and deducts the stock. A prescription can also be cancelled.

### Reports and dashboard
- The dashboard shows sales for today and this month, the inventory value, expiry and low-stock counts, sales for the last 14 days and the top medicines. Each role sees its own version.
- The reports page shows revenue, profit (from cost price), number of invoices, average sale, a monthly trend, the split by payment method and sales by staff member. Each chart has a table view next to it, and the data can be exported to CSV.

### Staff and settings
- Staff accounts with the roles Admin, Manager, Pharmacist and Cashier, and the statuses Active and Suspended. An admin cannot demote or suspend their own account, the last active admin cannot be removed, and staff with sales history cannot be deleted.
- Every user can change their own password.
- Shop settings: name, address, phone, USD→KHR exchange rate, the expiry-warning window and the receipt footer, with a live receipt preview.

### UI
- Works on phone, tablet and desktop. On a phone, tables turn into stacked cards and the menu becomes a drawer.
- Each screen has a loading, empty and error state. Messages, confirmation dialogs and toasts are in Khmer.

---

## Roles and permissions

The server checks the role on every request. Hiding a menu item in the browser does not give access, because the API returns `403`.

| Area | Admin | Manager | Pharmacist | Cashier |
|---|:-:|:-:|:-:|:-:|
| Dashboard | ✔ | ✔ | ✔ (own sales) | ✔ (own sales) |
| POS / checkout | ✔ | | ✔ | ✔ |
| Sales history | all | all | own | own |
| Medicines: view | ✔ | ✔ | ✔ | ✔ (read-only, for POS) |
| Medicines: add / edit / archive | ✔ | ✔ | | |
| Stock adjustment | ✔ | ✔ | ✔ | |
| Alerts, stock log | ✔ | ✔ | ✔ | |
| Categories: edit | ✔ | ✔ | | |
| Suppliers, purchase orders | ✔ | ✔ | | |
| Prescriptions | ✔ | | ✔ | |
| Reports | ✔ | ✔ | | |
| Staff accounts, shop settings | ✔ | | | |

---

## Security

- All SQL queries are parameterized and no user input is joined into SQL text.
- Passwords are hashed with bcrypt. Accounts that still have an old plain-text password cannot log in until an admin resets the password.
- A JWT is required on every `/api` route except `/api/login` and `/api/health`. On each request the server also checks that the account is still Active and that its role has not changed, so suspending a user takes effect within seconds.
- Login is rate-limited: after 5 failed attempts from the same IP for the same username, that pair is locked for 15 minutes.
- Security headers are set. CORS is off unless `CORS_ORIGIN` is set, and request bodies are limited in size.
- Error responses never reveal SQL or stack traces.
- Secrets live only in `.env`, which git ignores. `.env.example` lists the keys with no values.

---

## Project layout

```
server.js                 entry point
src/
  app.js                  Express app, route mounting, static files
  config.js  db.js  http.js  validate.js  settings.js  stock.js
  middleware/auth.js      JWT auth, role checks, login rate limiter
  routes/                 auth, medicines, categories, sales, reports,
                          employees, suppliers, purchaseOrders,
                          prescriptions, stockMovements, settings
database/
  schema.sql              base tables (safe to run more than once)
  migrations/001_pharmasys_v2.sql
scripts/
  migrate.js              creates the DB if needed and runs schema + migrations
  create-admin.js         creates or resets an Admin account
public/                   the single-page front end (index.html, css/, js/, img/)
```

---

## Setup

### Requirements
- Node.js 18 or newer
- Microsoft SQL Server 2017 or newer (Express edition is fine) with SQL authentication turned on and TCP port 1433 open

### 1. Install
```bash
npm install
```

### 2. Configure `.env`
Copy `.env.example` to `.env` and fill in the values:

| Key | Required | Meaning |
|---|:-:|---|
| `PORT` | | HTTP port (default `5000`) |
| `JWT_SECRET` | ✔ | Long random string, at least 16 characters |
| `JWT_EXPIRES_IN` | | Token lifetime (default `8h`) |
| `DB_SERVER` | | SQL Server host (default `127.0.0.1`) |
| `DB_PORT` | | Default `1433` |
| `DB_NAME` | | Database name (default `pharmacy_db`) |
| `DB_USER` | | SQL login (default `sa`) |
| `DB_PASSWORD` | ✔ | SQL login password |
| `DB_ENCRYPT` | | `true` to encrypt the connection (default off) |
| `DB_TRUST_CERT` | | `false` to require a trusted certificate (default trusts it) |
| `DB_CONNECTION_TIMEOUT_MS`, `DB_REQUEST_TIMEOUT_MS`, `DB_POOL_MAX` | | Connection tuning |
| `CORS_ORIGIN` | | Comma-separated origins, only needed if the UI is hosted on a different origin |

### 3. Create or upgrade the database
```bash
npm run migrate
```
This creates the database if it does not exist, then runs `database/schema.sql` and every file in `database/migrations/`. The scripts can be run more than once safely. An existing PharmaSys v1 database is upgraded in place: Khmer text columns, categories, barcodes, payment details, stock movements, settings and UTC timestamps are added or converted. **Back up the database first.**

You can also run the `.sql` files yourself in SSMS, in this order: `schema.sql`, then the migrations.

### 4. Create the first admin
```bash
npm run create-admin -- <username> <password> "<full name>" [phone]
```

### 5. Run
```bash
npm start          # or: npm run dev  (restarts on file changes)
```
Open http://localhost:5000 and sign in.

---

## API overview

All endpoints are under `/api` and return JSON. Send the token as `Authorization: Bearer <token>`.

| Method and path | Purpose |
|---|---|
| `POST /login` · `GET /me` · `POST /me/password` | Authentication |
| `GET /health` | Health check for the app and database |
| `GET/POST /medicines`, `GET/PUT/DELETE /medicines/:id` | Medicines (`?archived=1` lists archived ones) |
| `GET /medicines/alerts` · `GET /medicines/barcode/:code` | Alerts, barcode lookup |
| `POST /medicines/:id/adjust` · `POST /medicines/:id/restore` | Stock adjustment, restore |
| `GET/POST/PUT/DELETE /categories` | Categories |
| `POST /checkout` | Create a sale (prices calculated on the server) |
| `GET /sales` · `GET /sales/:id` · `GET /sales/invoice/:no` | Sales and invoices |
| `GET /dashboard` · `GET /reports/summary` · `GET /reports/monthly` | Dashboard and reports |
| `GET /stock-movements` | Stock movement log |
| `/suppliers`, `/purchase-orders` (+ `/:id/approve`, `/:id/cancel`, `/:id/receive`) | Purchasing |
| `/prescriptions` (+ `/:id/dispense`, `/:id/cancel`) | Prescriptions |
| `/employees` | Staff accounts (Admin) |
| `GET/PUT /settings` | Shop settings (PUT is Admin only) |
