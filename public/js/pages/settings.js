// Shop settings (Admin): receipt header/footer, USD→KHR exchange rate, expiry warning days.
import { api } from "../api.js";
import { esc, toast, formValues, withBusy, khr, usd } from "../ui.js";
import { receiptHtml } from "../receipt.js";

export default async function settings(el, ctx) {
  let s;
  try {
    s = await ctx.loadSettings();
  } catch (err) {
    el.innerHTML = `<div class="alert danger"><i class="fas fa-circle-xmark"></i>${esc(err.message)}</div>`;
    return;
  }
  const sample = (v) => ({
    invoice: { invoice_no: "INV-20261212-00001", created_at: new Date().toISOString(), cashier_name: ctx.user.name, payment_method: "Cash", subtotal: 4.5, discount: 0.5, total_amount: 4, paid_amount: 5, exchange_rate: Number(v.exchange_rate) || 4100 },
    details: [
      { medicine_name: "Paracetamol 500mg", qty: 2, price: 1.25, subtotal: 2.5 },
      { medicine_name: "Vitamin C 1000mg", qty: 1, price: 2, subtotal: 2 },
    ],
  });

  el.innerHTML = `<div class="grid grid-main-side">
    <form class="card" id="setForm">
      <div class="card-head"><h3><i class="fas fa-store" style="color:var(--brand-600)"></i> ព័ត៌មានហាង</h3></div>
      <div class="card-body form-grid">
        <div class="field span-2"><label>ឈ្មោះហាង <span class="req">*</span></label><input class="input" name="shop_name" required maxlength="100" value="${esc(s.shop_name)}" /></div>
        <div class="field span-2"><label>អាសយដ្ឋាន</label><input class="input" name="shop_address" maxlength="255" value="${esc(s.shop_address)}" /></div>
        <div class="field"><label>លេខទូរស័ព្ទ</label><input class="input" name="shop_phone" maxlength="50" value="${esc(s.shop_phone)}" /></div>
        <div class="field"><label>អត្រាប្តូរប្រាក់ (1 USD = ? រៀល) <span class="req">*</span></label><input class="input num" name="exchange_rate" type="number" min="1000" max="10000" step="1" required value="${s.exchange_rate}" />
          <span class="help" id="rateHelp"></span></div>
        <div class="field"><label>ព្រមានថ្នាំជិតផុតកំណត់មុន (ថ្ងៃ) <span class="req">*</span></label><input class="input num" name="expiry_warning_days" type="number" min="1" max="365" required value="${s.expiry_warning_days}" /></div>
        <div class="field span-2"><label>សារនៅចុងបង្កាន់ដៃ</label><input class="input" name="receipt_footer" maxlength="200" value="${esc(s.receipt_footer)}" /></div>
        <div class="span-2"><button class="btn" type="submit"><i class="fas fa-floppy-disk"></i> រក្សាទុក</button></div>
      </div>
    </form>
    <section class="card"><div class="card-head"><h3>មើលបង្កាន់ដៃជាមុន</h3></div><div class="card-body" id="preview" style="background:#f8fafc;border-radius:0 0 14px 14px"></div></section>
  </div>`;

  const form = el.querySelector("#setForm");
  const preview = () => {
    const v = formValues(form);
    el.querySelector("#preview").innerHTML = `<div style="background:#fff;padding:14px;border:1px solid var(--line);border-radius:10px">${receiptHtml(sample(v), { ...s, ...v })}</div>`;
    el.querySelector("#rateHelp").textContent = `ឧ. ${usd(10)} = ${khr(10, Number(v.exchange_rate) || 0)}`;
  };
  form.addEventListener("input", preview);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!form.reportValidity()) return;
    withBusy(form.querySelector("[type=submit]"), async () => {
      const r = await api("/settings", { method: "PUT", body: formValues(form) });
      ctx.settings = r.settings;
      toast(r.message);
    });
  });
  preview();
}
