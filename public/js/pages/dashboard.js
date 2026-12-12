import { api } from "../api.js";
import { esc, usd, int, khr, shortDay, fmtDate, daysText, errorState, emptyState, loadingRows } from "../ui.js";
import { barChart } from "../charts.js";

const stat = ({ icon, tone = "", label, value, hint = "", href }) => {
  const tag = href ? "a" : "div";
  return `<${tag} class="stat" ${href ? `href="${href}"` : ""}><div class="ico ${tone}"><i class="fas ${icon}"></i></div>
    <div><div class="label">${esc(label)}</div><div class="value">${value}</div>${hint ? `<div class="hint">${hint}</div>` : ""}</div></${tag}>`;
};

export default async function dashboard(el, ctx) {
  const role = ctx.user.role;
  el.innerHTML = `<div class="stats">${Array.from({ length: 4 }, () => `<div class="stat"><div class="skeleton" style="height:56px;width:100%"></div></div>`).join("")}</div>
    <div class="card" style="margin-top:18px">${loadingRows(6)}</div>`;

  let d;
  try {
    d = await api("/dashboard");
  } catch (err) {
    el.innerHTML = `<div class="card">${errorState(err.message)}</div>`;
    return;
  }
  ctx.refreshAlerts();
  const rate = ctx.settings.exchange_rate;
  const t = d.totals;
  const s = d.stock;
  const own = d.scope === "own";
  const delta = t.yesterday_revenue > 0 ? ((t.today_revenue - t.yesterday_revenue) / t.yesterday_revenue) * 100 : null;
  const canStock = ["Admin", "Manager", "Pharmacist"].includes(role);

  const cards = [
    stat({
      icon: "fa-sack-dollar",
      label: own ? "ការលក់របស់ខ្ញុំថ្ងៃនេះ" : "ចំណូលថ្ងៃនេះ",
      value: usd(t.today_revenue),
      hint: `${khr(t.today_revenue, rate)} · ${int(t.today_invoices)} វិក្កយបត្រ${delta !== null ? ` · ${delta >= 0 ? "▲" : "▼"} ${Math.abs(delta).toFixed(0)}% ធៀបម្សិលមិញ` : ""}`,
    }),
    stat({ icon: "fa-calendar", tone: "info", label: own ? "ការលក់របស់ខ្ញុំខែនេះ" : "ចំណូលខែនេះ", value: usd(t.month_revenue), hint: `${int(t.month_invoices)} វិក្កយបត្រ` }),
  ];
  if (role === "Admin" || role === "Manager") {
    cards.push(stat({ icon: "fa-warehouse", label: "តម្លៃស្តុក (តម្លៃលក់)", value: usd(s.retail_value), hint: `${int(s.medicines)} មុខថ្នាំសកម្ម` }));
    cards.push(stat({ icon: "fa-truck-ramp-box", tone: "warn", label: "ការបញ្ជាទិញមិនទាន់បញ្ចប់", value: int(d.open_purchase_orders), hint: "រង់ចាំអនុម័ត ឬទទួល", href: "#/purchases" }));
  }
  if (role === "Pharmacist") {
    cards.push(stat({ icon: "fa-prescription", tone: "warn", label: "វេជ្ជបញ្ជារង់ចាំ", value: int(d.pending_prescriptions), href: "#/prescriptions" }));
  }
  if (role === "Cashier") {
    cards.push(stat({ icon: "fa-capsules", label: "មុខថ្នាំអាចលក់", value: int(s.medicines - s.expired), hint: `${int(s.out_of_stock)} អស់ស្តុក` }));
  }
  cards.push(
    stat({
      icon: "fa-calendar-xmark",
      tone: "danger",
      label: "ផុតកំណត់ / ជិតផុត",
      value: `${int(s.expired)} / ${int(s.expiring)}`,
      hint: `ជិតផុតក្នុង ${d.warning_days} ថ្ងៃ`,
      href: canStock ? "#/alerts" : undefined,
    }),
    stat({ icon: "fa-box-open", tone: "warn", label: "ស្តុកទាប", value: int(s.low_stock), hint: `${int(s.out_of_stock)} មុខអស់ស្តុក`, href: canStock ? "#/alerts?tab=low" : undefined }),
  );

  const maxTop = Math.max(1, ...d.top_medicines.map((m) => m.qty));
  const quick =
    role === "Cashier" || role === "Pharmacist"
      ? `<div class="alert info" style="margin-bottom:18px"><i class="fas fa-cash-register"></i><span>ត្រៀមលក់ហើយ? <a href="#/pos">បើកទំព័រលក់ (POS)</a>${role === "Pharmacist" ? ` ឬ <a href="#/prescriptions">មើលវេជ្ជបញ្ជា</a>` : ""}</span></div>`
      : "";
  const expiredWarn =
    s.expired > 0 && canStock
      ? `<div class="alert danger" style="margin-bottom:18px"><i class="fas fa-triangle-exclamation"></i><span>មានថ្នាំ <b>${int(s.expired)}</b> មុខផុតកំណត់ហើយ — ប្រព័ន្ធមិនអនុញ្ញាតឱ្យលក់ទេ។ <a href="#/alerts">ពិនិត្យឥឡូវ</a></span></div>`
      : "";

  el.innerHTML = `
    ${quick}${expiredWarn}
    <div class="stats">${cards.join("")}</div>
    <div class="grid grid-main-side" style="margin-top:18px">
      <section class="card">
        <div class="card-head"><div><h3>${own ? "ការលក់របស់ខ្ញុំ" : "ចំណូល"} 14 ថ្ងៃចុងក្រោយ</h3><div class="chart-caption">គិតជាដុល្លារ (USD) ក្នុងមួយថ្ងៃ</div></div></div>
        <div class="card-body"><div class="chart-box" id="salesChart" data-label="ចំណូលប្រចាំថ្ងៃ"></div></div>
      </section>
      <section class="card">
        <div class="card-head"><h3>ថ្នាំលក់ដាច់ (30 ថ្ងៃ)</h3></div>
        <div class="card-body">${
          d.top_medicines.length
            ? `<ul class="list">${d.top_medicines
                .map(
                  (m, i) => `<li><span class="rank">${i + 1}</span><div class="grow"><b>${esc(m.name)}</b>
                    <div class="meter"><span style="width:${(m.qty / maxTop) * 100}%"></span></div></div>
                    <div class="text-right"><b class="num">${int(m.qty)}</b><div class="small muted num">${usd(m.revenue)}</div></div></li>`,
                )
                .join("")}</ul>`
            : emptyState("មិនទាន់មានការលក់", "fa-chart-simple")
        }</div>
      </section>
    </div>
    <div class="grid grid-2" style="margin-top:18px">
      <section class="card">
        <div class="card-head"><h3><i class="fas fa-box-open" style="color:var(--warn)"></i> ស្តុកទាប</h3>${canStock ? `<div class="actions"><a class="btn ghost sm" href="#/alerts?tab=low">មើលទាំងអស់</a></div>` : ""}</div>
        <div class="card-body">${
          d.low_stock.length
            ? `<ul class="list">${d.low_stock
                .map(
                  (m) => `<li><div class="grow"><b>${esc(m.name)}</b><span>កម្រិតបញ្ជាទិញឡើងវិញ៖ ${int(m.reorder_level)}</span></div>
                  <span class="badge ${m.qty === 0 ? "danger" : "warn"} num">${m.qty === 0 ? "អស់ស្តុក" : `នៅសល់ ${int(m.qty)} ${esc(m.unit || "")}`}</span></li>`,
                )
                .join("")}</ul>`
            : emptyState("ស្តុកគ្រប់គ្រាន់ទាំងអស់", "fa-circle-check")
        }</div>
      </section>
      <section class="card">
        <div class="card-head"><h3><i class="fas fa-calendar-xmark" style="color:var(--danger)"></i> ផុតកំណត់ / ជិតផុត (មានស្តុក)</h3>${canStock ? `<div class="actions"><a class="btn ghost sm" href="#/alerts">មើលទាំងអស់</a></div>` : ""}</div>
        <div class="card-body">${
          d.expiring.length
            ? `<ul class="list">${d.expiring
                .map(
                  (m) => `<li><div class="grow"><b>${esc(m.name)}</b><span>ផុតកំណត់ ${fmtDate(m.expiry_date)} · ស្តុក ${int(m.qty)}</span></div>
                  <span class="badge ${m.days_left <= 30 ? "danger" : "warn"}">${esc(daysText(m.days_left))}</span></li>`,
                )
                .join("")}</ul>`
            : emptyState("គ្មានថ្នាំជិតផុតកំណត់", "fa-circle-check")
        }</div>
      </section>
    </div>`;

  const chart = barChart(el.querySelector("#salesChart"), {
    labels: d.series.map((x) => shortDay(x.day)),
    values: d.series.map((x) => Math.round(x.revenue * 100) / 100),
    format: (v) => usd(v).replace(".00", ""),
    tooltipTitle: (i) => `${fmtDate(d.series[i].day)} · ${int(d.series[i].invoices)} វិក្កយបត្រ`,
  });
  return () => chart?.destroy();
}
