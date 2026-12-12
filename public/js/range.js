// Date-range filter: preset buttons + custom from/to inputs, in one row.
import { today, esc } from "./ui.js";

const monthStart = () => today().slice(0, 8) + "01";
export const PRESETS = [
  { id: "today", label: "ថ្ងៃនេះ", range: () => [today(), today()] },
  { id: "7", label: "7 ថ្ងៃ", range: () => [today(-6), today()] },
  { id: "30", label: "30 ថ្ងៃ", range: () => [today(-29), today()] },
  { id: "month", label: "ខែនេះ", range: () => [monthStart(), today()] },
  { id: "90", label: "90 ថ្ងៃ", range: () => [today(-89), today()] },
];

export function rangeHtml(from, to) {
  const active = PRESETS.find((p) => {
    const [f, t] = p.range();
    return f === from && t === to;
  });
  return `<div class="seg" data-range-presets>${PRESETS.map((p) => `<button type="button" data-preset="${p.id}" class="${active?.id === p.id ? "active" : ""}">${esc(p.label)}</button>`).join("")}</div>
    <input class="input sm" type="date" data-range="from" value="${from}" aria-label="ពីថ្ងៃ" style="width:auto" />
    <span class="muted">ដល់</span>
    <input class="input sm" type="date" data-range="to" value="${to}" aria-label="ដល់ថ្ងៃ" style="width:auto" />`;
}

/** Wires preset buttons and date inputs inside `root`; calls onChange(from, to). */
export function bindRange(root, onChange) {
  root.addEventListener("click", (e) => {
    const b = e.target.closest("[data-preset]");
    if (!b) return;
    const [f, t] = PRESETS.find((p) => p.id === b.dataset.preset).range();
    onChange(f, t);
  });
  root.addEventListener("change", (e) => {
    if (!e.target.dataset.range) return;
    const f = root.querySelector('[data-range="from"]').value;
    const t = root.querySelector('[data-range="to"]').value;
    if (f && t && f <= t) onChange(f, t);
  });
}
