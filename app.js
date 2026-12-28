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
