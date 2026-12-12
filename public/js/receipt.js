// Receipt rendering (USD + KHR) and printing.
import { esc, usd, khr, int, fmtDateTime, PAY_LABEL, openModal } from "./ui.js";

export function receiptHtml({ invoice, details }, settings) {
  const rate = invoice.exchange_rate || settings.exchange_rate;
  const subtotal = invoice.subtotal ?? details.reduce((s, d) => s + d.subtotal, 0);
  const paid = invoice.paid_amount;
  const change = paid != null ? Math.max(0, paid - invoice.total_amount) : 0;
  const rows = details
    .map(
      (d) => `<tr><td>${esc(d.medicine_name)}<br /><span style="color:#475569">${int(d.qty)} × ${usd(d.price)}</span></td>
        <td class="r-num">${usd(d.subtotal)}</td></tr>`,
    )
    .join("");
  return `<div class="receipt">
    <div class="r-head"><b>${esc(settings.shop_name)}</b>
      ${settings.shop_address ? `<div>${esc(settings.shop_address)}</div>` : ""}
      ${settings.shop_phone ? `<div>ទូរស័ព្ទ៖ ${esc(settings.shop_phone)}</div>` : ""}
      <div style="margin-top:4px;font-weight:600">វិក្កយបត្រ / RECEIPT</div></div>
    <div class="r-meta">
      <span>លេខ</span><span><b>${esc(invoice.invoice_no)}</b></span>
      <span>កាលបរិច្ឆេទ</span><span>${fmtDateTime(invoice.created_at || invoice.sale_date)}</span>
      <span>អ្នកលក់</span><span>${esc(invoice.cashier_name || "–")}</span>
      <span>បង់តាម</span><span>${esc(PAY_LABEL[invoice.payment_method] || invoice.payment_method || "សាច់ប្រាក់")}</span>
    </div>
    <table><thead><tr><th>មុខទំនិញ</th><th class="r-num">ទឹកប្រាក់</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="r-totals">
      <div><span>សរុបរង</span><span class="r-num">${usd(subtotal)}</span></div>
      ${invoice.discount > 0 ? `<div><span>បញ្ចុះតម្លៃ</span><span class="r-num">-${usd(invoice.discount)}</span></div>` : ""}
      <div class="r-grand"><span>សរុប (USD)</span><span class="r-num">${usd(invoice.total_amount)}</span></div>
      <div class="r-grand"><span>សរុប (KHR)</span><span class="r-num">${khr(invoice.total_amount, rate)}</span></div>
      ${
        paid != null && invoice.payment_method === "Cash"
          ? `<div><span>ប្រាក់ទទួល</span><span class="r-num">${usd(paid)}</span></div>
             <div><span>ប្រាក់អាប់</span><span class="r-num">${usd(change)} · ${khr(change, rate)}</span></div>`
          : ""
      }
      <div style="color:#475569;font-size:11.5px;margin-top:4px">អត្រាប្តូរប្រាក់ 1$ = ${int(rate)}៛</div>
    </div>
    <div class="r-foot">${esc(settings.receipt_footer || "សូមអរគុណ!")}</div>
  </div>`;
}

/** Prints only the given HTML (the rest of the page is hidden while printing). */
export function printHtml(html) {
  const rootEl = document.getElementById("print-root");
  rootEl.innerHTML = html;
  document.body.classList.add("printing");
  const done = () => {
    document.body.classList.remove("printing");
    rootEl.innerHTML = "";
    window.removeEventListener("afterprint", done);
  };
  window.addEventListener("afterprint", done);
  window.print();
  setTimeout(done, 1500); // some browsers do not fire afterprint
}

export function showReceipt(data, settings, { title = "បង្កាន់ដៃ", autoPrint = false } = {}) {
  const html = receiptHtml(data, settings);
  const m = openModal({
    title,
    icon: "fa-receipt",
    size: "sm",
    body: `<div style="padding:8px 0">${html}</div>`,
    foot: `<button class="btn secondary" data-close>បិទ</button><button class="btn" data-print><i class="fas fa-print"></i> បោះពុម្ព</button>`,
  });
  m.el.querySelector("[data-print]").addEventListener("click", () => printHtml(html));
  if (autoPrint) printHtml(html);
  return m;
}
