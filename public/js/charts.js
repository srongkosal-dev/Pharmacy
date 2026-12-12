// Chart.js helpers with one consistent, quiet style (thin bars, hairline grid, hover tooltips).
import { esc } from "./ui.js";

const BRAND = "#0d9488";
const GRID = "#eef2f4";
const INK3 = "#64748b";

function ready(container) {
  if (window.Chart) {
    const C = window.Chart;
    C.defaults.font.family = '"Kantumruy Pro", system-ui, sans-serif';
    C.defaults.font.size = 12;
    C.defaults.color = INK3;
    return true;
  }
  container.innerHTML = `<div class="state small">មិនអាចផ្ទុកក្រាហ្វបានទេ (គ្មានអ៊ីនធឺណិត) — សូមមើលតារាងខាងក្រោម</div>`;
  return false;
}

/**
 * Single-series bar chart. One series → one color, no legend; the title says what is plotted.
 * opts: { labels, values, format(v) → string, horizontal, tooltipLabel(i) }
 */
export function barChart(container, { labels, values, format = String, horizontal = false, tooltipTitle }) {
  if (!ready(container)) return null;
  container.innerHTML = `<canvas role="img" aria-label="${esc(container.dataset.label || "ក្រាហ្វ")}"></canvas>`;
  const valueAxis = {
    beginAtZero: true,
    grid: { color: GRID, drawTicks: false },
    border: { display: false },
    ticks: { padding: 8, maxTicksLimit: 6, callback: (v) => format(v) },
  };
  const catAxis = { grid: { display: false }, border: { color: "#e2e8f0" }, ticks: { padding: 6, autoSkip: true, maxRotation: 0 } };
  return new window.Chart(container.querySelector("canvas"), {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          data: values,
          backgroundColor: BRAND,
          hoverBackgroundColor: "#0f766e",
          borderRadius: { topLeft: 4, topRight: 4, bottomLeft: 4, bottomRight: 4 },
          borderSkipped: "start",
          maxBarThickness: 24,
          categoryPercentage: 0.7,
        },
      ],
    },
    options: {
      indexAxis: horizontal ? "y" : "x",
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 350 },
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: "#0f172a",
          padding: 10,
          cornerRadius: 8,
          displayColors: false,
          callbacks: {
            title: (items) => (tooltipTitle ? tooltipTitle(items[0].dataIndex) : items[0].label),
            label: (item) => format(item.raw),
          },
        },
      },
      scales: horizontal ? { x: valueAxis, y: catAxis } : { x: catAxis, y: valueAxis },
    },
  });
}
