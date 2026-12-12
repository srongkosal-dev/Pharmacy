// Shared UI helpers: formatting, escaping, toasts, modals, tables and page states.

/** Escapes text for safe insertion into HTML. Use for every value that comes from data. */
export const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// ── Formatting ──────────────────────────────────────────────
const usdFmt = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const intFmt = new Intl.NumberFormat("en-US");
export const usd = (n) => usdFmt.format(Number(n) || 0);
export const int = (n) => intFmt.format(Number(n) || 0);
/** Riel amount, rounded to the nearest 100៛ as cash is handled in Cambodia. */
export const toKhr = (usdAmount, rate) => Math.round(((Number(usdAmount) || 0) * rate) / 100) * 100;
export const khr = (usdAmount, rate) => `${intFmt.format(toKhr(usdAmount, rate))}៛`;
export const khrRaw = (riel) => `${intFmt.format(Math.round(Number(riel) || 0))}៛`;

const KM_MONTHS = ["មករា", "កុម្ភៈ", "មីនា", "មេសា", "ឧសភា", "មិថុនា", "កក្កដា", "សីហា", "កញ្ញា", "តុលា", "វិច្ឆិកា", "ធ្នូ"];
/** "2026-12-12" or Date → "12/12/2026" (date-only values are read as-is, no timezone shift). */
export function fmtDate(v) {
  if (!v) return "–";
  const s = typeof v === "string" ? v : new Date(v).toISOString();
  const [y, m, d] = s.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}
export function fmtDateLong(v) {
  if (!v) return "–";
  const [y, m, d] = String(v).slice(0, 10).split("-");
  return `${Number(d)} ${KM_MONTHS[Number(m) - 1]} ${y}`;
}
export function fmtDateTime(v) {
  if (!v) return "–";
  const d = new Date(v);
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
export const shortDay = (ymd) => {
  const [, m, d] = ymd.split("-");
  return `${Number(d)}/${Number(m)}`;
};
/** Today's date in local time as YYYY-MM-DD. */
export const today = (offsetDays = 0) => {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
export const daysText = (n) => (n < 0 ? `ផុត ${-n} ថ្ងៃមុន` : n === 0 ? "ផុតថ្ងៃនេះ" : `នៅសល់ ${n} ថ្ងៃ`);

export const ROLE_LABEL = { Admin: "អ្នកគ្រប់គ្រងប្រព័ន្ធ", Manager: "អ្នកគ្រប់គ្រង", Pharmacist: "ឱសថការី", Cashier: "អ្នកគិតលុយ" };
export const PAY_LABEL = { Cash: "សាច់ប្រាក់", KHQR: "KHQR", Card: "កាត" };

// ── Badges ──────────────────────────────────────────────────
export const badge = (text, tone = "") => `<span class="badge ${tone}">${esc(text)}</span>`;
export function stockBadge(m) {
  if (m.qty === 0) return badge("អស់ស្តុក", "danger");
  if (m.qty <= m.reorder_level) return badge("ស្តុកទាប", "warn");
  return badge("មានស្តុក", "ok");
}
export function expiryBadge(m, warnDays = 90) {
  if (m.days_left < 0) return badge("ផុតកំណត់", "danger");
  if (m.days_left <= 30) return badge(daysText(m.days_left), "danger");
  if (m.days_left <= warnDays) return badge(daysText(m.days_left), "warn");
  return "";
}
const STATUS = {
  Pending: ["កំពុងរង់ចាំ", "warn"],
  Approved: ["បានអនុម័ត", "info"],
  Received: ["បានទទួល", "ok"],
  Cancelled: ["បានបោះបង់", ""],
  Dispensed: ["បានចែកថ្នាំ", "ok"],
  Active: ["សកម្ម", "ok"],
  Suspended: ["ផ្អាក", "danger"],
};
export const statusBadge = (s) => badge(STATUS[s]?.[0] || s, STATUS[s]?.[1] || "");

// ── Page states ─────────────────────────────────────────────
export const loadingRows = (n = 5) =>
  `<div aria-busy="true" aria-label="កំពុងផ្ទុក">${Array.from({ length: n }, (_, i) => `<div class="skeleton skel-row" style="width:${92 - (i % 3) * 14}%"></div>`).join("")}</div>`;
export const emptyState = (text, icon = "fa-box-open", sub = "") =>
  `<div class="state"><div class="state-ico"><i class="fas ${icon}"></i></div><b>${esc(text)}</b>${sub ? `<span class="small">${esc(sub)}</span>` : ""}</div>`;
export const errorState = (message) =>
  `<div class="state error"><div class="state-ico"><i class="fas fa-triangle-exclamation"></i></div><b>មិនអាចផ្ទុកទិន្នន័យបានទេ</b><span class="small">${esc(message)}</span><br /><button class="btn secondary sm" data-action="retry"><i class="fas fa-rotate-right"></i> ព្យាយាមម្តងទៀត</button></div>`;

/**
 * Builds a responsive table. columns: [{ label, render(row) → html, cls, title }]
 * Cells are already-escaped HTML returned by render().
 */
export function table(columns, rows, { empty = "គ្មានទិន្នន័យ", emptyIcon, footer = "", foot = "", stack = true } = {}) {
  if (!rows.length) return emptyState(empty, emptyIcon);
  const head = columns.map((c) => `<th class="${c.cls || ""}">${esc(c.label)}</th>`).join("");
  const body = rows
    .map(
      (r) =>
        `<tr>${columns
          .map((c) => `<td class="${c.cls || ""}${c.title ? " title-cell" : ""}" data-label="${esc(c.label)}">${c.render(r)}</td>`)
          .join("")}</tr>`,
    )
    .join("");
  return `<div class="table-wrap"><table class="table${stack ? " stack-sm" : ""}"><thead><tr>${head}</tr></thead><tbody>${body}</tbody>${foot}</table></div>${footer ? `<div class="table-footer">${footer}</div>` : ""}`;
}

// ── Toasts ──────────────────────────────────────────────────
export function toast(message, type = "ok") {
  const icon = { ok: "fa-circle-check", err: "fa-circle-xmark", warn: "fa-triangle-exclamation" }[type] || "fa-circle-info";
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.innerHTML = `<i class="fas ${icon}"></i><span>${esc(message)}</span>`;
  document.getElementById("toasts").append(el);
  setTimeout(() => el.remove(), type === "err" ? 5000 : 3000);
}

// ── Modals ──────────────────────────────────────────────────
/**
 * Opens a modal. body/foot are HTML strings. Returns { el, close }.
 * onSubmit(form, close) is called when a <form> inside the modal is submitted.
 */
export function openModal({ title, icon = "", body = "", foot = "", size = "", onSubmit, onClose } = {}) {
  const prevFocus = document.activeElement;
  const wrap = document.createElement("div");
  wrap.className = "modal-backdrop";
  wrap.innerHTML = `
    <div class="modal ${size}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="modal-head">${icon ? `<i class="fas ${icon}" style="color:var(--brand-600)"></i>` : ""}<h3>${esc(title)}</h3>
        <button type="button" class="btn ghost icon sm x" data-close aria-label="បិទ"><i class="fas fa-xmark"></i></button></div>
      <div class="modal-body">${body}</div>
      ${foot ? `<div class="modal-foot">${foot}</div>` : ""}
    </div>`;
  const close = () => {
    wrap.remove();
    document.removeEventListener("keydown", onKey);
    onClose?.();
    prevFocus?.focus?.();
  };
  const onKey = (e) => {
    if (e.key === "Escape") close();
  };
  wrap.addEventListener("mousedown", (e) => {
    if (e.target === wrap) close();
  });
  wrap.addEventListener("click", (e) => {
    if (e.target.closest("[data-close]")) close();
  });
  document.addEventListener("keydown", onKey);
  document.body.append(wrap);
  const form = wrap.querySelector("form");
  if (form && onSubmit) {
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = wrap.querySelector('[type="submit"]');
      await withBusy(btn, () => onSubmit(form, close));
    });
  }
  const first = wrap.querySelector("input:not([type=hidden]):not([readonly]), select, textarea");
  (first || wrap.querySelector(".modal")).focus?.();
  return { el: wrap, close };
}

/** Promise-based confirm dialog. */
export function confirmDialog({ title = "បញ្ជាក់", message, ok = "យល់ព្រម", danger = false }) {
  return new Promise((resolve) => {
    let done = false;
    const m = openModal({
      title,
      size: "sm",
      body: `<p>${esc(message)}</p>`,
      foot: `<button class="btn secondary" data-close>បោះបង់</button><button class="btn ${danger ? "danger" : ""}" data-ok>${esc(ok)}</button>`,
      onClose: () => !done && resolve(false),
    });
    m.el.querySelector("[data-ok]").addEventListener("click", () => {
      done = true;
      m.close();
      resolve(true);
    });
    m.el.querySelector("[data-ok]").focus();
  });
}

/** Disables a button and shows a spinner while fn runs. Errors become toasts. */
export async function withBusy(btn, fn) {
  const html = btn?.innerHTML;
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<i class="fas fa-circle-notch spin"></i> កំពុងដំណើរការ...`;
  }
  try {
    return await fn();
  } catch (err) {
    toast(err.message, "err");
  } finally {
    if (btn && btn.isConnected) {
      btn.disabled = false;
      btn.innerHTML = html;
    }
  }
}

/** Reads a form into a plain object (trimmed strings). */
export const formValues = (form) => Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, typeof v === "string" ? v.trim() : v]));

export const debounce = (fn, ms = 200) => {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
};

/** Downloads rows as a UTF-8 CSV file (with BOM so Excel shows Khmer correctly). */
export function downloadCsv(filename, header, rows) {
  const cell = (v) => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Options HTML for a <select>. */
export const options = (items, value, { valueKey = "id", labelKey = "name", placeholder } = {}) =>
  (placeholder !== undefined ? `<option value="">${esc(placeholder)}</option>` : "") +
  items.map((i) => `<option value="${esc(i[valueKey])}" ${String(i[valueKey]) === String(value ?? "") ? "selected" : ""}>${esc(i[labelKey])}</option>`).join("");
