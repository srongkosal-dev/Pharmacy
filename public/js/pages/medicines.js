// Medicine catalogue: search/filter, add/edit with categories & barcode, stock adjustment, archive.
import { api } from "../api.js";
import {
  esc, usd, int, fmtDate, table, errorState, loadingRows, toast, openModal, confirmDialog, formValues,
  stockBadge, expiryBadge, options, debounce, today, downloadCsv,
} from "../ui.js";

const UNITS = ["ប្រអប់", "បន្ទះ", "គ្រាប់", "ដប", "ថង់", "ទុយោ", "អំពែរ", "កញ្ចប់"];
const FILTERS = [
  ["all", "ទាំងអស់"],
  ["low", "ស្តុកទាប"],
  ["out", "អស់ស្តុក"],
  ["expiring", "ជិតផុតកំណត់"],
  ["expired", "ផុតកំណត់"],
];

export default async function medicines(el, ctx, params) {
  const canEdit = ctx.can("Admin", "Manager");
  const warn = ctx.settings.expiry_warning_days;
  const f = { q: params.get("q") || "", cat: "", status: params.get("status") || "all", archived: false };
  let meds = [];
  let cats = [];

  el.innerHTML = `
    <div class="toolbar">
      <div class="search grow"><i class="fas fa-magnifying-glass"></i><input class="input" id="q" placeholder="ស្វែងរកឈ្មោះ ឬបាកូដ..." value="${esc(f.q)}" /></div>
      <select class="select sm" id="cat" style="width:auto" aria-label="ប្រភេទ"></select>
      <div class="right">
        <button class="btn secondary" data-act="csv" title="នាំចេញ CSV"><i class="fas fa-file-csv"></i><span class="sr-only">CSV</span></button>
        ${canEdit ? `<button class="btn" data-act="add"><i class="fas fa-plus"></i> បន្ថែមថ្នាំ</button>` : ""}
      </div>
    </div>
    <div class="toolbar"><div class="seg" id="status"></div>
      ${canEdit ? `<label class="small" style="display:inline-flex;gap:6px;align-items:center;margin-left:auto"><input type="checkbox" id="archived" /> បង្ហាញថ្នាំក្នុងបណ្ណសារ</label>` : ""}</div>
    <div class="card" id="list">${loadingRows(8)}</div>`;

  const match = (m, s) =>
    s === "all" ||
    (s === "low" && m.qty > 0 && m.qty <= m.reorder_level) ||
    (s === "out" && m.qty === 0) ||
    (s === "expiring" && m.days_left >= 0 && m.days_left <= warn) ||
    (s === "expired" && m.days_left < 0);

  function visible() {
    const q = f.q.toLowerCase();
    return meds.filter(
      (m) =>
        (!q || m.name.toLowerCase().includes(q) || (m.barcode || "").toLowerCase().includes(q)) &&
        (!f.cat || String(m.category_id || "none") === f.cat) &&
        match(m, f.status),
    );
  }

  async function load() {
    el.querySelector("#list").innerHTML = loadingRows(8);
    try {
      [meds, cats] = await Promise.all([api("/medicines", { query: { archived: f.archived ? 1 : "" } }), api("/categories")]);
      el.querySelector("#cat").innerHTML =
        `<option value="">គ្រប់ប្រភេទ</option>` + options(cats, f.cat) + `<option value="none" ${f.cat === "none" ? "selected" : ""}>មិនបានកំណត់ប្រភេទ</option>`;
      render();
    } catch (err) {
      el.querySelector("#list").innerHTML = errorState(err.message);
    }
  }

  function render() {
    el.querySelector("#status").innerHTML = FILTERS.map(
      ([k, label]) => `<button data-status="${k}" class="${f.status === k ? "active" : ""}">${label}<span class="n">${meds.filter((m) => match(m, k)).length}</span></button>`,
    ).join("");
    const rows = visible();
    el.querySelector("#list").innerHTML = table(
      [
        {
          label: "ឈ្មោះថ្នាំ",
          title: true,
          render: (m) =>
            `<b>${esc(m.name)}</b><span class="sub">${esc(m.category_name || "មិនបានកំណត់ប្រភេទ")}${m.barcode ? ` · <i class="fas fa-barcode"></i> ${esc(m.barcode)}` : ""}</span>`,
        },
        { label: "តម្លៃលក់", cls: "right num", render: (m) => `<b>${usd(m.price)}</b>${m.unit ? `<span class="sub">/ ${esc(m.unit)}</span>` : ""}` },
        ...(canEdit ? [{ label: "តម្លៃដើម", cls: "right num", render: (m) => (m.cost_price != null ? usd(m.cost_price) : `<span class="muted">–</span>`) }] : []),
        { label: "ស្តុក", cls: "right num", render: (m) => `<b>${int(m.qty)}</b> ${stockBadge(m)}` },
        { label: "ផុតកំណត់", render: (m) => `<span class="num nowrap">${fmtDate(m.expiry_date)}</span> ${expiryBadge(m, warn)}` },
        {
          label: "",
          cls: "actions",
          render: (m) =>
            f.archived
              ? `<button class="btn secondary sm" data-restore="${m.id}"><i class="fas fa-rotate-left"></i> ស្តារ</button>`
              : `<button class="btn secondary sm" data-adjust="${m.id}" title="កែតម្រូវស្តុក"><i class="fas fa-scale-balanced"></i> ស្តុក</button>
                 <a class="btn ghost sm icon" href="#/stock?medicine_id=${m.id}" title="ប្រវត្តិស្តុក" aria-label="ប្រវត្តិស្តុក"><i class="fas fa-clock-rotate-left"></i></a>
                 ${canEdit ? `<button class="btn ghost sm icon" data-edit="${m.id}" title="កែ" aria-label="កែ"><i class="fas fa-pen"></i></button>
                 <button class="btn ghost sm icon" data-del="${m.id}" title="លុប" aria-label="លុប"><i class="fas fa-trash-can" style="color:var(--danger)"></i></button>` : ""}`,
        },
      ],
      rows,
      {
        empty: f.archived ? "គ្មានថ្នាំក្នុងបណ្ណសារ" : "រកមិនឃើញថ្នាំ",
        emptyIcon: "fa-capsules",
        footer: `${int(rows.length)} / ${int(meds.length)} មុខ`,
      },
    );
  }

  function medForm(m = {}) {
    const isNew = !m.id;
    openModal({
      title: isNew ? "បន្ថែមថ្នាំថ្មី" : "កែព័ត៌មានថ្នាំ",
      icon: "fa-capsules",
      size: "lg",
      body: `<form id="medForm" class="form-grid">
        <div class="field span-2"><label>ឈ្មោះថ្នាំ <span class="req">*</span></label><input class="input" name="name" required maxlength="255" value="${esc(m.name || "")}" placeholder="ឧ. Paracetamol 500mg" /></div>
        <div class="field"><label>ប្រភេទ</label><select class="select" name="category_id">${options(cats, m.category_id, { placeholder: "— ជ្រើសប្រភេទ —" })}</select></div>
        <div class="field"><label>បាកូដ</label><input class="input" name="barcode" maxlength="64" pattern="[A-Za-z0-9_\\-]+" value="${esc(m.barcode || "")}" placeholder="ស្កេន ឬវាយបាកូដ" /></div>
        <div class="field"><label>ឯកតា</label><input class="input" name="unit" list="units" maxlength="30" value="${esc(m.unit || "")}" placeholder="ឧ. ប្រអប់" /><datalist id="units">${UNITS.map((u) => `<option value="${u}">`).join("")}</datalist></div>
        <div class="field"><label>ថ្ងៃផុតកំណត់ <span class="req">*</span></label><input class="input" type="date" name="expiry_date" required value="${m.expiry_date ? String(m.expiry_date).slice(0, 10) : ""}" min="${isNew ? today() : ""}" /></div>
        <div class="field"><label>តម្លៃលក់ ($) <span class="req">*</span></label><input class="input num" type="number" name="price" min="0" step="0.01" required value="${m.price ?? ""}" /></div>
        <div class="field"><label>តម្លៃដើម ($)</label><input class="input num" type="number" name="cost_price" min="0" step="0.01" value="${m.cost_price ?? ""}" /><span class="help">ប្រើសម្រាប់គណនាប្រាក់ចំណេញ</span></div>
        ${isNew ? `<div class="field"><label>ស្តុកដំបូង</label><input class="input num" type="number" name="qty" min="0" step="1" value="0" /></div>` : `<div class="field"><label>ស្តុកបច្ចុប្បន្ន</label><input class="input num" value="${int(m.qty)}" readonly /><span class="help">ប្តូរស្តុកតាមប៊ូតុង "ស្តុក" ដើម្បីរក្សាប្រវត្តិ</span></div>`}
        <div class="field"><label>កម្រិតស្តុកទាប</label><input class="input num" type="number" name="reorder_level" min="0" step="1" value="${m.reorder_level ?? 20}" /><span class="help">ជូនដំណឹងពេលស្តុកនៅត្រឹមចំនួននេះ</span></div>
        <button type="submit" hidden></button></form>`,
      foot: `<button class="btn secondary" data-close>បោះបង់</button><button class="btn" type="submit" form="medForm"><i class="fas fa-floppy-disk"></i> រក្សាទុក</button>`,
      onSubmit: async (form, close) => {
        if (!form.reportValidity()) return;
        const v = formValues(form);
        const r = await api(isNew ? "/medicines" : `/medicines/${m.id}`, { method: isNew ? "POST" : "PUT", body: v });
        toast(r.message);
        close();
        load();
        ctx.refreshAlerts();
      },
    });
  }

  function adjustForm(m) {
    openModal({
      title: "កែតម្រូវស្តុក",
      icon: "fa-scale-balanced",
      size: "sm",
      body: `<form id="adjForm">
        <p style="margin-bottom:12px"><b>${esc(m.name)}</b><br /><span class="muted small">ស្តុកក្នុងប្រព័ន្ធ៖ ${int(m.qty)} ${esc(m.unit || "")}</span></p>
        <div class="field"><label>ចំនួនពិតប្រាកដ <span class="req">*</span></label><input class="input num" type="number" name="new_qty" min="0" step="1" required value="${m.qty}" /></div>
        <div class="field"><label>មូលហេតុ <span class="req">*</span></label>
          <select class="select" name="reason"><option>រាប់ស្តុកឡើងវិញ</option><option>ខូចខាត</option><option>ផុតកំណត់ / បោះចោល</option><option>បាត់បង់</option><option>ផ្សេងៗ</option></select></div>
        <div class="field"><label>កំណត់សម្គាល់</label><input class="input" name="note" maxlength="200" /></div>
        <button type="submit" hidden></button></form>`,
      foot: `<button class="btn secondary" data-close>បោះបង់</button><button class="btn" type="submit" form="adjForm">រក្សាទុក</button>`,
      onSubmit: async (form, close) => {
        if (!form.reportValidity()) return;
        const v = formValues(form);
        const r = await api(`/medicines/${m.id}/adjust`, { method: "POST", body: { new_qty: v.new_qty, note: [v.reason, v.note].filter(Boolean).join(" – ") } });
        toast(`${r.message} · ស្តុកថ្មី ${int(r.qty)}`);
        close();
        load();
        ctx.refreshAlerts();
      },
    });
  }

  el.addEventListener("input", debounce((e) => {
    if (e.target.id === "q") {
      f.q = e.target.value.trim();
      render();
    }
  }, 120));
  el.addEventListener("change", (e) => {
    if (e.target.id === "cat") {
      f.cat = e.target.value;
      render();
    } else if (e.target.id === "archived") {
      f.archived = e.target.checked;
      load();
    }
  });
  el.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const find = (id) => meds.find((m) => m.id === Number(id));
    if (b.dataset.status) {
      f.status = b.dataset.status;
      render();
    } else if (b.dataset.act === "add") medForm();
    else if (b.dataset.edit) medForm(find(b.dataset.edit));
    else if (b.dataset.adjust) adjustForm(find(b.dataset.adjust));
    else if (b.dataset.del) {
      const m = find(b.dataset.del);
      if (!(await confirmDialog({ title: "លុបថ្នាំ", message: `លុប "${m.name}"? ថ្នាំដែលមានប្រវត្តិលក់នឹងត្រូវដាក់ក្នុងបណ្ណសារជំនួសវិញ។`, ok: "លុប", danger: true }))) return;
      try {
        const r = await api(`/medicines/${m.id}`, { method: "DELETE" });
        toast(r.message, r.archived ? "warn" : "ok");
        load();
      } catch (err) {
        toast(err.message, "err");
      }
    } else if (b.dataset.restore) {
      try {
        toast((await api(`/medicines/${b.dataset.restore}/restore`, { method: "POST" })).message);
        load();
      } catch (err) {
        toast(err.message, "err");
      }
    } else if (b.dataset.act === "csv") {
      const rows = visible();
      downloadCsv(
        `medicines_${today()}.csv`,
        ["ID", "Name", "Category", "Barcode", "Unit", "Price (USD)", "Cost (USD)", "Qty", "Reorder level", "Expiry"],
        rows.map((m) => [m.id, m.name, m.category_name || "", m.barcode || "", m.unit || "", m.price, m.cost_price ?? "", m.qty, m.reorder_level, String(m.expiry_date).slice(0, 10)]),
      );
    }
  });
  await load();
}
