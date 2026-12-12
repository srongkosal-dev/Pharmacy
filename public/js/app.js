// PharmaSys single-page app: login, role-based navigation and hash router.
import { api, session, setUnauthorizedHandler } from "./api.js";
import { esc, toast, openModal, formValues, ROLE_LABEL, fmtDateLong, today, errorState } from "./ui.js";

const ALL = ["Admin", "Manager", "Pharmacist", "Cashier"];
const SECTIONS = { main: "ទូទៅ", sales: "ការលក់", stock: "ស្តុកថ្នាំ", supply: "ការផ្គត់ផ្គង់", admin: "គ្រប់គ្រង" };

// Navigation and access per role. The server enforces the same rules on every API route.
const ROUTES = [
  { id: "dashboard", label: "ផ្ទាំងគ្រប់គ្រង", icon: "fa-chart-pie", roles: ALL, section: "main" },
  { id: "pos", label: "លក់ (POS)", icon: "fa-cash-register", roles: ["Admin", "Pharmacist", "Cashier"], section: "sales" },
  { id: "sales", label: "ប្រវត្តិលក់ / វិក្កយបត្រ", icon: "fa-receipt", roles: ALL, section: "sales" },
  { id: "prescriptions", label: "វេជ្ជបញ្ជា", icon: "fa-prescription", roles: ["Admin", "Pharmacist"], section: "sales" },
  { id: "medicines", label: "បញ្ជីថ្នាំ", icon: "fa-capsules", roles: ["Admin", "Manager", "Pharmacist"], section: "stock" },
  { id: "alerts", label: "ផុតកំណត់ & ស្តុកទាប", icon: "fa-bell", roles: ["Admin", "Manager", "Pharmacist"], section: "stock" },
  { id: "stock", label: "ចលនាស្តុក", icon: "fa-right-left", roles: ["Admin", "Manager", "Pharmacist"], section: "stock" },
  { id: "categories", label: "ប្រភេទថ្នាំ", icon: "fa-tags", roles: ["Admin", "Manager"], section: "stock" },
  { id: "purchases", label: "ការបញ្ជាទិញ / ទទួលស្តុក", icon: "fa-truck-ramp-box", roles: ["Admin", "Manager"], section: "supply" },
  { id: "suppliers", label: "អ្នកផ្គត់ផ្គង់", icon: "fa-truck", roles: ["Admin", "Manager"], section: "supply" },
  { id: "reports", label: "របាយការណ៍លក់", icon: "fa-chart-line", roles: ["Admin", "Manager"], section: "admin" },
  { id: "users", label: "បុគ្គលិក", icon: "fa-users", roles: ["Admin"], section: "admin" },
  { id: "settings", label: "ការកំណត់ហាង", icon: "fa-gear", roles: ["Admin"], section: "admin" },
];

const root = document.getElementById("root");
const ctx = {
  user: null,
  settings: { shop_name: "PharmaSys", exchange_rate: 4100, expiry_warning_days: 90 },
  can: (...roles) => roles.includes(ctx.user?.role),
  navigate: (id, params) => {
    const qs = params ? "?" + new URLSearchParams(params) : "";
    location.hash = `#/${id}${qs}`;
  },
  refreshAlerts: () => refreshAlertCount(),
  loadSettings: async () => {
    ctx.settings = await api("/settings");
    return ctx.settings;
  },
};
let cleanup = null;

setUnauthorizedHandler((message) => {
  if (!session.token) return;
  session.clear();
  ctx.user = null;
  renderLogin(message || "សម័យប្រើប្រាស់បានផុតកំណត់ សូមចូលម្តងទៀត");
});

// ── Login ───────────────────────────────────────────────────
function renderLogin(notice = "") {
  cleanup?.();
  cleanup = null;
  document.title = "ចូលប្រើ · PharmaSys";
  root.innerHTML = `
    <div class="login">
      <section class="login-hero" aria-hidden="true">
        <h2>ប្រព័ន្ធគ្រប់គ្រងឱសថស្ថាន</h2>
        <p>គ្រប់គ្រងស្តុកថ្នាំ ការលក់ វេជ្ជបញ្ជា និងរបាយការណ៍ ក្នុងកន្លែងតែមួយ សម្រាប់ឱសថស្ថាននៅកម្ពុជា។</p>
        <ul>
          <li><i class="fas fa-cash-register"></i> លក់រហ័សជាមួយបាកូដ និងបង្កាន់ដៃ ដុល្លារ/រៀល</li>
          <li><i class="fas fa-calendar-xmark"></i> ជូនដំណឹងថ្នាំជិតផុតកំណត់ និងស្តុកទាប</li>
          <li><i class="fas fa-truck-ramp-box"></i> បញ្ជាទិញ និងទទួលស្តុកពីអ្នកផ្គត់ផ្គង់</li>
          <li><i class="fas fa-chart-line"></i> របាយការណ៍លក់តាមកាលបរិច្ឆេទ</li>
        </ul>
      </section>
      <section class="login-panel">
        <form class="login-card" id="loginForm" novalidate>
          <div class="brand-mark"><span class="logo"><i class="fas fa-staff-snake"></i></span> PharmaSys</div>
          <h1>សូមស្វាគមន៍ 👋</h1>
          <p class="lead">ចូលគណនីរបស់អ្នក ដើម្បីបន្ត</p>
          ${notice ? `<div class="alert warn mb-16"><i class="fas fa-circle-info"></i><span>${esc(notice)}</span></div>` : ""}
          <div class="alert danger mb-16" id="loginError" hidden><i class="fas fa-circle-xmark"></i><span></span></div>
          <div class="field">
            <label for="username">ឈ្មោះអ្នកប្រើ</label>
            <div class="input-icon"><i class="fas fa-user"></i><input class="input" id="username" name="username" autocomplete="username" required autofocus /></div>
          </div>
          <div class="field">
            <label for="password">ពាក្យសម្ងាត់</label>
            <div class="input-icon"><i class="fas fa-lock"></i><input class="input" id="password" name="password" type="password" autocomplete="current-password" required />
              <button type="button" class="reveal" aria-label="បង្ហាញពាក្យសម្ងាត់"><i class="fas fa-eye"></i></button></div>
          </div>
          <button class="btn block lg" type="submit"><i class="fas fa-right-to-bracket"></i> ចូលប្រើ</button>
          <p class="small muted" style="margin-top:18px;text-align:center">តួនាទី៖ Admin · Manager · Pharmacist · Cashier</p>
        </form>
      </section>
    </div>`;
  const form = document.getElementById("loginForm");
  form.querySelector(".reveal").addEventListener("click", (e) => {
    const input = form.password;
    input.type = input.type === "password" ? "text" : "password";
    e.currentTarget.innerHTML = `<i class="fas ${input.type === "password" ? "fa-eye" : "fa-eye-slash"}"></i>`;
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = document.getElementById("loginError");
    const { username, password } = formValues(form);
    if (!username || !password) {
      err.hidden = false;
      err.querySelector("span").textContent = "សូមបញ្ចូលឈ្មោះអ្នកប្រើ និងពាក្យសម្ងាត់";
      return;
    }
    const btn = form.querySelector("[type=submit]");
    btn.disabled = true;
    btn.innerHTML = `<i class="fas fa-circle-notch spin"></i> កំពុងចូល...`;
    try {
      const res = await api("/login", { method: "POST", body: { username, password } });
      session.save(res.token, res.user);
      await startApp(res.user);
      if (!location.hash || location.hash === "#/") ctx.navigate("dashboard");
    } catch (ex) {
      err.hidden = false;
      err.querySelector("span").textContent = ex.message;
      btn.disabled = false;
      btn.innerHTML = `<i class="fas fa-right-to-bracket"></i> ចូលប្រើ`;
    }
  });
}

// ── Shell ───────────────────────────────────────────────────
async function startApp(user) {
  ctx.user = user;
  try {
    await ctx.loadSettings();
  } catch {
    /* defaults are fine if settings fail to load */
  }
  const routes = ROUTES.filter((r) => r.roles.includes(user.role));
  let nav = "";
  let section = "";
  for (const r of routes) {
    if (r.section !== section) {
      section = r.section;
      nav += `<div class="nav-section">${SECTIONS[section]}</div>`;
    }
    nav += `<a class="nav-link" href="#/${r.id}" data-route="${r.id}"><i class="fas ${r.icon}"></i><span>${esc(r.label)}</span>${r.id === "alerts" ? '<span class="count" id="alertCount" hidden></span>' : ""}</a>`;
  }
  const initials = (user.name || user.username).replace(/^@/, "").trim().slice(0, 2).toUpperCase();
  root.innerHTML = `
    <div class="shell" id="shell">
      <aside class="sidebar" aria-label="ម៉ឺនុយ">
        <div class="brand-mark"><span class="logo"><i class="fas fa-staff-snake"></i></span> PharmaSys</div>
        <nav>${nav}</nav>
        <div class="sidebar-foot">
          <div class="user-chip"><div class="avatar">${esc(initials)}</div>
            <div class="who"><b>${esc(user.name || user.username)}</b><span>${esc(ROLE_LABEL[user.role] || user.role)}</span></div></div>
          <a class="nav-link" href="#" data-action="password"><i class="fas fa-key"></i><span>ប្តូរពាក្យសម្ងាត់</span></a>
          <a class="nav-link" href="#" data-action="logout"><i class="fas fa-right-from-bracket"></i><span>ចាកចេញ</span></a>
        </div>
      </aside>
      <div class="scrim" data-action="close-nav"></div>
      <div class="main">
        <header class="topbar">
          <button class="btn ghost icon menu-btn" data-action="open-nav" aria-label="បើកម៉ឺនុយ"><i class="fas fa-bars"></i></button>
          <div><h1 id="pageTitle">PharmaSys</h1><div class="sub">${esc(ctx.settings.shop_name)} · ${fmtDateLong(today())}</div></div>
          <div class="spacer"></div>
          <span class="role-pill"><i class="fas fa-user-shield"></i> ${esc(ROLE_LABEL[user.role] || user.role)}</span>
        </header>
        <main class="content" id="content" tabindex="-1"></main>
      </div>
    </div>`;

  const shell = document.getElementById("shell");
  shell.addEventListener("click", (e) => {
    const a = e.target.closest("[data-action]");
    if (e.target.closest(".nav-link[data-route]")) shell.classList.remove("nav-open");
    if (!a) return;
    const act = a.dataset.action;
    if (act === "open-nav") shell.classList.add("nav-open");
    else if (act === "close-nav") shell.classList.remove("nav-open");
    else if (act === "logout") {
      e.preventDefault();
      logout();
    } else if (act === "password") {
      e.preventDefault();
      shell.classList.remove("nav-open");
      changePasswordDialog();
    }
  });
  refreshAlertCount();
  route();
}

function logout() {
  session.clear();
  ctx.user = null;
  location.hash = "";
  renderLogin();
}

async function refreshAlertCount() {
  const el = document.getElementById("alertCount");
  if (!el) return;
  try {
    const a = await api("/medicines/alerts");
    const n = a.expired.filter((m) => m.qty > 0).length + a.expiring.length + a.low_stock.length;
    el.textContent = n > 99 ? "99+" : n;
    el.hidden = n === 0;
  } catch {
    el.hidden = true;
  }
}

function changePasswordDialog() {
  openModal({
    title: "ប្តូរពាក្យសម្ងាត់",
    icon: "fa-key",
    size: "sm",
    body: `<form id="pwForm">
      <div class="field"><label>ពាក្យសម្ងាត់បច្ចុប្បន្ន</label><input class="input" type="password" name="current_password" autocomplete="current-password" required /></div>
      <div class="field"><label>ពាក្យសម្ងាត់ថ្មី</label><input class="input" type="password" name="new_password" autocomplete="new-password" minlength="6" required /><span class="help">យ៉ាងហោចណាស់ 6 តួអក្សរ</span></div>
      <div class="field"><label>បញ្ជាក់ពាក្យសម្ងាត់ថ្មី</label><input class="input" type="password" name="confirm" autocomplete="new-password" required /></div>
      <button type="submit" hidden></button></form>`,
    foot: `<button class="btn secondary" data-close>បោះបង់</button><button class="btn" type="submit" form="pwForm">រក្សាទុក</button>`,
    onSubmit: async (form, close) => {
      const v = formValues(form);
      if (v.new_password !== v.confirm) throw new Error("ពាក្យសម្ងាត់ថ្មីទាំងពីរមិនដូចគ្នា");
      const r = await api("/me/password", { method: "POST", body: v });
      toast(r.message);
      close();
    },
  });
}

// ── Router ──────────────────────────────────────────────────
const pageCache = {};
async function route() {
  if (!ctx.user) return;
  const [path, qs] = location.hash.replace(/^#\/?/, "").split("?");
  const allowed = ROUTES.filter((r) => r.roles.includes(ctx.user.role));
  const r = allowed.find((x) => x.id === path);
  if (!r) {
    if (path && ROUTES.some((x) => x.id === path)) toast("អ្នកមិនមានសិទ្ធិចូលទំព័រនោះទេ", "warn");
    return ctx.navigate("dashboard");
  }
  document.querySelectorAll(".nav-link[data-route]").forEach((a) => a.classList.toggle("active", a.dataset.route === r.id));
  document.getElementById("pageTitle").textContent = r.label;
  document.title = `${r.label} · PharmaSys`;

  cleanup?.();
  cleanup = null;
  const old = document.getElementById("content");
  const content = old.cloneNode(false); // fresh element drops the previous page's listeners
  old.replaceWith(content);
  content.addEventListener("click", (e) => {
    if (e.target.closest('[data-action="retry"]')) route();
  });
  window.scrollTo(0, 0);
  try {
    pageCache[r.id] ||= await import(`./pages/${r.id}.js`);
    cleanup = (await pageCache[r.id].default(content, ctx, new URLSearchParams(qs || ""))) || null;
  } catch (err) {
    console.error(err);
    content.innerHTML = `<div class="card">${errorState(err.message)}</div>`;
  }
}
window.addEventListener("hashchange", route);

// ── Boot ────────────────────────────────────────────────────
(async function boot() {
  if (!session.token) return renderLogin();
  try {
    const { user } = await api("/me");
    session.save(session.token, user);
    await startApp(user);
  } catch (err) {
    if (err.status === 401) return; // handler already showed the login screen
    session.clear();
    renderLogin(err.message);
  }
})();
