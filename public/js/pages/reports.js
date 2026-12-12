// Sales report for a date range: KPIs, daily chart, top medicines, payment methods, staff, categories.
import { api } from "../api.js";
import { esc, usd, khr, int, fmtDate, shortDay, table, errorState, loadingRows, today, downloadCsv, PAY_LABEL, ROLE_LABEL } from "../ui.js";
import { rangeHtml, bindRange } from "../range.js";
import { barChart } from "../charts.js";

const KM_MONTH_SHORT = ["មករា", "កុម្ភៈ", "មីនា", "មេសា", "ឧសភា", "មិថុនា", "កក្កដា", "សីហា", "កញ្ញា", "តុលា", "វិច្ឆិកា", "ធ្នូ"];

export default async function reports(el, ctx) {
  const f = { from: today(-29), to: today() };
  const charts = [];
  let data;
  el.innerHTML = `<div class="toolbar" id="filters"></div><div id="body">${loadingRows(10)}</div>`;

  const kill = () => charts.splice(0).forEach((c) => c?.destroy());

  function renderFilters() {
    el.querySelector("#filters").innerHTML = `${rangeHtml(f.from, f.to)}
      <div class="right"><button class="btn secondary" data-act="csv"><i class="fas fa-file-csv"></i> CSV</button>
      <button class="btn secondary" data-act="print"><i class="fas fa-print"></i> បោះពុម្ព</button></div>`;
  }

  async function load() {
    kill();
    el.querySelector("#body").innerHTML = loadingRows(10);
    try {
      const [d, monthly] = await Promise.all([api("/reports/summary", { query: f }), api("/reports/monthly")]);
      data = d;
      render(d, monthly);
    } catch (err) {
      el.querySelector("#body").innerHTML = `<div class="card">${errorState(err.message)}</div>`;
    }
  }

  function render(d, monthly) {
    const rate = ctx.settings.exchange_rate;
    const t = d.totals;
    const coverage = Math.round(t.profit_coverage * 100);
    const tile = (icon, tone, label, value, hint = "") =>
      `<div class="stat"><div class="ico ${tone}"><i class="fas ${icon}"></i></div><div><div class="label">${label}</div><div class="value">${value}</div>${hint ? `<div class="hint">${hint}</div>` : ""}</div></div>`;
    const maxTop = Math.max(1, ...d.top_medicines.map((m) => m.revenue));
    el.querySelector("#body").innerHTML = `
      <p class="muted small mb-16">របាយការណ៍ពី <b>${fmtDate(d.from)}</b> ដល់ <b>${fmtDate(d.to)}</b> · បង្កើតដោយ ${esc(ctx.user.name || ctx.user.username)}</p>
      <div class="stats">
        ${tile("fa-sack-dollar", "", "ចំណូលសរុប", usd(t.revenue), khr(t.revenue, rate))}
        ${tile("fa-receipt", "info", "វិក្កយបត្រ", int(t.invoices), `មធ្យម ${usd(t.average)} / វិក្កយបត្រ`)}
        ${tile("fa-pills", "", "ចំនួនទំនិញលក់", int(t.items_sold))}
        ${tile("fa-tags", "warn", "បញ្ចុះតម្លៃសរុប", usd(t.discount))}
        ${tile("fa-chart-line", "", "ប្រាក់ចំណេញដុល (ប៉ាន់ស្មាន)", coverage ? usd(t.gross_profit_known) : "–", coverage ? `គិតលើ ${coverage}% នៃការលក់ដែលមានតម្លៃដើម` : "បញ្ចូលតម្លៃដើមរបស់ថ្នាំ ដើម្បីគណនា")}
      </div>
      <section class="card" style="margin-top:18px">
        <div class="card-head"><div><h3>ចំណូលប្រចាំថ្ងៃ</h3><div class="chart-caption">USD ក្នុងមួយថ្ងៃ · ដាក់ម៉ៅស៍លើរបារដើម្បីមើលចំនួនវិក្កយបត្រ</div></div></div>
        <div class="card-body"><div class="chart-box" id="dailyChart" data-label="ចំណូលប្រចាំថ្ងៃ"></div></div>
      </section>
      <div class="grid grid-2" style="margin-top:18px">
        <section class="card"><div class="card-head"><h3>ថ្នាំលក់ដាច់ជាងគេ</h3></div>
          <div class="card-body" style="padding:8px 0 0">${table(
            [
              { label: "#", cls: "center", render: (m) => `<span class="rank">${d.top_medicines.indexOf(m) + 1}</span>` },
              { label: "ថ្នាំ", title: true, render: (m) => `<b>${esc(m.name)}</b><div class="meter"><span style="width:${(m.revenue / maxTop) * 100}%"></span></div>` },
              { label: "ចំនួន", cls: "right num", render: (m) => int(m.qty) },
              { label: "ចំណូល", cls: "right num", render: (m) => `<b>${usd(m.revenue)}</b>` },
            ],
            d.top_medicines,
            { empty: "គ្មានការលក់", emptyIcon: "fa-chart-simple" },
          )}</div></section>
        <section class="card"><div class="card-head"><div><h3>ចំណូល 12 ខែចុងក្រោយ</h3><div class="chart-caption">USD ក្នុងមួយខែ</div></div></div>
          <div class="card-body"><div class="chart-box sm" id="monthlyChart" data-label="ចំណូលប្រចាំខែ"></div></div></section>
      </div>
      <div class="grid grid-3" style="margin-top:18px">
        <section class="card"><div class="card-head"><h3>តាមវិធីបង់ប្រាក់</h3></div><div class="card-body" style="padding:8px 0 0">${table(
          [
            { label: "វិធី", title: true, render: (p) => `<b>${esc(PAY_LABEL[p.payment_method] || p.payment_method)}</b>` },
            { label: "វិក្កយបត្រ", cls: "right num", render: (p) => int(p.invoices) },
            { label: "ចំណូល", cls: "right num", render: (p) => `${usd(p.revenue)}<span class="sub">${t.revenue ? Math.round((p.revenue / t.revenue) * 100) : 0}%</span>` },
          ],
          d.payments,
          { empty: "គ្មានទិន្នន័យ" },
        )}</div></section>
        <section class="card"><div class="card-head"><h3>តាមបុគ្គលិក</h3></div><div class="card-body" style="padding:8px 0 0">${table(
          [
            { label: "បុគ្គលិក", title: true, render: (s) => `<b>${esc(s.name)}</b><span class="sub">${esc(ROLE_LABEL[s.role] || s.role)}</span>` },
            { label: "វិក្កយបត្រ", cls: "right num", render: (s) => int(s.invoices) },
            { label: "ចំណូល", cls: "right num", render: (s) => usd(s.revenue) },
          ],
          d.staff,
          { empty: "គ្មានទិន្នន័យ" },
        )}</div></section>
        <section class="card"><div class="card-head"><h3>តាមប្រភេទថ្នាំ</h3></div><div class="card-body" style="padding:8px 0 0">${table(
          [
            { label: "ប្រភេទ", title: true, render: (c) => `<b>${esc(c.name)}</b>` },
            { label: "ចំនួន", cls: "right num", render: (c) => int(c.qty) },
            { label: "ចំណូល", cls: "right num", render: (c) => usd(c.revenue) },
          ],
          d.categories,
          { empty: "គ្មានទិន្នន័យ" },
        )}</div></section>
      </div>`;

    const money = (v) => usd(v).replace(".00", "");
    charts.push(
      barChart(el.querySelector("#dailyChart"), {
        labels: d.series.map((x) => shortDay(x.day)),
        values: d.series.map((x) => Math.round(x.revenue * 100) / 100),
        format: money,
        tooltipTitle: (i) => `${fmtDate(d.series[i].day)} · ${int(d.series[i].invoices)} វិក្កយបត្រ`,
      }),
      barChart(el.querySelector("#monthlyChart"), {
        labels: monthly.map((m) => `${KM_MONTH_SHORT[m.month - 1]} ${String(m.year).slice(2)}`),
        values: monthly.map((m) => Math.round(m.revenue * 100) / 100),
        format: money,
        tooltipTitle: (i) => `${KM_MONTH_SHORT[monthly[i].month - 1]} ${monthly[i].year} · ${int(monthly[i].invoices)} វិក្កយបត្រ`,
      }),
    );
  }

  renderFilters();
  bindRange(el.querySelector("#filters"), (from, to) => {
    Object.assign(f, { from, to });
    renderFilters();
    load();
  });
  el.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]");
    if (!b || !data) return;
    if (b.dataset.act === "print") window.print();
    if (b.dataset.act === "csv") {
      downloadCsv(
        `sales_report_${f.from}_${f.to}.csv`,
        ["Date", "Invoices", "Revenue (USD)"],
        [...data.series.map((x) => [x.day, x.invoices, x.revenue.toFixed(2)]), ["TOTAL", data.totals.invoices, data.totals.revenue.toFixed(2)]],
      );
    }
  });
  await load();
  return kill;
}
