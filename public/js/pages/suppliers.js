// Suppliers (Admin / Manager).
import { api } from "../api.js";
import { esc, usd, int, table, errorState, loadingRows, toast, openModal, confirmDialog, formValues, debounce } from "../ui.js";

export default async function suppliers(el) {
  let rows = [];
  let q = "";
  el.innerHTML = `<div class="toolbar"><div class="search grow"><i class="fas fa-magnifying-glass"></i><input class="input" id="q" placeholder="ស្វែងរកអ្នកផ្គត់ផ្គង់..." /></div>
    <div class="right"><button class="btn" data-act="add"><i class="fas fa-plus"></i> បន្ថែមអ្នកផ្គត់ផ្គង់</button></div></div>
    <div class="card" id="list">${loadingRows(5)}</div>`;

  function render() {
    const list = rows.filter((s) => [s.name, s.contact, s.phone, s.email].join(" ").toLowerCase().includes(q));
    el.querySelector("#list").innerHTML = table(
      [
        { label: "ក្រុមហ៊ុន", title: true, render: (s) => `<b>${esc(s.name)}</b>${s.address ? `<span class="sub"><i class="fas fa-location-dot"></i> ${esc(s.address)}</span>` : ""}` },
        { label: "អ្នកទំនាក់ទំនង", render: (s) => esc(s.contact || "–") },
        { label: "ទូរស័ព្ទ", render: (s) => (s.phone ? `<a href="tel:${esc(s.phone)}" class="num">${esc(s.phone)}</a>` : "–") },
        { label: "អ៊ីមែល", render: (s) => (s.email ? `<a href="mailto:${esc(s.email)}">${esc(s.email)}</a>` : "–") },
        { label: "ការបញ្ជាទិញ", cls: "right num", render: (s) => `${int(s.order_count)}<span class="sub">${usd(s.received_total)} បានទទួល</span>` },
        {
          label: "",
          cls: "actions",
          render: (s) => `<button class="btn ghost sm icon" data-edit="${s.id}" aria-label="កែ"><i class="fas fa-pen"></i></button>
            <button class="btn ghost sm icon" data-del="${s.id}" aria-label="លុប"><i class="fas fa-trash-can" style="color:var(--danger)"></i></button>`,
        },
      ],
      list,
      { empty: q ? "រកមិនឃើញ" : "មិនទាន់មានអ្នកផ្គត់ផ្គង់", emptyIcon: "fa-truck" },
    );
  }

  async function load() {
    try {
      rows = await api("/suppliers");
      render();
    } catch (err) {
      el.querySelector("#list").innerHTML = errorState(err.message);
    }
  }

  function form(s = {}) {
    openModal({
      title: s.id ? "កែអ្នកផ្គត់ផ្គង់" : "បន្ថែមអ្នកផ្គត់ផ្គង់",
      icon: "fa-truck",
      body: `<form id="supForm" class="form-grid">
        <div class="field span-2"><label>ឈ្មោះក្រុមហ៊ុន <span class="req">*</span></label><input class="input" name="name" required maxlength="100" value="${esc(s.name || "")}" /></div>
        <div class="field"><label>អ្នកទំនាក់ទំនង</label><input class="input" name="contact" maxlength="100" value="${esc(s.contact || "")}" /></div>
        <div class="field"><label>ទូរស័ព្ទ</label><input class="input" name="phone" type="tel" maxlength="20" value="${esc(s.phone || "")}" /></div>
        <div class="field span-2"><label>អ៊ីមែល</label><input class="input" name="email" type="email" maxlength="100" value="${esc(s.email || "")}" /></div>
        <div class="field span-2"><label>អាសយដ្ឋាន</label><input class="input" name="address" maxlength="255" value="${esc(s.address || "")}" /></div>
        <button type="submit" hidden></button></form>`,
      foot: `<button class="btn secondary" data-close>បោះបង់</button><button class="btn" type="submit" form="supForm">រក្សាទុក</button>`,
      onSubmit: async (f, close) => {
        if (!f.reportValidity()) return;
        const r = await api(s.id ? `/suppliers/${s.id}` : "/suppliers", { method: s.id ? "PUT" : "POST", body: formValues(f) });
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
    const s = rows.find((x) => x.id === Number(b.dataset.edit || b.dataset.del));
    if (b.dataset.act === "add") form();
    else if (b.dataset.edit) form(s);
    else if (b.dataset.del && (await confirmDialog({ title: "លុបអ្នកផ្គត់ផ្គង់", message: `លុប "${s.name}"?`, ok: "លុប", danger: true }))) {
      try {
        toast((await api(`/suppliers/${s.id}`, { method: "DELETE" })).message);
        load();
      } catch (err) {
        toast(err.message, "err");
      }
    }
  });
  await load();
}
