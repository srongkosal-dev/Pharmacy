// Medicine categories (Admin / Manager).
import { api } from "../api.js";
import { esc, int, table, errorState, loadingRows, toast, openModal, confirmDialog, formValues } from "../ui.js";

export default async function categories(el) {
  let rows = [];
  el.innerHTML = `<div class="toolbar"><p class="muted grow">ប្រភេទជួយឱ្យរកថ្នាំបានលឿននៅទំព័រលក់ និងក្នុងរបាយការណ៍។</p>
    <div class="right"><button class="btn" data-act="add"><i class="fas fa-plus"></i> បន្ថែមប្រភេទ</button></div></div>
    <div class="card" id="list">${loadingRows(5)}</div>`;

  async function load() {
    try {
      rows = await api("/categories");
      el.querySelector("#list").innerHTML = table(
        [
          { label: "ឈ្មោះប្រភេទ", title: true, render: (c) => `<b>${esc(c.name)}</b>${c.description ? `<span class="sub">${esc(c.description)}</span>` : ""}` },
          { label: "ចំនួនថ្នាំ", cls: "right num", render: (c) => int(c.medicine_count) },
          {
            label: "",
            cls: "actions",
            render: (c) => `<a class="btn ghost sm" href="#/medicines">មើលថ្នាំ</a>
              <button class="btn ghost sm icon" data-edit="${c.id}" aria-label="កែ"><i class="fas fa-pen"></i></button>
              <button class="btn ghost sm icon" data-del="${c.id}" aria-label="លុប"><i class="fas fa-trash-can" style="color:var(--danger)"></i></button>`,
          },
        ],
        rows,
        { empty: "មិនទាន់មានប្រភេទ", emptyIcon: "fa-tags" },
      );
    } catch (err) {
      el.querySelector("#list").innerHTML = errorState(err.message);
    }
  }

  function form(c = {}) {
    openModal({
      title: c.id ? "កែប្រភេទ" : "បន្ថែមប្រភេទ",
      icon: "fa-tags",
      size: "sm",
      body: `<form id="catForm">
        <div class="field"><label>ឈ្មោះ <span class="req">*</span></label><input class="input" name="name" required maxlength="100" value="${esc(c.name || "")}" /></div>
        <div class="field"><label>ការពិពណ៌នា</label><input class="input" name="description" maxlength="255" value="${esc(c.description || "")}" /></div>
        <button type="submit" hidden></button></form>`,
      foot: `<button class="btn secondary" data-close>បោះបង់</button><button class="btn" type="submit" form="catForm">រក្សាទុក</button>`,
      onSubmit: async (f, close) => {
        if (!f.reportValidity()) return;
        const r = await api(c.id ? `/categories/${c.id}` : "/categories", { method: c.id ? "PUT" : "POST", body: formValues(f) });
        toast(r.message);
        close();
        load();
      },
    });
  }

  el.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const c = rows.find((x) => x.id === Number(b.dataset.edit || b.dataset.del));
    if (b.dataset.act === "add") form();
    else if (b.dataset.edit) form(c);
    else if (b.dataset.del && (await confirmDialog({ title: "លុបប្រភេទ", message: `លុប "${c.name}"?`, ok: "លុប", danger: true }))) {
      try {
        toast((await api(`/categories/${c.id}`, { method: "DELETE" })).message);
        load();
      } catch (err) {
        toast(err.message, "err");
      }
    }
  });
  await load();
}
