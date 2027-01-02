// Ginagamit ng lahat ng page.
const el = id => document.getElementById(id);
function make(tag, props = {}, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids.filter(k => k !== null && k !== undefined));
  return e;
}
// Ginagawang nase-search ang isang <select>. Ang select pa rin ang may hawak ng value; tawagin ang refreshSearch() kapag binago ito ng code.
function searchable(select, label) {
  const input = make("input", { type: "search", autocomplete: "off", placeholder: "Search medicine" }), list = make("div", { className: "pickList", hidden: true });
  const box = make("div", { className: "pick" });
  select.before(box); box.append(input, list, select);
  select.tabIndex = -1; select.setAttribute("aria-hidden", "true"); input.setAttribute("aria-label", label); input.setAttribute("role", "combobox"); input.setAttribute("aria-expanded", "false"); list.setAttribute("role", "listbox");
  let at = 0;
  const chosen = () => { const o = select.selectedOptions[0]; return o && o.value ? o.textContent : ""; };
  const mark = () => [...list.children].forEach((b, i) => { b.setAttribute("aria-selected", i === at); if (i === at) b.scrollIntoView({ block: "nearest" }); });
  const close = () => { list.hidden = true; input.setAttribute("aria-expanded", "false"); input.value = chosen(); };
  const pick = o => { select.value = o.value; close(); select.dispatchEvent(new Event("change", { bubbles: true })); };
  function show(all) {
    const words = all ? [] : input.value.toLowerCase().split(/\s+/).filter(Boolean), options = [...select.options].filter(o => o.value);
    const found = options.filter(o => words.every(w => o.textContent.toLowerCase().includes(w)));
    list.replaceChildren(...found.map(o => { const b = make("div", { textContent: o.textContent, onclick: e => { e.preventDefault(); pick(o); } }); b.option = o; b.setAttribute("role", "option"); return b; }));
    if (!found.length) list.append(make("p", { textContent: options.length ? "No results found." : select.options.length ? select.options[0].textContent : "" }));
    at = all ? Math.max(0, found.findIndex(o => o.selected)) : 0;
    list.hidden = false; input.setAttribute("aria-expanded", "true"); if (found.length) mark();
  }
  list.onmousedown = e => e.preventDefault(); // huwag mawala ang focus habang pumipili
  input.onfocus = () => { input.select(); show(true); };
  input.onclick = () => { if (list.hidden) show(true); };
  input.oninput = e => { e.stopPropagation(); show(false); };
  input.onchange = e => e.stopPropagation();
  input.onblur = () => {
    if (!input.value.trim() && select.value && !select.disabled) { select.value = ""; select.dispatchEvent(new Event("change", { bubbles: true })); }
    close();
  };
  input.onkeydown = e => {
    const n = list.querySelectorAll("[role=option]").length;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (list.hidden) show(true); else if (n) { at = (at + (e.key === "ArrowDown" ? 1 : n - 1)) % n; mark(); } }
    else if (e.key === "Enter" && !list.hidden) { e.preventDefault(); if (n) pick(list.children[at].option); }
    else if (e.key === "Escape" && !list.hidden) { e.preventDefault(); e.stopPropagation(); close(); }
  };
  select.refreshSearch = () => { input.disabled = select.disabled; if (document.activeElement !== input) close(); };
  select.refreshSearch();
}
function showNetwork() { // maliit na icon lang: may internet o wala (gumagana ang app kahit wala)
  const n = el("net"), on = navigator.onLine;
  if (!n) return;
  n.innerHTML = `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.6a10 10 0 0 1 14 0M8.5 16.1a5 5 0 0 1 7 0M2 8.8a15 15 0 0 1 20 0M12 20h.01"/>${on ? "" : '<path d="m3 3 18 18"/>'}</svg>`;
  n.className = on ? "on" : ""; n.title = on ? "Online" : "Offline"; n.setAttribute("role", "img"); n.setAttribute("aria-label", n.title);
}
addEventListener("online", showNetwork);
addEventListener("offline", showNetwork);
showNetwork();
const offlineReady = "serviceWorker" in navigator
  ? navigator.serviceWorker.register("./sw.js").then(() => navigator.serviceWorker.ready)
  : Promise.reject(new Error("An HTTPS address is required"));
offlineReady.catch(() => {});
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
// Kusang pag-update: tinitingnan sa pagbukas, pagbalik sa app, pagbalik ng internet, at tuwing 5 minuto.
// Nagre-refresh agad kung walang ginagawa; kung may benta o form na bukas, may lalabas na "Update now".
if ("serviceWorker" in navigator) {
  const hadApp = !!navigator.serviceWorker.controller;
  let ready = false, checked = 0;
  const check = () => { if (navigator.onLine && Date.now() - checked > 20000) { checked = Date.now(); navigator.serviceWorker.getRegistration().then(r => r && r.update()).catch(() => {}); } };
  const busy = () => !!document.querySelector("dialog[open]:not(.lock), .cartItem") || /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName);
  const apply = () => {
    if (!ready) return;
    if (!busy()) return location.reload();
    if (el("updateBar")) return;
    const bar = make("div", { id: "updateBar" }, make("span", { textContent: "A new version is ready." }), make("button", { type: "button", className: "main", textContent: "Update now", onclick: () => location.reload() }));
    bar.setAttribute("role", "status"); document.body.append(bar);
  };
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (hadApp) { ready = true; apply(); } });
  addEventListener("load", check); addEventListener("online", check);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { check(); apply(); } });
  setInterval(() => { if (!document.hidden) check(); apply(); }, 300000);
}

// Sales slip: ginagamit ng POS at Sales.
const slipNo = s => s.no || String(s.id).padStart(6, "0");
function slipNodes(s, lines) {
  const row = (a, b, big) => make("div", { className: "line" + (big ? " big" : "") }, make("span", { textContent: a }), make("span", { textContent: b }));
  return [
    make("img", { src: "./logo.png", alt: "Mar N Tess Pharmacy", className: "sliplogo" }),
    make("h2", { className: "center", textContent: "Sales slip" }),
    make("p", { className: "center", textContent: `No. ${slipNo(s)} · ${new Date(s.date).toLocaleString("en-PH")}` }), make("hr"),
    ...lines.map(l => make("div", {}, row(l.name, peso(l.total)), make("small", { textContent: `${l.qty} × ${peso(l.price)} / ${unitLower(l, l.unit)}` }))), make("hr"),
    row("Subtotal", peso(s.subtotal)), s.discountType ? row(`${s.discountType} discount (${s.discountType === "Suki" ? 2 : 20}%)`, "−" + peso(s.discount)) : null,
    row("Total", peso(s.total), true), row("Cash", peso(s.cash)), row("Change", peso(s.change), true),
    s.discountName ? make("small", { textContent: `${s.discountType}: ${s.discountName} · ID ${s.discountId}` }) : null,
    make("hr"), make("p", { className: "center", textContent: "This is not an official receipt." })].filter(Boolean);
}
