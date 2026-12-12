// Sales history & invoice lookup (cashiers/pharmacists see their own sales only).
import { api } from "../api.js";
import { esc, usd, khr, int, fmtDateTime, table, errorState, loadingRows, toast, today, debounce, downloadCsv, badge, PAY_LABEL } from "../ui.js";
import { rangeHtml, bindRange } from "../range.js";
import { showReceipt } from "../receipt.js";

export default async function sales(el, ctx) {
  const own = !ctx.can("Admin", "Manager");
  const f = { from: today(-6), to: today(), q: "", payment_method: "" };
  let rows = [];

  el.innerHTML = `
    <div class="toolbar" id="filters"></div>
    <div class="stats" id="summary" style="margin-bottom:16px"></div>
    <div class="card" id="list">${loadingRows(8)}</div>`;

  function renderFilters() {
    el.querySelector("#filters").innerHTML = `
      <div class="search grow"><i class="fas fa-magnifying-glass"></i><input class="input" id="q" placeholder="លេខវិក្កយបត្រ ឧ. INV-20261212-01083" value="${esc(f.q)}" /></div>
      ${rangeHtml(f.from, f.to)}
      <select class="select sm" id="pm" style="width:auto" aria-label="វិធីបង់ប្រាក់">
        <option value="">គ្រប់វិធីបង់ប្រាក់</option>${Object.entries(PAY_LABEL).map(([k, v]) => `<option value="${k}" ${f.payment_method === k ? "selected" : ""}>${v}</option>`).join("")}
      </select>
      <div class="right"><button class="btn secondary" data-act="csv"><i class="fas fa-file-csv"></i> នាំចេញ CSV</button></div>`;
  }

  async function load() {
    el.querySelector("#list").innerHTML = loadingRows(8);
    try {
      const res = await api("/sales", { query: f });
      rows = res.rows;
      render();
    } catch (err) {
      el.querySelector("#list").innerHTML = errorState(err.message);
    }
  }

  function render() {
    const rate = ctx.settings.exchange_rate;
    const total = rows.reduce((s, r) => s + r.total_amount, 0);
    const items = rows.reduce((s, r) => s + r.item_count, 0);
    el.querySelector("#summary").innerHTML = `
      <div class="stat"><div class="ico"><i class="fas fa-sack-dollar"></i></div><div><div class="label">${own ? "ការលក់របស់ខ្ញុំ" : "ចំណូលសរុប"}</div><div class="value">${usd(total)}</div><div class="hint">${khr(total, rate)}</div></div></div>
      <div class="stat"><div class="ico info"><i class="fas fa-receipt"></i></div><div><div class="label">វិក្កយបត្រ</div><div class="value">${int(rows.length)}</div><div class="hint">មធ្យម ${usd(rows.length ? total / rows.length : 0)}</div></div></div>
      <div class="stat"><div class="ico"><i class="fas fa-pills"></i></div><div><div class="label">ចំនួនទំនិញលក់</div><div class="value">${int(items)}</div></div></div>`;
    el.querySelector("#list").innerHTML = table(
      [
        { label: "វិក្កយបត្រ", title: true, render: (r) => `<b class="num">${esc(r.invoice_no)}</b><span class="sub">${fmtDateTime(r.created_at || r.sale_date)}</span>` },
        ...(own ? [] : [{ label: "អ្នកលក់", render: (r) => esc(r.cashier_name || "–") }]),
        { label: "មុខទំនិញ", render: (r) => `<span title="${esc(r.items_summary || "")}">${esc(truncate(r.items_summary || "–", 60))}</span>` },
        { label: "បង់តាម", render: (r) => badge(PAY_LABEL[r.payment_method] || r.payment_method, r.payment_method === "Cash" ? "" : "info") },
        { label: "បញ្ចុះ", cls: "right num", render: (r) => (r.discount > 0 ? usd(r.discount) : "–") },
        { label: "សរុប", cls: "right num", render: (r) => `<b>${usd(r.total_amount)}</b>` },
        { label: "", cls: "actions", render: (r) => `<button class="btn secondary sm" data-view="${esc(r.invoice_no)}"><i class="fas fa-receipt"></i> បង្កាន់ដៃ</button>` },
      ],
      rows,
      {
        empty: f.q ? "រកមិនឃើញវិក្កយបត្រក្នុងចន្លោះថ្ងៃនេះ — ចុច Enter ដើម្បីរកតាមលេខពេញ" : "គ្មានការលក់ក្នុងចន្លោះថ្ងៃនេះ",
        emptyIcon: "fa-receipt",
        footer: rows.length >= 1000 ? "បង្ហាញ 1000 វិក្កយបត្រចុងក្រោយ — សូមបង្រួមចន្លោះថ្ងៃ" : `${int(rows.length)} វិក្កយបត្រ · ${f.from} ដល់ ${f.to}`,
      },
    );
  }

  const truncate = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

  async function view(no) {
    try {
      const data = await api(`/sales/invoice/${encodeURIComponent(no)}`);
      showReceipt(data, ctx.settings, { title: `បង្កាន់ដៃ ${no}` });
    } catch (err) {
      toast(err.message, "err");
    }
  }

  renderFilters();
  bindRange(el.querySelector("#filters"), (from, to) => {
    Object.assign(f, { from, to });
    renderFilters();
    load();
  });
  const reload = debounce(load, 350);
  el.addEventListener("input", (e) => {
    if (e.target.id === "q") {
      f.q = e.target.value.trim();
      reload();
    }
  });
  el.addEventListener("change", (e) => {
    if (e.target.id === "pm") {
      f.payment_method = e.target.value;
      load();
    }
  });
  el.addEventListener("keydown", (e) => {
    // Exact invoice number lookup works across any date (e.g. a customer brings back a receipt)
    if (e.target.id === "q" && e.key === "Enter" && /^INV-[\w-]+$/i.test(e.target.value.trim())) view(e.target.value.trim().toUpperCase());
  });
  el.addEventListener("click", (e) => {
    const v = e.target.closest("[data-view]");
    if (v) view(v.dataset.view);
    if (e.target.closest('[data-act="csv"]')) {
      if (!rows.length) return toast("គ្មានទិន្នន័យសម្រាប់នាំចេញ", "warn");
      downloadCsv(
        `sales_${f.from}_${f.to}.csv`,
        ["Invoice", "Date", "Cashier", "Items", "Payment", "Subtotal", "Discount", "Total (USD)", "Total (KHR)"],
        rows.map((r) => [
          r.invoice_no,
          fmtDateTime(r.created_at || r.sale_date),
          r.cashier_name,
          r.items_summary,
          r.payment_method,
          (r.subtotal ?? r.total_amount).toFixed(2),
          r.discount.toFixed(2),
          r.total_amount.toFixed(2),
          Math.round((r.total_amount * (r.exchange_rate || ctx.settings.exchange_rate)) / 100) * 100,
        ]),
      );
    }
  });
  await load();
}
