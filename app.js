// Ginagamit ng lahat ng page.
const el = id => document.getElementById(id);
function make(tag, props = {}, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids.filter(k => k !== null && k !== undefined));
  return e;
}
function showNetwork() { if (el("net")) el("net").textContent = navigator.onLine ? "Online" : "Offline"; }
addEventListener("online", showNetwork);
addEventListener("offline", showNetwork);
showNetwork();
const offlineReady = "serviceWorker" in navigator
  ? navigator.serviceWorker.register("./sw.js").then(() => navigator.serviceWorker.ready)
  : Promise.reject(new Error("An HTTPS address is required"));
offlineReady.catch(() => {});
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
// Kapag may bagong bersyon, kusang nire-refresh ang home page.
if (el("summary") && "serviceWorker" in navigator && navigator.serviceWorker.controller) {
  navigator.serviceWorker.addEventListener("controllerchange", () => location.reload(), { once: true });
}

// Sales slip: ginagamit ng POS at Sales.
const UNIT_NAMES = { piece: "Piece", banig: "Blister pack", box: "Box" };
const slipNo = id => String(id).padStart(6, "0");
function slipNodes(s, lines) {
  const row = (a, b, big) => make("div", { className: "line" + (big ? " big" : "") }, make("span", { textContent: a }), make("span", { textContent: b }));
  return [
    make("img", { src: "./logo.png", alt: "Mar N Tess Pharmacy", className: "sliplogo" }),
    make("h2", { className: "center", textContent: "Sales slip" }),
    make("p", { className: "center", textContent: `No. ${slipNo(s.id)} · ${new Date(s.date).toLocaleString("en-PH")}` }), make("hr"),
    ...lines.map(l => make("div", {}, row(l.name, peso(l.total)), make("small", { textContent: `${l.qty} × ${peso(l.price)} / ${UNIT_NAMES[l.unit].toLowerCase()}` }))), make("hr"),
    row("Subtotal", peso(s.subtotal)), s.discountType ? row(`${s.discountType} discount (20%)`, "−" + peso(s.discount)) : null,
    row("Total", peso(s.total), true), row("Cash", peso(s.cash)), row("Change", peso(s.change), true),
    s.discountType ? make("small", { textContent: `${s.discountType}: ${s.discountName} · ID ${s.discountId}` }) : null,
    s.by ? make("small", { style: "display:block", textContent: "Served by: " + roleName(s.by) }) : null,
    make("hr"), make("p", { className: "center", textContent: "This is not an official receipt." })].filter(Boolean);
}
