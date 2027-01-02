// Ginagamit ng lahat ng page.
const el = id => document.getElementById(id);
function make(tag, props = {}, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids.filter(k => k !== null && k !== undefined));
  return e;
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
const UNIT_NAMES = { piece: "Piece", banig: "Blister pack", box: "Box" };
const slipNo = s => s.no || String(s.id).padStart(6, "0");
function slipNodes(s, lines) {
  const row = (a, b, big) => make("div", { className: "line" + (big ? " big" : "") }, make("span", { textContent: a }), make("span", { textContent: b }));
  return [
    make("img", { src: "./logo.png", alt: "Mar N Tess Pharmacy", className: "sliplogo" }),
    make("h2", { className: "center", textContent: "Sales slip" }),
    make("p", { className: "center", textContent: `No. ${slipNo(s)} · ${new Date(s.date).toLocaleString("en-PH")}` }), make("hr"),
    ...lines.map(l => make("div", {}, row(l.name, peso(l.total)), make("small", { textContent: `${l.qty} × ${peso(l.price)} / ${UNIT_NAMES[l.unit].toLowerCase()}` }))), make("hr"),
    row("Subtotal", peso(s.subtotal)), s.discountType ? row(`${s.discountType} discount (${s.discountType === "Suki" ? 2 : 20}%)`, "−" + peso(s.discount)) : null,
    row("Total", peso(s.total), true), row("Cash", peso(s.cash)), row("Change", peso(s.change), true),
    s.discountName ? make("small", { textContent: `${s.discountType}: ${s.discountName} · ID ${s.discountId}` }) : null,
    make("hr"), make("p", { className: "center", textContent: "This is not an official receipt." })].filter(Boolean);
}
