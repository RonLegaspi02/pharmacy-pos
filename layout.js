// Sidebar, header, at Settings. Ginagamit ng lahat ng page.
const ICONS = {
  home: '<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22V12h6v10"/>',
  cart: '<circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/>',
  receipt: '<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1z"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  box: '<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>',
  chart: '<path d="M3 3v18h18"/><path d="M8 17v-5M13 17V7M18 17v-8"/>',
  clipboard: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M12 11h4M12 16h4M8 11h.01M8 16h.01"/>',
  building: '<path d="M3 21h18"/><path d="M5 21V7l8-4v18"/><path d="M19 21V11l-6-4"/><path d="M9 9v.01M9 12v.01M9 15v.01M9 18v.01"/>',
  database: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/><path d="M3 12c0 1.66 4 3 9 3s9-1.34 9-3"/>',
  settings: '<path d="M4 6h10M18 6h2M4 12h2M10 12h10M4 18h8M16 18h4"/><circle cx="16" cy="6" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="14" cy="18" r="2"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>', x: '<path d="M18 6 6 18M6 6l12 12"/>'
};
const icon = n => { const t = document.createElement("template"); t.innerHTML = `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`; return t.content.firstChild; };

(() => {
  const here = location.pathname.split("/").pop() || "index.html", manager = isManager();
  const groups = [["", ["index.html", "home", "Dashboard"], ["pos.html", "cart", "POS"]], ["Stock", ["inventory.html", "box", "Inventory"]],
    ["Buying", ["purchase-orders.html", "clipboard", "Purchase orders"], ["suppliers.html", "building", "Suppliers"]],
    ["Selling", ["sales.html", "receipt", "Sales"], ["reports.html", "chart", "Reports"]], ["Shop", ...(manager ? [["backup.html", "database", "Backup"]] : [])]];
  const link = ([file, ic, text]) => { const a = make("a", { href: "./" + file }, icon(ic), text); if (file === here) a.setAttribute("aria-current", "page"); if (file === "pos.html") a.className = "register"; return a; };
  const tool = (id, ic, text, fn) => make("button", { id, type: "button", onclick: () => { toggle(false); fn(); } }, icon(ic), text);

  const close = make("button", { type: "button", className: "navClose", onclick: () => toggle(false) }, icon("x")); close.setAttribute("aria-label", "Close menu");
  const side = make("aside", { className: "sidebar", id: "sidebar" },
    make("a", { className: "brand", href: "./index.html" }, make("img", { src: "./icon-180.png", alt: "" }), make("span", {}, make("small", { textContent: "Mar N Tess" }), "Pharmacy")), close,
    make("nav", {}, ...groups.flatMap(([name, ...pages]) => [...(name ? [make("h3", { textContent: name })] : []), ...pages.map(link)]), tool("openSettings", "settings", "Settings", () => openSettings()),
      manager ? tool("switchUser", "user", "Switch to Staff", () => Lock.switchUser()) : null),
    make("div", { className: "whoRow" }, make("span", {}, make("b", { id: "who", textContent: roleName(Lock.role()) }), make("small", { textContent: "Logged in" })), tool("lockNow", "logout", "Log out", () => Lock.lock())));
  const shade = make("div", { className: "shade", hidden: true, onclick: () => toggle(false) });
  const burger = make("button", { type: "button", className: "burger", id: "menuBtn", onclick: () => toggle(true) }, icon("menu"));
  burger.setAttribute("aria-label", "Open menu"); burger.setAttribute("aria-controls", "sidebar"); burger.setAttribute("aria-expanded", "false");
  function toggle(on) { document.body.classList.toggle("navOpen", on); shade.hidden = !on; burger.setAttribute("aria-expanded", on); if (on) close.focus(); }
  addEventListener("keydown", e => { if (e.key === "Escape") toggle(false); });
  document.querySelector("header").prepend(burger);
  document.body.prepend(side, shade);

  // Settings: dito na ang dating "App status" at ang mga PIN.
  const dlg = make("dialog", { id: "settingsDlg" }, make("h2", { textContent: "Settings" }),
    make("p", { id: "ready", textContent: "⏳ Preparing offline mode..." }), make("p", { id: "installed" }), make("p", { id: "syncNote" }), make("p", { id: "appVersion", className: "muted" }),
    ...(manager ? [make("p", { id: "lastBackup" }), make("p", { id: "staffPinNote" })] : []),
    make("div", { className: "row actions" }, ...(manager ? [make("button", { id: "syncBtn", type: "button", className: "main", textContent: "Sync devices", onclick: () => { dlg.close(); Sync.connect(); } }), make("button", { id: "staffPin", type: "button", textContent: "Set staff PIN", onclick: () => Lock.setStaff(status) }), make("button", { id: "changePin", type: "button", textContent: "Change manager PIN", onclick: () => Lock.change() })] : []),
      make("button", { type: "button", className: "main", textContent: "Close", onclick: () => dlg.close() })));
  document.body.append(dlg);
  const installed = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
  el("installed").textContent = installed ? "✅ Opened from the Home Screen" : "⚠️ You are in a browser. Add this app to the Home Screen. Data saved here may be separate from the Home Screen app.";
  offlineReady.then(() => { el("ready").textContent = "✅ Ready to work offline"; }).catch(e => { el("ready").textContent = "❌ Offline mode failed: " + e.message; alertDot(); });
  const alertDot = () => el("openSettings").classList.add("dot");
  async function status() {
    if (!manager) return;
    const [last, staff] = await db.settings.bulkGet(["lastBackup", "staffPin"]);
    el("lastBackup").textContent = last ? "Last backup: " + new Date(last.value).toLocaleString("en-PH") : "⚠️ No backup yet";
    el("staffPinNote").textContent = staff ? "✅ Staff PIN is set" : "⚠️ No staff PIN yet";
    el("openSettings").classList.toggle("dot", !staff || !last || Date.now() - new Date(last.value) > 7 * 864e5);
  }
  if (window.caches) caches.keys().then(k => { const n = k.map(x => Number((x.match(/^pharmacy-pos-v(\d+)$/) || [])[1])).filter(Boolean); el("appVersion").textContent = n.length ? "App version " + Math.max(...n) : ""; }).catch(() => {});
  function openSettings() { status(); dlg.showModal(); }
  status().catch(() => {});
})();
