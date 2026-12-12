// Staff accounts (Admin only): create, edit role/status, reset password, delete.
import { api } from "../api.js";
import { esc, int, fmtDateTime, table, errorState, loadingRows, toast, openModal, confirmDialog, formValues, statusBadge, ROLE_LABEL, debounce, badge } from "../ui.js";

const ROLES = ["Admin", "Manager", "Pharmacist", "Cashier"];
const ROLE_TONE = { Admin: "danger", Manager: "info", Pharmacist: "brand", Cashier: "" };

export default async function users(el, ctx) {
  let rows = [];
  let q = "";
  el.innerHTML = `<div class="toolbar"><div class="search grow"><i class="fas fa-magnifying-glass"></i><input class="input" id="q" placeholder="ស្វែងរកឈ្មោះ ឬឈ្មោះអ្នកប្រើ..." /></div>
    <div class="right"><button class="btn" data-act="add"><i class="fas fa-user-plus"></i> បន្ថែមបុគ្គលិក</button></div></div>
    <div class="stats" id="summary" style="margin-bottom:16px"></div>
    <div class="card" id="list">${loadingRows(6)}</div>`;

  function render() {
    el.querySelector("#summary").innerHTML = ROLES.map(
      (r) => `<div class="stat"><div class="ico"><i class="fas fa-user"></i></div><div><div class="label">${ROLE_LABEL[r]}</div><div class="value">${rows.filter((u) => u.role === r && u.status === "Active").length}</div><div class="hint">សកម្ម</div></div></div>`,
    ).join("");
    const list = rows.filter((u) => `${u.name} ${u.username} ${u.phone}`.toLowerCase().includes(q));
    el.querySelector("#list").innerHTML = table(
      [
        { label: "ឈ្មោះ", title: true, render: (u) => `<b>${esc(u.name)}</b>${u.id === ctx.user.id ? " " + badge("អ្នក", "brand") : ""}<span class="sub">${esc(u.username)}</span>` },
        { label: "តួនាទី", render: (u) => badge(ROLE_LABEL[u.role] || u.role, ROLE_TONE[u.role]) },
        { label: "ទូរស័ព្ទ", render: (u) => `<span class="num">${esc(u.phone || "–")}</span>` },
        { label: "ការលក់", cls: "right num", render: (u) => `${int(u.invoice_count)}${u.last_sale_at ? `<span class="sub">ចុងក្រោយ ${fmtDateTime(u.last_sale_at)}</span>` : ""}` },
        { label: "ស្ថានភាព", render: (u) => statusBadge(u.status) },
        {
          label: "",
          cls: "actions",
          render: (u) => `<button class="btn ghost sm icon" data-edit="${u.id}" aria-label="កែ"><i class="fas fa-pen"></i></button>
            ${u.id !== ctx.user.id ? `<button class="btn ghost sm icon" data-del="${u.id}" aria-label="លុប"><i class="fas fa-trash-can" style="color:var(--danger)"></i></button>` : ""}`,
        },
      ],
      list,
      { empty: "រកមិនឃើញបុគ្គលិក", emptyIcon: "fa-users" },
    );
  }

  async function load() {
    try {
      rows = await api("/employees");
      render();
    } catch (err) {
      el.querySelector("#list").innerHTML = errorState(err.message);
    }
  }

  function form(u = {}) {
    const isNew = !u.id;
    const self = u.id === ctx.user.id;
    openModal({
      title: isNew ? "បន្ថែមបុគ្គលិក" : "កែព័ត៌មានបុគ្គលិក",
      icon: "fa-user-pen",
      body: `<form id="userForm" class="form-grid" autocomplete="off">
        <div class="field span-2"><label>ឈ្មោះពេញ <span class="req">*</span></label><input class="input" name="name" required maxlength="255" value="${esc(u.name || "")}" /></div>
        <div class="field"><label>ឈ្មោះអ្នកប្រើ <span class="req">*</span></label><input class="input" name="username" required maxlength="100" pattern="@?[A-Za-z0-9._\\-]{3,100}" value="${esc(u.username || "")}" /><span class="help">អក្សរឡាតាំង លេខ . _ - (យ៉ាងតិច 3)</span></div>
        <div class="field"><label>លេខទូរស័ព្ទ <span class="req">*</span></label><input class="input" name="phone" type="tel" required maxlength="20" value="${esc(u.phone || "")}" /></div>
        <div class="field"><label>តួនាទី <span class="req">*</span></label><select class="select" name="role" ${self ? "disabled" : ""}>${ROLES.map((r) => `<option value="${r}" ${(u.role || "Cashier") === r ? "selected" : ""}>${ROLE_LABEL[r]} (${r})</option>`).join("")}</select></div>
        <div class="field"><label>ស្ថានភាព</label><select class="select" name="status" ${self ? "disabled" : ""}><option value="Active" ${u.status !== "Suspended" ? "selected" : ""}>សកម្ម</option><option value="Suspended" ${u.status === "Suspended" ? "selected" : ""}>ផ្អាក</option></select></div>
        <div class="field span-2"><label>${isNew ? `ពាក្យសម្ងាត់ <span class="req">*</span>` : "ពាក្យសម្ងាត់ថ្មី"}</label><input class="input" name="password" type="password" autocomplete="new-password" minlength="6" ${isNew ? "required" : ""} placeholder="${isNew ? "យ៉ាងហោចណាស់ 6 តួអក្សរ" : "ទុកទទេ ប្រសិនបើមិនប្តូរ"}" /></div>
        ${self ? `<p class="span-2 small muted">អ្នកមិនអាចប្តូរតួនាទី ឬផ្អាកគណនីខ្លួនឯងបានទេ។</p>` : ""}
        <button type="submit" hidden></button></form>`,
      foot: `<button class="btn secondary" data-close>បោះបង់</button><button class="btn" type="submit" form="userForm">រក្សាទុក</button>`,
      onSubmit: async (f, close) => {
        if (!f.reportValidity()) return;
        const v = formValues(f);
        if (self) Object.assign(v, { role: u.role, status: u.status });
        if (!v.password) delete v.password;
        const r = await api(isNew ? "/employees" : `/employees/${u.id}`, { method: isNew ? "POST" : "PUT", body: v });
        toast(r.message);
        close();
        load();
      },
    });
  }

  el.addEventListener("input", debounce((e) => {
    if (e.target.id === "q") {
      q = e.target.value.trim().toLowerCase();
      render();
    }
  }, 120));
  el.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const u = rows.find((x) => x.id === Number(b.dataset.edit || b.dataset.del));
    if (b.dataset.act === "add") form();
    else if (b.dataset.edit) form(u);
    else if (b.dataset.del && (await confirmDialog({ title: "លុបបុគ្គលិក", message: `លុបគណនី "${u.name}"? បុគ្គលិកដែលមានប្រវត្តិលក់ មិនអាចលុបបានទេ (សូមផ្អាកជំនួសវិញ)។`, ok: "លុប", danger: true }))) {
      try {
        toast((await api(`/employees/${u.id}`, { method: "DELETE" })).message);
        load();
      } catch (err) {
        toast(err.message, "err");
      }
    }
  });
  await load();
}
