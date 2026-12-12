// Expiry and low-stock alerts in three tabs.
import { api } from "../api.js";
import { esc, usd, int, fmtDate, daysText, table, errorState, loadingRows, badge, stockBadge } from "../ui.js";

export default async function alerts(el, ctx, params) {
  let tab = params.get("tab") || "expiring";
  let data;
  el.innerHTML = `<div class="toolbar"><div class="seg" id="tabs"></div>
      <div class="right">${ctx.can("Admin", "Manager") ? `<a class="btn" href="#/purchases?new=1"><i class="fas fa-cart-plus"></i> បង្កើតការបញ្ជាទិញ</a>` : ""}</div></div>
    <div id="intro"></div><div class="card" id="list">${loadingRows(6)}</div>`;

  function render() {
    const counts = { expired: data.expired.length, expiring: data.expiring.length, low: data.low_stock.length };
    el.querySelector("#tabs").innerHTML = [
      ["expiring", `ជិតផុតកំណត់ (≤ ${data.warning_days} ថ្ងៃ)`],
      ["expired", "ផុតកំណត់ហើយ"],
      ["low", "ស្តុកទាប"],
    ]
      .map(([k, l]) => `<button data-tab="${k}" class="${tab === k ? "active" : ""}">${l}<span class="n">${counts[k]}</span></button>`)
      .join("");
    const intro = {
      expiring: `<div class="alert warn mb-16"><i class="fas fa-calendar-day"></i><span>លក់ថ្នាំទាំងនេះមុនគេ (FEFO) ឬទាក់ទងអ្នកផ្គត់ផ្គង់ដើម្បីប្តូរ។ ចំនួនថ្ងៃព្រមានអាចកែបាននៅ "ការកំណត់ហាង"។</span></div>`,
      expired: `<div class="alert danger mb-16"><i class="fas fa-ban"></i><span>ថ្នាំផុតកំណត់ត្រូវបានរារាំងមិនឱ្យលក់ ឬចែកតាមវេជ្ជបញ្ជា។ សូមដកចេញពីធ្នើ ហើយកែតម្រូវស្តុកជា "ផុតកំណត់ / បោះចោល"។</span></div>`,
      low: `<div class="alert info mb-16"><i class="fas fa-box-open"></i><span>ថ្នាំដែលស្តុកនៅត្រឹម ឬក្រោមកម្រិតស្តុកទាបរបស់វា។</span></div>`,
    }[tab];
    el.querySelector("#intro").innerHTML = intro;
    const rows = tab === "low" ? data.low_stock : tab === "expired" ? data.expired : data.expiring;
    const cols = [
      { label: "ឈ្មោះថ្នាំ", title: true, render: (m) => `<b>${esc(m.name)}</b><span class="sub">${esc(m.category_name || "មិនបានកំណត់ប្រភេទ")}</span>` },
      { label: "ស្តុក", cls: "right num", render: (m) => `<b>${int(m.qty)}</b> ${esc(m.unit || "")}` },
    ];
    if (tab === "low") {
      cols.push({ label: "កម្រិតស្តុកទាប", cls: "right num", render: (m) => int(m.reorder_level) });
      cols.push({ label: "ស្ថានភាព", render: (m) => stockBadge(m) });
      cols.push({ label: "ផុតកំណត់", render: (m) => `<span class="num">${fmtDate(m.expiry_date)}</span>` });
    } else {
      cols.push({ label: "ផុតកំណត់", render: (m) => `<span class="num">${fmtDate(m.expiry_date)}</span>` });
      cols.push({ label: "នៅសល់", render: (m) => badge(daysText(m.days_left), m.days_left <= 30 ? "danger" : "warn") });
      cols.push({ label: "តម្លៃស្តុក", cls: "right num", render: (m) => usd(m.qty * m.price) });
    }
    cols.push({ label: "", cls: "actions", render: (m) => `<a class="btn secondary sm" href="#/medicines?q=${encodeURIComponent(m.name)}">មើល</a>` });
    el.querySelector("#list").innerHTML = table(cols, rows, {
      empty: tab === "low" ? "ស្តុកគ្រប់គ្រាន់ទាំងអស់" : tab === "expired" ? "គ្មានថ្នាំផុតកំណត់" : "គ្មានថ្នាំជិតផុតកំណត់",
      emptyIcon: "fa-circle-check",
    });
  }

  el.addEventListener("click", (e) => {
    const b = e.target.closest("[data-tab]");
    if (b) {
      tab = b.dataset.tab;
      render();
    }
  });
  try {
    data = await api("/medicines/alerts");
    render();
  } catch (err) {
    el.querySelector("#list").innerHTML = errorState(err.message);
  }
}
