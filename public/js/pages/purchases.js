// Purchase orders: create → approve → receive (adds stock), or cancel.
import { api } from "../api.js";
import { esc, usd, int, fmtDate, fmtDateTime, table, errorState, loadingRows, toast, openModal, confirmDialog, statusBadge, options, today } from "../ui.js";

const STATUSES = [
  ["", "ទាំងអស់"],
  ["Pending", "កំពុងរង់ចាំ"],
  ["Approved", "បានអនុម័ត"],
  ["Received", "បានទទួល"],
  ["Cancelled", "បានបោះបង់"],
];

export default async function purchases(el, ctx, params) {
  let status = "";
  let rows = [];
  el.innerHTML = `<div class="toolbar"><div class="seg" id="tabs"></div>
    <div class="right"><button class="btn" data-act="new"><i class="fas fa-plus"></i> បង្កើតការបញ្ជាទិញ</button></div></div>
    <div class="alert info mb-16"><i class="fas fa-circle-info"></i><span>ដំណើរការ៖ <b>បង្កើត</b> → <b>អនុម័ត</b> → <b>ទទួលទំនិញ</b> (បន្ថែមស្តុក កែតម្លៃដើម និងថ្ងៃផុតកំណត់ដោយស្វ័យប្រវត្តិ)</span></div>
    <div class="card" id="list">${loadingRows(6)}</div>`;

  async function load() {
    el.querySelector("#tabs").innerHTML = STATUSES.map(([k, l]) => `<button data-status="${k}" class="${status === k ? "active" : ""}">${l}</button>`).join("");
    el.querySelector("#list").innerHTML = loadingRows(6);
    try {
      rows = await api("/purchase-orders", { query: { status } });
      el.querySelector("#list").innerHTML = table(
        [
          { label: "លេខ", title: true, render: (p) => `<b class="num">PO-${p.id}</b><span class="sub">${fmtDate(p.order_date)} · ដោយ ${esc(p.creator_name || "–")}</span>` },
          { label: "អ្នកផ្គត់ផ្គង់", render: (p) => esc(p.supplier_name || "–") },
          { label: "មុខទំនិញ", cls: "right num", render: (p) => int(p.item_count) },
          { label: "សរុប", cls: "right num", render: (p) => `<b>${usd(p.total_amount)}</b>` },
          { label: "ស្ថានភាព", render: (p) => statusBadge(p.status) },
          {
            label: "",
            cls: "actions",
            render: (p) => `<button class="btn ghost sm" data-view="${p.id}">លម្អិត</button>
              ${p.status === "Pending" ? `<button class="btn secondary sm" data-approve="${p.id}"><i class="fas fa-check"></i> អនុម័ត</button>` : ""}
              ${p.status === "Approved" ? `<button class="btn sm" data-receive="${p.id}"><i class="fas fa-box"></i> ទទួលទំនិញ</button>` : ""}`,
          },
        ],
        rows,
        { empty: "គ្មានការបញ្ជាទិញ", emptyIcon: "fa-file-invoice" },
      );
    } catch (err) {
      el.querySelector("#list").innerHTML = errorState(err.message);
    }
  }

  async function newOrder() {
    let sups, meds;
    try {
      [sups, meds] = await Promise.all([api("/suppliers"), api("/medicines")]);
    } catch (err) {
      return toast(err.message, "err");
    }
    if (!sups.length) return toast("សូមបន្ថែមអ្នកផ្គត់ផ្គង់ជាមុនសិន", "warn");
    // Suggest low-stock medicines first
    meds.sort((a, b) => (a.qty <= a.reorder_level ? 0 : 1) - (b.qty <= b.reorder_level ? 0 : 1) || a.name.localeCompare(b.name));
    const medOpts = meds.map((m) => ({ id: m.id, name: `${m.name} (ស្តុក ${m.qty}${m.qty <= m.reorder_level ? " ⚠" : ""})` }));
    const rowHtml = () => `<div class="li-row">
        <select class="select sm" name="medicine_id" required>${options(medOpts, "", { placeholder: "— ជ្រើសថ្នាំ —" })}</select>
        <input class="input sm num" name="qty" type="number" min="1" step="1" placeholder="ចំនួន" required />
        <input class="input sm num" name="unit_price" type="number" min="0" step="0.01" placeholder="តម្លៃ/ឯកតា $" required />
        <input class="input sm" name="expiry_date" type="date" min="${today()}" title="ថ្ងៃផុតកំណត់របស់ឡូតិ៍" />
        <button type="button" class="btn ghost sm icon" data-rm aria-label="ដកចេញ"><i class="fas fa-xmark"></i></button></div>`;
    const m = openModal({
      title: "បង្កើតការបញ្ជាទិញ",
      icon: "fa-file-invoice",
      size: "lg",
      body: `<form id="poForm">
        <div class="field"><label>អ្នកផ្គត់ផ្គង់ <span class="req">*</span></label><select class="select" name="supplier_id" required>${options(sups, "", { placeholder: "— ជ្រើសអ្នកផ្គត់ផ្គង់ —" })}</select></div>
        <div class="line-items">
          <div class="li-row li-head"><span>ថ្នាំ</span><span>ចំនួន</span><span>តម្លៃទិញ ($)</span><span>ផុតកំណត់ (ឡូតិ៍)</span><span></span></div>
          <div id="poLines">${rowHtml()}</div>
          <button type="button" class="btn secondary sm" data-addline><i class="fas fa-plus"></i> បន្ថែមមុខទំនិញ</button>
        </div>
        <div class="sum-row total" style="margin-top:12px"><span>សរុប</span><span class="num" id="poTotal">$0.00</span></div>
        <div class="field" style="margin-top:8px"><label>កំណត់សម្គាល់</label><textarea class="input" name="notes" maxlength="500" rows="2"></textarea></div>
        <button type="submit" hidden></button></form>`,
      foot: `<button class="btn secondary" data-close>បោះបង់</button><button class="btn" type="submit" form="poForm"><i class="fas fa-floppy-disk"></i> បង្កើត</button>`,
      onSubmit: async (form, close) => {
        if (!form.reportValidity()) return;
        const items = [...form.querySelectorAll("#poLines .li-row")].map((r) => ({
          medicine_id: r.querySelector('[name="medicine_id"]').value,
          qty: r.querySelector('[name="qty"]').value,
          unit_price: r.querySelector('[name="unit_price"]').value,
          expiry_date: r.querySelector('[name="expiry_date"]').value || null,
        }));
        if (!items.length) throw new Error("សូមបន្ថែមមុខទំនិញយ៉ាងហោចណាស់មួយ");
        const r = await api("/purchase-orders", { method: "POST", body: { supplier_id: form.supplier_id.value, notes: form.notes.value, items } });
        toast(`${r.message} · PO-${r.id}`);
        close();
        status = "Pending";
        load();
      },
    });
    const lines = m.el.querySelector("#poLines");
    const recalc = () => {
      const total = [...lines.querySelectorAll(".li-row")].reduce(
        (s, r) => s + (Number(r.querySelector('[name="qty"]').value) || 0) * (Number(r.querySelector('[name="unit_price"]').value) || 0),
        0,
      );
      m.el.querySelector("#poTotal").textContent = usd(total);
    };
    m.el.addEventListener("input", recalc);
    m.el.addEventListener("change", (e) => {
      // prefill the last known cost price when a medicine is chosen
      if (e.target.name !== "medicine_id") return;
      const med = meds.find((x) => x.id === Number(e.target.value));
      const price = e.target.closest(".li-row").querySelector('[name="unit_price"]');
      if (med?.cost_price != null && !price.value) price.value = med.cost_price;
      recalc();
    });
    m.el.addEventListener("click", (e) => {
      if (e.target.closest("[data-addline]")) lines.insertAdjacentHTML("beforeend", rowHtml());
      const rm = e.target.closest("[data-rm]");
      if (rm && lines.children.length > 1) {
        rm.closest(".li-row").remove();
        recalc();
      }
    });
  }

  async function view(id) {
    try {
      const { order: o, items } = await api(`/purchase-orders/${id}`);
      const m = openModal({
        title: `ការបញ្ជាទិញ PO-${o.id}`,
        icon: "fa-file-invoice",
        size: "lg",
        body: `<dl class="dl" style="margin-bottom:14px">
            <dt>អ្នកផ្គត់ផ្គង់</dt><dd>${esc(o.supplier_name)} ${o.supplier_phone ? `· ${esc(o.supplier_phone)}` : ""}</dd>
            <dt>ស្ថានភាព</dt><dd>${statusBadge(o.status)}</dd>
            <dt>បង្កើត</dt><dd>${fmtDateTime(o.created_at)} · ${esc(o.creator_name || "–")}</dd>
            ${o.approved_date ? `<dt>អនុម័ត</dt><dd>${fmtDateTime(o.approved_date)} · ${esc(o.approver_name || "–")}</dd>` : ""}
            ${o.received_date ? `<dt>ទទួល</dt><dd>${fmtDateTime(o.received_date)} · ${esc(o.receiver_name || "–")}</dd>` : ""}
            ${o.notes ? `<dt>កំណត់សម្គាល់</dt><dd>${esc(o.notes)}</dd>` : ""}
          </dl>
          <div class="card">${table(
            [
              { label: "ថ្នាំ", title: true, render: (i) => `<b>${esc(i.medicine_name)}</b>` },
              { label: "ចំនួន", cls: "right num", render: (i) => `${int(i.qty)} ${esc(i.unit || "")}` },
              { label: "តម្លៃ", cls: "right num", render: (i) => usd(i.unit_price) },
              { label: "ផុតកំណត់", render: (i) => (i.expiry_date ? fmtDate(i.expiry_date) : "–") },
              { label: "សរុប", cls: "right num", render: (i) => `<b>${usd(i.total_line)}</b>` },
            ],
            items,
            { foot: `<tfoot><tr><td colspan="4" class="right">សរុប</td><td class="right num">${usd(o.total_amount)}</td></tr></tfoot>` },
          )}</div>`,
        foot: `${["Pending", "Approved"].includes(o.status) ? `<button class="btn danger-soft" data-cancel style="margin-right:auto">បោះបង់ការបញ្ជាទិញ</button>` : ""}
          <button class="btn secondary" data-close>បិទ</button>
          ${o.status === "Pending" ? `<button class="btn" data-approve="${o.id}"><i class="fas fa-check"></i> អនុម័ត</button>` : ""}
          ${o.status === "Approved" ? `<button class="btn" data-receive="${o.id}"><i class="fas fa-box"></i> ទទួលទំនិញ</button>` : ""}`,
      });
      m.el.addEventListener("click", async (e) => {
        if (e.target.closest("[data-cancel]")) {
          if (!(await confirmDialog({ title: "បោះបង់", message: `បោះបង់ PO-${o.id}?`, ok: "បោះបង់ការបញ្ជាទិញ", danger: true }))) return;
          await act(`/purchase-orders/${o.id}/cancel`);
          m.close();
        } else if (e.target.closest("[data-approve], [data-receive]")) m.close();
      });
    } catch (err) {
      toast(err.message, "err");
    }
  }

  async function act(path) {
    try {
      toast((await api(path, { method: "PUT" })).message);
      load();
      ctx.refreshAlerts();
    } catch (err) {
      toast(err.message, "err");
    }
  }

  document.addEventListener("click", onDocClick);
  async function onDocClick(e) {
    const b = e.target.closest("[data-approve], [data-receive]");
    if (!b) return;
    if (b.dataset.approve && (await confirmDialog({ title: "អនុម័ត", message: `អនុម័តការបញ្ជាទិញ PO-${b.dataset.approve}?`, ok: "អនុម័ត" }))) {
      act(`/purchase-orders/${b.dataset.approve}/approve`);
    } else if (b.dataset.receive && (await confirmDialog({ title: "ទទួលទំនិញ", message: `បញ្ជាក់ថាបានទទួលទំនិញនៃ PO-${b.dataset.receive} គ្រប់ចំនួន? ស្តុកនឹងត្រូវបានបន្ថែម។`, ok: "បានទទួល" }))) {
      act(`/purchase-orders/${b.dataset.receive}/receive`);
    }
  }
  el.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.status !== undefined) {
      status = b.dataset.status;
      load();
    } else if (b.dataset.act === "new") newOrder();
    else if (b.dataset.view) view(b.dataset.view);
  });
  await load();
  if (params.get("new")) newOrder();
  return () => document.removeEventListener("click", onDocClick);
}
