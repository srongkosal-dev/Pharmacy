// Point of sale: search / barcode scan, cart, discount, USD+KHR cash payment, receipt.
import { api } from "../api.js";
import { esc, usd, khr, toKhr, int, toast, errorState, emptyState, loadingRows, withBusy, PAY_LABEL } from "../ui.js";
import { showReceipt } from "../receipt.js";

// Kept at module level so the cart survives switching pages.
const state = { cart: [], method: "Cash", discount: 0, paidUsd: "", paidKhr: "", category: "" };

export default async function pos(el, ctx) {
  const rate = ctx.settings.exchange_rate;
  let meds = [];
  let categories = [];

  el.innerHTML = `
    <div class="pos">
      <section>
        <div class="search"><i class="fas fa-barcode"></i>
          <input class="input" id="posSearch" placeholder="ស្កេនបាកូដ ឬវាយឈ្មោះថ្នាំ..." autocomplete="off" aria-label="ស្វែងរកថ្នាំ ឬស្កេនបាកូដ" /></div>
        <div class="scan-hint">ចុច <span class="kbd">Enter</span> ដើម្បីបន្ថែមថ្នាំដែលត្រូវនឹងបាកូដ ឬលទ្ធផលតែមួយ · <span class="kbd">F9</span> គិតលុយ</div>
        <div class="chips" id="chips"></div>
        <div id="products">${loadingRows(6)}</div>
      </section>
      <aside class="card cart" id="cart" aria-label="កន្ត្រក"></aside>
    </div>
    <div class="mobile-cart-bar" id="mobileBar">
      <i class="fas fa-basket-shopping"></i><div class="grow"><b id="mbTotal">$0.00</b> <span class="small" id="mbCount"></span></div>
      <button class="btn sm" data-act="to-cart">មើលកន្ត្រក</button>
    </div>`;

  const $ = (s) => el.querySelector(s);
  const search = $("#posSearch");

  async function load() {
    try {
      [meds, categories] = await Promise.all([api("/medicines"), api("/categories")]);
      // refresh prices/stock of items already in the cart
      state.cart = state.cart
        .map((c) => {
          const m = meds.find((x) => x.id === c.id);
          return m && m.days_left >= 0 && m.qty > 0 ? { ...c, name: m.name, price: m.price, stock: m.qty, qty: Math.min(c.qty, m.qty) } : null;
        })
        .filter(Boolean);
      renderChips();
      renderProducts();
      renderCart();
    } catch (err) {
      $("#products").innerHTML = `<div class="card">${errorState(err.message)}</div>`;
    }
  }

  function renderChips() {
    const used = categories.filter((c) => meds.some((m) => m.category_id === c.id));
    $("#chips").innerHTML = [{ id: "", name: "ទាំងអស់" }, ...used]
      .map((c) => `<button class="chip ${String(state.category) === String(c.id) ? "active" : ""}" data-cat="${c.id}">${esc(c.name)}</button>`)
      .join("");
  }

  function filtered() {
    const q = search.value.trim().toLowerCase();
    return meds.filter(
      (m) =>
        (!state.category || m.category_id === Number(state.category)) &&
        (!q || m.name.toLowerCase().includes(q) || (m.barcode || "").toLowerCase().includes(q)),
    );
  }

  function renderProducts() {
    const list = filtered();
    if (!list.length) {
      $("#products").innerHTML = `<div class="card">${emptyState("រកមិនឃើញថ្នាំ", "fa-magnifying-glass", "សាកល្បងពាក្យផ្សេង ឬជ្រើសប្រភេទ \"ទាំងអស់\"")}</div>`;
      return;
    }
    $("#products").innerHTML = `<div class="products">${list
      .slice(0, 120)
      .map((m) => {
        const expired = m.days_left < 0;
        const disabled = expired || m.qty === 0;
        const tag = expired
          ? `<span class="badge danger">ផុតកំណត់</span>`
          : m.qty === 0
            ? `<span class="badge danger">អស់ស្តុក</span>`
            : m.qty <= m.reorder_level
              ? `<span class="badge warn num">${int(m.qty)}</span>`
              : `<span class="badge num">${int(m.qty)}</span>`;
        return `<button class="product" data-add="${m.id}" ${disabled ? "disabled" : ""} title="${esc(m.name)}">
          <span class="pname">${esc(m.name)}</span>
          <span class="pcat">${esc(m.category_name || "មិនបានកំណត់ប្រភេទ")}${m.unit ? ` · ${esc(m.unit)}` : ""}</span>
          <span class="pfoot"><span class="price">${usd(m.price)}</span>${tag}</span>
        </button>`;
      })
      .join("")}</div>${list.length > 120 ? `<p class="small muted" style="margin-top:10px">បង្ហាញ 120 ក្នុងចំណោម ${list.length} — សូមស្វែងរកឱ្យចំជាងនេះ</p>` : ""}`;
  }

  function addToCart(m, qty = 1) {
    if (m.days_left < 0) return toast(`"${m.name}" ផុតកំណត់ហើយ មិនអាចលក់បានទេ`, "err");
    const line = state.cart.find((c) => c.id === m.id);
    const next = (line?.qty || 0) + qty;
    if (next > m.qty) return toast(`ស្តុក "${m.name}" នៅសល់តែ ${m.qty}`, "warn");
    if (line) line.qty = next;
    else state.cart.push({ id: m.id, name: m.name, price: m.price, qty, stock: m.qty, unit: m.unit });
    renderCart();
  }

  const totals = () => {
    const subtotal = Math.round(state.cart.reduce((s, c) => s + c.price * c.qty, 0) * 100) / 100;
    const discount = Math.min(Math.max(0, Number(state.discount) || 0), subtotal);
    const total = Math.round((subtotal - discount) * 100) / 100;
    const received = (Number(state.paidUsd) || 0) + (Number(state.paidKhr) || 0) / rate;
    return { subtotal, discount, total, received: Math.round(received * 100) / 100 };
  };

  function renderCart() {
    const t = totals();
    const count = state.cart.reduce((s, c) => s + c.qty, 0);
    const cash = state.method === "Cash";
    const change = t.received - t.total;
    $("#mbTotal").textContent = usd(t.total);
    $("#mbCount").textContent = count ? `· ${count} មុខ` : "";
    $("#mobileBar").hidden = !count;

    $("#cart").innerHTML = `
      <div class="card-head"><h3><i class="fas fa-basket-shopping"></i> កន្ត្រក ${count ? `<span class="badge brand num">${count}</span>` : ""}</h3>
        ${state.cart.length ? `<div class="actions"><button class="btn ghost sm" data-act="clear"><i class="fas fa-trash-can"></i> សម្អាត</button></div>` : ""}</div>
      <div class="cart-items">${
        state.cart.length
          ? state.cart
              .map(
                (c, i) => `<div class="cart-line">
                  <div><div class="lname">${esc(c.name)}</div><div class="lsub">${usd(c.price)} ${c.unit ? `/ ${esc(c.unit)}` : ""} · ស្តុក ${int(c.stock)}</div></div>
                  <div class="ltotal">${usd(c.price * c.qty)}</div>
                  <div class="qty"><button data-dec="${i}" aria-label="បន្ថយ">−</button><input type="number" min="1" max="${c.stock}" value="${c.qty}" data-qty="${i}" aria-label="បរិមាណ" /><button data-inc="${i}" aria-label="បន្ថែម">+</button></div>
                  <div class="text-right"><button class="btn ghost sm icon" data-del="${i}" aria-label="លុប"><i class="fas fa-xmark"></i></button></div>
                </div>`,
              )
              .join("")
          : emptyState("កន្ត្រកទទេ", "fa-basket-shopping", "ចុចលើថ្នាំ ឬស្កេនបាកូដ ដើម្បីបន្ថែម")
      }</div>
      <div class="cart-summary">
        <div class="sum-row"><span>សរុបរង</span><span class="num">${usd(t.subtotal)}</span></div>
        <div class="sum-row"><span>បញ្ចុះតម្លៃ ($)</span><input class="input sm num" style="width:110px;text-align:right" type="number" min="0" step="0.01" id="discount" value="${state.discount || ""}" placeholder="0.00" /></div>
        <div class="sum-row total"><span>សរុប</span><span class="num">${usd(t.total)}<span class="khr">${khr(t.total, rate)}</span></span></div>
        <div class="pay-methods" role="radiogroup" aria-label="វិធីបង់ប្រាក់">
          ${[
            ["Cash", "fa-money-bill-wave"],
            ["KHQR", "fa-qrcode"],
            ["Card", "fa-credit-card"],
          ]
            .map(([k, ic]) => `<button role="radio" aria-checked="${state.method === k}" class="${state.method === k ? "active" : ""}" data-method="${k}"><i class="fas ${ic}"></i>${PAY_LABEL[k]}</button>`)
            .join("")}
        </div>
        ${
          cash
            ? `<div class="cash-grid">
                <div><label class="label" for="paidUsd">ទទួល ($)</label><input class="input sm num" id="paidUsd" type="number" min="0" step="0.01" value="${state.paidUsd}" placeholder="0.00" /></div>
                <div><label class="label" for="paidKhr">ទទួល (៛)</label><input class="input sm num" id="paidKhr" type="number" min="0" step="100" value="${state.paidKhr}" placeholder="0" /></div>
              </div>
              <div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap">
                <button class="btn secondary sm" data-exact="usd">គ្រប់ចំនួន $</button>
                <button class="btn secondary sm" data-exact="khr">គ្រប់ចំនួន ៛</button>
              </div>
              <div class="change-box ${t.received && change < -0.004 ? "short" : ""}" id="changeBox">${
                t.received
                  ? change < -0.004
                    ? `ខ្វះ ${usd(-change)} · ${khr(-change, rate)}`
                    : `ប្រាក់អាប់៖ <b>${usd(change)}</b> · <b>${khr(change, rate)}</b>`
                  : "បញ្ចូលប្រាក់ដែលអតិថិជនឱ្យ (ដុល្លារ និង/ឬ រៀល)"
              }</div>`
            : `<div class="change-box">${state.method === "KHQR" ? "សូមពិនិត្យការបង់ប្រាក់ក្នុងកម្មវិធីធនាគារ មុនពេលបញ្ចប់ការលក់" : "សូមពិនិត្យការទូទាត់កាតជាមុនសិន"}</div>`
        }
        <button class="btn block lg" style="margin-top:12px" data-act="checkout" ${state.cart.length ? "" : "disabled"}><i class="fas fa-check"></i> គិតលុយ ${usd(t.total)}</button>
      </div>`;
  }

  /** Updates only the totals/change text so typing in an input does not lose focus. */
  function refreshNumbers() {
    const t = totals();
    const change = t.received - t.total;
    const box = el.querySelector("#changeBox");
    if (box) {
      box.className = `change-box ${t.received && change < -0.004 ? "short" : ""}`;
      box.innerHTML = t.received
        ? change < -0.004
          ? `ខ្វះ ${usd(-change)} · ${khr(-change, rate)}`
          : `ប្រាក់អាប់៖ <b>${usd(change)}</b> · <b>${khr(change, rate)}</b>`
        : "បញ្ចូលប្រាក់ដែលអតិថិជនឱ្យ (ដុល្លារ និង/ឬ រៀល)";
    }
    const totalEl = el.querySelector(".sum-row.total .num");
    if (totalEl) totalEl.innerHTML = `${usd(t.total)}<span class="khr">${khr(t.total, rate)}</span>`;
    const btn = el.querySelector('[data-act="checkout"]');
    if (btn) btn.innerHTML = `<i class="fas fa-check"></i> គិតលុយ ${usd(t.total)}`;
    el.querySelector("#mbTotal").textContent = usd(t.total);
  }

  async function checkout() {
    if (!state.cart.length) return toast("កន្ត្រកទទេ", "warn");
    const t = totals();
    if (Number(state.discount) > t.subtotal) return toast("បញ្ចុះតម្លៃមិនអាចលើសសរុបរងបានទេ", "warn");
    if (state.method === "Cash" && t.received + 0.004 < t.total) return toast("ប្រាក់ទទួលមិនគ្រប់ចំនួនទេ", "warn");
    const btn = el.querySelector('[data-act="checkout"]');
    await withBusy(btn, async () => {
      const res = await api("/checkout", {
        method: "POST",
        body: {
          items: state.cart.map((c) => ({ medicine_id: c.id, qty: c.qty })),
          discount: t.discount,
          payment_method: state.method,
          paid_amount: state.method === "Cash" ? t.received : undefined,
        },
      });
      Object.assign(state, { cart: [], discount: 0, paidUsd: "", paidKhr: "", method: "Cash" });
      toast(`លក់បានជោគជ័យ · ${res.invoice_no}`);
      showReceipt(res, ctx.settings, { title: `បង្កាន់ដៃ ${res.invoice_no}` });
      search.value = "";
      await load();
      ctx.refreshAlerts();
    });
  }

  async function onEnter() {
    const q = search.value.trim();
    if (!q) return;
    const exact = meds.find((m) => m.barcode && m.barcode.toLowerCase() === q.toLowerCase());
    if (exact) {
      addToCart(exact);
      search.value = "";
      return renderProducts();
    }
    const list = filtered();
    if (list.length === 1) {
      addToCart(list[0]);
      search.value = "";
      return renderProducts();
    }
    if (/^[\w-]{6,}$/.test(q) && !list.length) {
      try {
        const m = await api(`/medicines/barcode/${encodeURIComponent(q)}`);
        addToCart(m);
        search.value = "";
        renderProducts();
      } catch (err) {
        toast(err.message, "err");
      }
    }
  }

  // ── Events ──
  search.addEventListener("input", renderProducts);
  search.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      onEnter();
    }
  });
  el.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.cat !== undefined) {
      state.category = b.dataset.cat;
      renderChips();
      renderProducts();
    } else if (b.dataset.add) {
      const m = meds.find((x) => x.id === Number(b.dataset.add));
      if (m) addToCart(m);
    } else if (b.dataset.inc !== undefined) {
      const c = state.cart[b.dataset.inc];
      if (c.qty < c.stock) c.qty++;
      else toast(`ស្តុកនៅសល់តែ ${c.stock}`, "warn");
      renderCart();
    } else if (b.dataset.dec !== undefined) {
      const c = state.cart[b.dataset.dec];
      c.qty > 1 ? c.qty-- : state.cart.splice(b.dataset.dec, 1);
      renderCart();
    } else if (b.dataset.del !== undefined) {
      state.cart.splice(b.dataset.del, 1);
      renderCart();
    } else if (b.dataset.method) {
      state.method = b.dataset.method;
      renderCart();
    } else if (b.dataset.exact) {
      const t = totals();
      if (b.dataset.exact === "usd") Object.assign(state, { paidUsd: t.total.toFixed(2), paidKhr: "" });
      else Object.assign(state, { paidUsd: "", paidKhr: String(toKhr(t.total, rate)) });
      renderCart();
    } else if (b.dataset.act === "clear") {
      Object.assign(state, { cart: [], discount: 0, paidUsd: "", paidKhr: "" });
      renderCart();
    } else if (b.dataset.act === "checkout") checkout();
    else if (b.dataset.act === "to-cart") $("#cart").scrollIntoView({ behavior: "smooth" });
  });
  el.addEventListener("input", (e) => {
    const t = e.target;
    if (t.id === "discount") state.discount = t.value;
    else if (t.id === "paidUsd") state.paidUsd = t.value;
    else if (t.id === "paidKhr") state.paidKhr = t.value;
    else return;
    refreshNumbers();
  });
  el.addEventListener("change", (e) => {
    const i = e.target.dataset.qty;
    if (i === undefined) return;
    const c = state.cart[i];
    const v = Math.floor(Number(e.target.value));
    if (!v || v < 1) state.cart.splice(i, 1);
    else if (v > c.stock) {
      c.qty = c.stock;
      toast(`ស្តុកនៅសល់តែ ${c.stock}`, "warn");
    } else c.qty = v;
    renderCart();
  });
  const onKey = (e) => {
    if (e.key === "F9") {
      e.preventDefault();
      checkout();
    }
  };
  document.addEventListener("keydown", onKey);

  renderCart();
  await load();
  search.focus();
  return () => document.removeEventListener("keydown", onKey);
}
