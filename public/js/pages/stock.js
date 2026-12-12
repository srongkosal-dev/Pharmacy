// Stock movement history (sales, purchases, dispensing, adjustments).
import { api } from "../api.js";
import { esc, int, fmtDateTime, table, errorState, loadingRows, badge, today, options, downloadCsv, toast } from "../ui.js";
import { rangeHtml, bindRange } from "../range.js";

const TYPES = {
  SALE: ["លក់", "brand"],
  PURCHASE: ["ទិញចូល", "ok"],
  DISPENSE: ["វេជ្ជបញ្ជា", "info"],
  ADJUST: ["កែតម្រូវ", "warn"],
  INITIAL: ["ស្តុកដំបូង", ""],
};

export default async function stock(el, ctx, params) {
  const f = { from: today(-29), to: today(), type: "", medicine_id: params.get("medicine_id") || "" };
  let meds = [];
  let rows = [];
  el.innerHTML = `<div class="toolbar" id="filters"></div><div class="card" id="list">${loadingRows(8)}</div>`;

  function renderFilters() {
    el.querySelector("#filters").innerHTML = `${rangeHtml(f.from, f.to)}
      <select class="select sm" id="type" style="width:auto" aria-label="ប្រភេទចលនា"><option value="">គ្រប់ប្រភេទ</option>${Object.entries(TYPES).map(([k, [l]]) => `<option value="${k}" ${f.type === k ? "selected" : ""}>${l}</option>`).join("")}</select>
      <select class="select sm" id="med" style="width:auto;max-width:260px" aria-label="ថ្នាំ">${options(meds, f.medicine_id, { placeholder: "គ្រប់ថ្នាំ" })}</select>
      <div class="right"><button class="btn secondary" data-act="csv"><i class="fas fa-file-csv"></i> CSV</button></div>`;
  }

  async function load() {
    el.querySelector("#list").innerHTML = loadingRows(8);
    try {
      rows = (await api("/stock-movements", { query: f })).rows;
      el.querySelector("#list").innerHTML = table(
        [
          { label: "ពេលវេលា", render: (r) => `<span class="num nowrap">${fmtDateTime(r.created_at)}</span>` },
          { label: "ថ្នាំ", title: true, render: (r) => `<b>${esc(r.medicine_name)}</b>${r.note ? `<span class="sub">${esc(r.note)}</span>` : ""}` },
          { label: "ប្រភេទ", render: (r) => badge(TYPES[r.type]?.[0] || r.type, TYPES[r.type]?.[1]) },
          { label: "ចំនួន", cls: "right num", render: (r) => `<b class="${r.change_qty < 0 ? "text-danger" : "text-ok"}">${r.change_qty > 0 ? "+" : ""}${int(r.change_qty)}</b>` },
          { label: "សមតុល្យ", cls: "right num", render: (r) => int(r.balance_after) },
          { label: "ឯកសារយោង", render: (r) => (r.reference ? `<span class="num">${esc(r.reference)}</span>` : "–") },
          { label: "ដោយ", render: (r) => esc(r.employee_name || "–") },
        ],
        rows,
        {
          empty: "គ្មានចលនាស្តុកក្នុងចន្លោះនេះ",
          emptyIcon: "fa-right-left",
          footer: `${int(rows.length)} ចលនា · ចលនាត្រូវបានកត់ត្រាចាប់ពីការដំឡើងកំណែ v2`,
        },
      );
    } catch (err) {
      el.querySelector("#list").innerHTML = errorState(err.message);
    }
  }

  renderFilters();
  bindRange(el.querySelector("#filters"), (from, to) => {
    Object.assign(f, { from, to });
    renderFilters();
    load();
  });
  el.addEventListener("change", (e) => {
    if (e.target.id === "type") f.type = e.target.value;
    else if (e.target.id === "med") f.medicine_id = e.target.value;
    else return;
    load();
  });
  el.addEventListener("click", (e) => {
    if (!e.target.closest('[data-act="csv"]')) return;
    if (!rows.length) return toast("គ្មានទិន្នន័យ", "warn");
    downloadCsv(
      `stock_movements_${f.from}_${f.to}.csv`,
      ["Time", "Medicine", "Type", "Change", "Balance", "Reference", "Note", "By"],
      rows.map((r) => [fmtDateTime(r.created_at), r.medicine_name, r.type, r.change_qty, r.balance_after, r.reference || "", r.note || "", r.employee_name || ""]),
    );
  });
  try {
    meds = await api("/medicines");
    renderFilters();
  } catch {
    /* the medicine filter is optional */
  }
  await load();
}
