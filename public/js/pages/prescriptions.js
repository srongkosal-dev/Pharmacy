// Prescriptions: record, review stock, dispense (deducts stock) or cancel.
import { api } from "../api.js";
import { esc, int, fmtDate, fmtDateTime, table, errorState, loadingRows, toast, openModal, confirmDialog, statusBadge, options, today, badge } from "../ui.js";

const TABS = [
  ["Pending", "កំពុងរង់ចាំ"],
  ["Dispensed", "បានចែកថ្នាំ"],
  ["Cancelled", "បានបោះបង់"],
  ["", "ទាំងអស់"],
];

export default async function prescriptions(el, ctx) {
  let status = "Pending";
  el.innerHTML = `<div class="toolbar"><div class="seg" id="tabs"></div>
    <div class="right"><button class="btn" data-act="new"><i class="fas fa-plus"></i> វេជ្ជបញ្ជាថ្មី</button></div></div>
    <div class="card" id="list">${loadingRows(6)}</div>`;

  async function load() {
    el.querySelector("#tabs").innerHTML = TABS.map(([k, l]) => `<button data-status="${k}" class="${status === k ? "active" : ""}">${l}</button>`).join("");
    el.querySelector("#list").innerHTML = loadingRows(6);
    try {
      const rows = await api("/prescriptions", { query: { status } });
      el.querySelector("#list").innerHTML = table(
        [
          { label: "អ្នកជំងឺ", title: true, render: (p) => `<b>${esc(p.patient_name)}</b><span class="sub">RX-${p.id} · ${fmtDate(p.prescription_date)}</span>` },
          { label: "គ្រូពេទ្យ", render: (p) => esc(p.doctor_name) },
          { label: "មុខថ្នាំ", cls: "right num", render: (p) => int(p.item_count) },
          { label: "ស្ថានភាព", render: (p) => statusBadge(p.status) + (p.dispensed_by_name ? `<span class="sub">${esc(p.dispensed_by_name)}</span>` : "") },
          {
            label: "",
            cls: "actions",
            render: (p) => `<button class="btn ${p.status === "Pending" ? "" : "secondary"} sm" data-view="${p.id}">${p.status === "Pending" ? `<i class="fas fa-hand-holding-medical"></i> ពិនិត្យ & ចែកថ្នាំ` : "លម្អិត"}</button>`,
          },
        ],
        rows,
        { empty: status === "Pending" ? "គ្មានវេជ្ជបញ្ជារង់ចាំ" : "គ្មានវេជ្ជបញ្ជា", emptyIcon: "fa-prescription" },
      );
    } catch (err) {
      el.querySelector("#list").innerHTML = errorState(err.message);
    }
  }

  async function create() {
    let meds;
    try {
      meds = (await api("/medicines")).filter((m) => m.days_left >= 0);
    } catch (err) {
      return toast(err.message, "err");
    }
    const medOpts = meds.map((m) => ({ id: m.id, name: `${m.name} (ស្តុក ${m.qty})` }));
    const row = () => `<div class="li-row rx">
      <select class="select sm" name="medicine_id" required>${options(medOpts, "", { placeholder: "— ជ្រើសថ្នាំ —" })}</select>
      <input class="input sm num" name="qty" type="number" min="1" step="1" placeholder="ចំនួន" required />
      <input class="input sm" name="dosage" maxlength="50" placeholder="ឧ. 1 គ្រាប់ × 3 ដង/ថ្ងៃ" />
      <button type="button" class="btn ghost sm icon" data-rm aria-label="ដកចេញ"><i class="fas fa-xmark"></i></button></div>`;
    const m = openModal({
      title: "វេជ្ជបញ្ជាថ្មី",
      icon: "fa-prescription",
      size: "lg",
      body: `<form id="rxForm">
        <div class="form-grid">
          <div class="field"><label>ឈ្មោះអ្នកជំងឺ <span class="req">*</span></label><input class="input" name="patient_name" required maxlength="100" /></div>
          <div class="field"><label>ឈ្មោះគ្រូពេទ្យ <span class="req">*</span></label><input class="input" name="doctor_name" required maxlength="100" /></div>
          <div class="field"><label>កាលបរិច្ឆេទ <span class="req">*</span></label><input class="input" name="prescription_date" type="date" required value="${today()}" max="${today()}" /></div>
        </div>
        <div class="line-items">
          <div class="li-row rx li-head"><span>ថ្នាំ</span><span>ចំនួន</span><span>កម្រិតប្រើ</span><span></span></div>
          <div id="rxLines">${row()}</div>
          <button type="button" class="btn secondary sm" data-addline><i class="fas fa-plus"></i> បន្ថែមថ្នាំ</button>
        </div>
        <div class="field" style="margin-top:12px"><label>កំណត់សម្គាល់</label><textarea class="input" name="notes" maxlength="500" rows="2"></textarea></div>
        <button type="submit" hidden></button></form>`,
      foot: `<button class="btn secondary" data-close>បោះបង់</button><button class="btn" type="submit" form="rxForm">រក្សាទុក</button>`,
      onSubmit: async (form, close) => {
        if (!form.reportValidity()) return;
        const items = [...form.querySelectorAll("#rxLines .li-row")].map((r) => ({
          medicine_id: r.querySelector('[name="medicine_id"]').value,
          qty: r.querySelector('[name="qty"]').value,
          dosage: r.querySelector('[name="dosage"]').value,
        }));
        const r = await api("/prescriptions", {
          method: "POST",
          body: { patient_name: form.patient_name.value, doctor_name: form.doctor_name.value, prescription_date: form.prescription_date.value, notes: form.notes.value, items },
        });
        toast(r.message);
        close();
        status = "Pending";
        load();
      },
    });
    const lines = m.el.querySelector("#rxLines");
    m.el.addEventListener("click", (e) => {
      if (e.target.closest("[data-addline]")) lines.insertAdjacentHTML("beforeend", row());
      const rm = e.target.closest("[data-rm]");
      if (rm && lines.children.length > 1) rm.closest(".li-row").remove();
    });
  }

  async function view(id) {
    try {
      const { prescription: p, items } = await api(`/prescriptions/${id}`);
      const pending = p.status === "Pending";
      const short = items.filter((i) => i.in_stock < i.qty);
      const m = openModal({
        title: `វេជ្ជបញ្ជា RX-${p.id}`,
        icon: "fa-prescription",
        size: "lg",
        body: `<dl class="dl" style="margin-bottom:14px">
            <dt>អ្នកជំងឺ</dt><dd>${esc(p.patient_name)}</dd><dt>គ្រូពេទ្យ</dt><dd>${esc(p.doctor_name)}</dd>
            <dt>កាលបរិច្ឆេទ</dt><dd>${fmtDate(p.prescription_date)}</dd><dt>ស្ថានភាព</dt><dd>${statusBadge(p.status)}</dd>
            ${p.dispensed_date ? `<dt>ចែកថ្នាំ</dt><dd>${fmtDateTime(p.dispensed_date)} · ${esc(p.dispensed_by_name || "–")}</dd>` : ""}
            ${p.notes ? `<dt>កំណត់សម្គាល់</dt><dd>${esc(p.notes)}</dd>` : ""}</dl>
          ${pending && short.length ? `<div class="alert danger mb-16"><i class="fas fa-triangle-exclamation"></i><span>ស្តុកមិនគ្រប់គ្រាន់សម្រាប់ ${short.map((i) => esc(i.medicine_name)).join(", ")}</span></div>` : ""}
          <div class="card">${table(
            [
              { label: "ថ្នាំ", title: true, render: (i) => `<b>${esc(i.medicine_name)}</b>` },
              { label: "ចំនួន", cls: "right num", render: (i) => `${int(i.qty)} ${esc(i.unit || "")}` },
              { label: "កម្រិតប្រើ", render: (i) => esc(i.dosage || "–") },
              ...(pending ? [{ label: "ស្តុក", cls: "right", render: (i) => badge(int(i.in_stock), i.in_stock < i.qty ? "danger" : "ok") }] : []),
            ],
            items,
          )}</div>`,
        foot: pending
          ? `<button class="btn danger-soft" data-cancel style="margin-right:auto">បោះបង់</button><button class="btn secondary" data-close>បិទ</button>
             <button class="btn" data-dispense ${short.length ? "disabled" : ""}><i class="fas fa-hand-holding-medical"></i> ចែកថ្នាំ</button>`
          : `<button class="btn secondary" data-close>បិទ</button>`,
      });
      m.el.addEventListener("click", async (e) => {
        const isDispense = e.target.closest("[data-dispense]");
        const isCancel = e.target.closest("[data-cancel]");
        if (!isDispense && !isCancel) return;
        const ok = await confirmDialog(
          isDispense
            ? { title: "ចែកថ្នាំ", message: "បញ្ជាក់ការចែកថ្នាំ? ស្តុកនឹងត្រូវកាត់ចេញ។", ok: "ចែកថ្នាំ" }
            : { title: "បោះបង់វេជ្ជបញ្ជា", message: "បោះបង់វេជ្ជបញ្ជានេះ?", ok: "បោះបង់", danger: true },
        );
        if (!ok) return;
        try {
          toast((await api(`/prescriptions/${p.id}/${isDispense ? "dispense" : "cancel"}`, { method: "PUT" })).message);
          m.close();
          load();
          ctx.refreshAlerts();
        } catch (err) {
          toast(err.message, "err");
        }
      });
    } catch (err) {
      toast(err.message, "err");
    }
  }

  el.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.status !== undefined) {
      status = b.dataset.status;
      load();
    } else if (b.dataset.act === "new") create();
    else if (b.dataset.view) view(b.dataset.view);
  });
  await load();
}
