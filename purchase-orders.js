let orders = [], suppliers = [], products = [], prices = [], tab = "all", current = null, editing = null;
const num = v => { const s = String(v).replace(/,/g, "").trim(); return s === "" ? null : Number(s); };
const isWhole = n => Number.isInteger(n) && n >= 0;
const pf = el("poForm").elements, rf = el("receiveForm").elements;
const dateOnly = d => new Date(d.length === 10 ? d + "T00:00" : d).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
const productById = id => products.find(p => p.id === id);
const supplierById = id => suppliers.find(s => s.id === id);
const supplierName = po => (supplierById(po.supplierId) || {}).name || po.supplier;
const medName = id => { const p = productById(id); return p ? [productName(p), p.brand].filter(Boolean).join(" · ") : "Deleted medicine"; };
const unitSize = (p, unit) => unit === "box" ? p.perBox : unit === "banig" ? p.perBanig : 1;
const statusTag = po => make("span", { className: "tag " + PO_STATUS[po.status][0], textContent: PO_STATUS[po.status][1] });
const receivedOf = (po, pid) => po.deliveries.reduce((n, d) => n + d.items.filter(i => i.productId === pid).reduce((m, i) => m + i.pieces, 0), 0);
const editable = po => po.status === "ordered" && !po.deliveries.length;
const qtyText = i => i.unit === "piece" ? `${i.pieces} pieces` : `${i.unitQty} ${UNIT_NAMES[i.unit].toLowerCase()}${i.unitQty === 1 ? "" : i.unit === "box" ? "es" : "s"} (${i.pieces} pieces)`;

document.querySelectorAll("[data-close]").forEach(b => b.onclick = () => b.closest("dialog").close());
el("search").oninput = el("supplierFilter").onchange = render;

// Nagse-save nang isang beses lang kahit ma-double tap, at ipinapakita ang error.
function onSubmit(form, save) {
  form.onsubmit = async e => {
    e.preventDefault();
    const btn = form.querySelector("button.main"), msg = form.querySelector(".error");
    if (btn.disabled) return;
    btn.disabled = true; msg.textContent = "";
    try { await save(); } catch (err) { msg.textContent = err.message; } finally { btn.disabled = false; }
  };
}
function open(dlg) { const m = dlg.querySelector(".error"); if (m) m.textContent = ""; dlg.showModal(); }

async function refresh() {
  [orders, suppliers, products, prices] = await Promise.all([db.purchaseOrders.toArray(), db.suppliers.toArray(), db.products.toArray(), db.supplierPrices.toArray()]);
  orders.sort((a, b) => b.id - a.id);
  suppliers.sort(byName);
  const keep = el("supplierFilter").value;
  el("supplierFilter").replaceChildren(make("option", { value: "", textContent: "All suppliers" }),
    ...suppliers.filter(s => !s.archived || orders.some(o => o.supplierId === s.id)).map(s => make("option", { value: s.id, textContent: s.name })));
  el("supplierFilter").value = keep;
  render();
}

// ---------- Listahan ----------
function render() {
  const q = el("search").value.trim().toLowerCase(), sid = Number(el("supplierFilter").value), digits = Number(q.replace(/\D/g, ""));
  const found = orders.filter(o => (!sid || o.supplierId === sid) && (!q || supplierName(o).toLowerCase().includes(q) || (digits && o.id === digits)));
  el("tabs").replaceChildren(...[["all", "All"], ...Object.entries(PO_STATUS).map(([k, v]) => [k, v[1]])].map(([k, label]) => {
    const b = make("button", { type: "button", textContent: `${label} ${k === "all" ? found.length : found.filter(o => o.status === k).length}` });
    b.setAttribute("aria-pressed", k === tab);
    b.onclick = () => { tab = k; render(); };
    return b;
  }));
  const shown = found.filter(o => tab === "all" || o.status === tab);
  el("list").replaceChildren(...shown.map(o => {
    const b = make("button", { className: "item" },
      make("span", {}, make("b", { textContent: `${poNo(o.id)} · ${supplierName(o)}` }),
        make("small", { textContent: `Ordered ${dateOnly(o.date)}${o.deliverBy ? " · Deliver by " + dateOnly(o.deliverBy) : ""}` }), statusTag(o)),
      make("span", {}, make("b", { textContent: peso(o.total) }), make("small", { textContent: `${o.items.length} item(s)` })));
    b.onclick = () => showDetail(o.id);
    return b;
  }));
  if (!shown.length) el("list").append(make("p", { className: "card", textContent: orders.length ? "No purchase orders match." : isManager() ? "No purchase orders yet. Tap “+ New purchase order” to start." : "No purchase orders yet." }));
}

// ---------- Gumawa o mag-edit ng PO ----------
const catalog = sid => prices.filter(x => x.supplierId === sid).map(sp => ({ sp, p: productById(sp.productId) }))
  .filter(x => x.p && (!x.p.archived || (editing && editing.items.some(i => i.productId === x.p.id))))
  .sort((a, b) => productName(a.p).localeCompare(productName(b.p)));

function openPO(po, supplierId) {
  editing = po;
  el("poForm").reset();
  el("poTitle").textContent = po ? "Edit " + poNo(po.id) : "New purchase order";
  el("poSave").textContent = po ? "Save changes" : "Create purchase order";
  const keep = po && po.supplierId;
  pf.supplier.replaceChildren(make("option", { value: "", textContent: "Choose a supplier" }),
    ...suppliers.filter(s => !s.archived || s.id === keep).map(s => make("option", { value: s.id, textContent: s.name })));
  pf.supplier.value = keep || supplierId || "";
  pf.date.value = po ? po.date : today();
  pf.deliverBy.value = po ? po.deliverBy || "" : "";
  el("lines").replaceChildren();
  supplierChanged();
  for (const i of po ? po.items : [null]) addLine(i);
  update();
  open(el("poDlg"));
}
el("add").onclick = () => openPO(null);

function supplierChanged() {
  const s = supplierById(Number(pf.supplier.value)), list = s ? catalog(s.id) : [];
  el("supplierInfo").textContent = s ? [s.contact, s.phone, s.email].filter(Boolean).join(" · ") || "No contact details saved for this supplier." : "";
  el("itemsNote").textContent = !s ? "Choose a supplier first." : list.length ? "Costs come from this supplier’s price list in Suppliers."
    : "This supplier has no prices yet. Set them in Suppliers first.";
  for (const tr of el("lines").children) fillMeds(tr);
}
pf.supplier.onchange = () => { supplierChanged(); update(); };

function fillMeds(tr) {
  const sel = tr.querySelector(".med"), keep = sel.value, list = catalog(Number(pf.supplier.value));
  sel.replaceChildren(make("option", { value: "", textContent: pf.supplier.value ? "Choose a medicine" : "Choose a supplier first" }),
    ...list.map(({ p }) => make("option", { value: p.id, textContent: medName(p.id) })));
  sel.value = list.some(x => String(x.p.id) === keep) ? keep : "";
}
function addLine(item) {
  const med = make("select", { className: "med" }), unit = make("select", { className: "unit" });
  const qty = make("input", { className: "qty", inputMode: "numeric", value: item ? item.unitQty : "" });
  med.setAttribute("aria-label", "Medicine"); unit.setAttribute("aria-label", "Unit"); qty.setAttribute("aria-label", "Quantity");
  const tr = make("tr", {}, make("td", {}, med), make("td", {}, unit), make("td", {}, qty),
    make("td", { className: "num nowrap price" }), make("td", { className: "num nowrap" }, make("span", { className: "sub" }), make("small", { className: "pcs", style: "display:block" })),
    make("td", {}, make("button", { type: "button", textContent: "Remove", onclick: () => {
      if (el("lines").children.length > 1) tr.remove(); else { med.value = ""; qty.value = ""; }
      update();
    } })));
  el("lines").append(tr);
  fillMeds(tr);
  if (item) { med.value = item.productId; updateLine(tr); unit.value = item.unit; }
}
el("addLine").onclick = () => { addLine(null); update(); };
el("lines").oninput = el("lines").onchange = update;

// Presyo at subtotal ng isang linya; ibinabalik ang subtotal
function updateLine(tr) {
  const sid = Number(pf.supplier.value), pid = Number(tr.querySelector(".med").value);
  const sp = prices.find(x => x.supplierId === sid && x.productId === pid), p = productById(pid), unit = tr.querySelector(".unit");
  const keep = unit.value;
  unit.replaceChildren(make("option", { value: "piece", textContent: "Piece" }),
    ...(p && p.perBanig ? [make("option", { value: "banig", textContent: `Blister pack (${p.perBanig})` })] : []),
    ...(p && p.perBox ? [make("option", { value: "box", textContent: `Box (${p.perBox})` })] : []));
  unit.value = [...unit.options].some(o => o.value === keep) ? keep : "piece";
  const qty = num(tr.querySelector(".qty").value), cost = sp && p ? supplierCost(sp, p, unit.value) : 0;
  const sub = isWhole(qty) ? round2(qty * cost) : 0;
  tr.querySelector(".price").textContent = sp ? `${peso(cost)} / ${UNIT_NAMES[unit.value].toLowerCase()}` : "";
  tr.querySelector(".sub").textContent = sp ? peso(sub) : "";
  tr.querySelector(".pcs").textContent = sp && unit.value !== "piece" && qty > 0 ? `${qty * unitSize(p, unit.value)} pieces` : "";
  return sub;
}
function update() { el("poTotal").textContent = peso(round2([...el("lines").children].reduce((n, tr) => n + updateLine(tr), 0))); }

onSubmit(el("poForm"), async () => {
  if (!isManager()) throw new Error("Only the manager can make purchase orders.");
  const s = supplierById(Number(pf.supplier.value));
  if (!s) throw new Error("Choose a supplier.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(pf.date.value)) throw new Error("Enter the order date.");
  if (pf.deliverBy.value && pf.deliverBy.value < pf.date.value) throw new Error("“Deliver by” cannot be before the order date.");
  const rows = [...el("lines").children].filter(tr => tr.querySelector(".med").value || tr.querySelector(".qty").value.trim());
  if (!rows.length) throw new Error("Add at least one item.");
  const items = [], seen = new Set();
  rows.forEach((tr, n) => {
    const line = `Item ${n + 1}: `, pid = Number(tr.querySelector(".med").value), unit = tr.querySelector(".unit").value;
    const sp = prices.find(x => x.supplierId === s.id && x.productId === pid), p = productById(pid), qty = num(tr.querySelector(".qty").value);
    if (!sp || !p) throw new Error(line + "choose a medicine from this supplier’s price list.");
    if (seen.has(pid)) throw new Error(line + medName(pid) + " is already listed. Combine them into one line.");
    if (!isWhole(qty) || !qty) throw new Error(line + "quantity must be a whole number, 1 or more.");
    seen.add(pid);
    const perUnit = unitSize(p, unit), unitCost = supplierCost(sp, p, unit);
    items.push({ productId: pid, unit, unitQty: qty, perUnit, pieces: qty * perUnit, unitCost, subtotal: round2(qty * unitCost) });
  });
  const d = { supplierId: s.id, supplier: s.name, date: pf.date.value, deliverBy: pf.deliverBy.value, items, total: round2(items.reduce((n, i) => n + i.subtotal, 0)), updated: new Date().toISOString() };
  let id;
  if (editing) {
    id = editing.id;
    await db.transaction("rw", db.purchaseOrders, async () => {
      if (!editable(await db.purchaseOrders.get(id))) throw new Error("This purchase order can no longer be edited.");
      await db.purchaseOrders.update(id, d);
    });
  } else id = await db.purchaseOrders.add({ ...d, status: "ordered", deliveries: [], by: Lock.role(), created: d.updated });
  el("poDlg").close(); await refresh(); showDetail(id);
});

// ---------- Detalye ----------
function showDetail(id) {
  const po = current = orders.find(o => o.id === id), box = el("detail");
  if (!po) return el("detailDlg").close();
  const s = supplierById(po.supplierId) || {}, manager = isManager();
  const btn = (text, cls, fn) => make("button", { type: "button", className: cls, textContent: text, onclick: fn });
  const go = fn => () => { el("detailDlg").close(); fn(); };
  const info = (label, value) => make("tr", {}, make("th", { textContent: label }), make("td", {}, value || make("span", { className: "muted", textContent: "Not set" })));
  const th = (t, n) => make("th", { className: n ? "num" : "", textContent: t });
  const closed = po.status === "cancelled" || po.closedShort;

  box.replaceChildren(...[
    make("img", { src: "./logo.png", alt: "Mar N Tess Pharmacy", className: "sliplogo printonly" }),
    make("h2", { textContent: "Purchase order " + poNo(po.id) }),
    po.status === "partial" && manager ? make("div", { className: "card notice noprint" },
      make("b", { textContent: "Some items have not arrived." }),
      make("p", { className: "muted", textContent: "Receive the rest when it comes. If it will not come, close the order with what was received." }),
      btn("Close with items received", "", go(() => openClose(po)))) : null,
    make("table", { className: "profile" }, make("tbody", {},
      info("Status", make("span", {}, statusTag(po), po.closedShort ? make("span", { className: "muted", textContent: " Closed with the items received" }) : null)),
      po.closedShort && po.closeNote ? info("Closing note", po.closeNote) : null,
      info("Supplier", supplierName(po)),
      info("Contact", [s.contact, s.phone, s.email].filter(Boolean).join(" · ")),
      s.address ? info("Address", s.address) : null,
      info("Order date", dateOnly(po.date)),
      info("Deliver by", po.deliverBy && dateOnly(po.deliverBy)),
      info("Made by", `${roleName(po.by)} on ${new Date(po.created).toLocaleString("en-PH")}`))),

    make("h3", { textContent: "Items" }),
    make("div", { className: "scroll" }, make("table", {},
      make("thead", {}, make("tr", {}, th("Medicine"), th("Quantity", 1), th("Received", 1), th("Still to receive", 1), th("Cost", 1), th("Subtotal", 1))),
      make("tbody", {}, ...po.items.map(i => {
        const got = receivedOf(po, i.productId), owed = closed ? 0 : Math.max(0, i.pieces - got);
        return make("tr", {},
          make("td", { textContent: medName(i.productId) }),
          make("td", { className: "num", textContent: qtyText(i) }),
          make("td", { className: "num", textContent: got }),
          make("td", { className: "num" }, owed ? make("span", { className: "tag warn", textContent: owed }) : make("span", { className: "muted", textContent: "0" })),
          make("td", { className: "num", textContent: `${peso(i.unitCost)} / ${UNIT_NAMES[i.unit].toLowerCase()}` }),
          make("td", { className: "num", textContent: peso(i.subtotal) }));
      })),
      make("tfoot", {}, make("tr", {}, make("th", { colSpan: 5, textContent: "Total" }), make("th", { className: "num", textContent: peso(po.total) }))))),

    po.deliveries.length ? make("h3", { textContent: "Deliveries" }) : null,
    po.deliveries.length ? make("div", { className: "scroll" }, make("table", {},
      make("thead", {}, make("tr", {}, th("Received"), th("By"), th("Items"), th("Pieces", 1))),
      make("tbody", {}, ...po.deliveries.map(d => make("tr", {},
        make("td", { className: "nowrap", textContent: new Date(d.date).toLocaleString("en-PH") }),
        make("td", { textContent: roleName(d.by) }),
        make("td", {}, ...d.items.map(i => make("small", { style: "display:block", textContent: `${medName(i.productId)}: ${i.pieces} · Exp ${i.expiry.slice(0, 7)}` })),
          d.remarks ? make("small", { className: "muted", style: "display:block", textContent: "Remarks: " + d.remarks }) : null),
        make("td", { className: "num", textContent: d.items.reduce((n, i) => n + i.pieces, 0) })))))) : null,

    make("div", { className: "row actions" },
      manager && editable(po) ? btn("Cancel order", "danger", cancelPO) : null, make("span", { style: "flex:1" }),
      btn("Print", "", () => print()),
      manager && editable(po) ? btn("Edit", "", go(() => openPO(po))) : null,
      btn("Close", "", () => el("detailDlg").close()),
      poOpen(po) ? btn("Receive delivery", "main", go(() => openReceive(po))) : null)].filter(Boolean));
  if (!el("detailDlg").open) el("detailDlg").showModal();
}

async function cancelPO() {
  const po = current;
  if (!confirm(`Cancel ${poNo(po.id)}? This cannot be undone.`)) return;
  await db.transaction("rw", db.purchaseOrders, async () => {
    if (!editable(await db.purchaseOrders.get(po.id))) throw new Error("Only orders with no deliveries can be cancelled.");
    await db.purchaseOrders.update(po.id, { status: "cancelled", updated: new Date().toISOString() });
  }).catch(e => alert(e.message));
  await refresh(); showDetail(po.id);
}

// ---------- Tanggapin ang delivery: papasok sa inventory ----------
function openReceive(po) {
  current = po;
  el("receiveForm").reset();
  el("receiveInfo").textContent = `${poNo(po.id)} · ${supplierName(po)}`;
  const owed = po.items.filter(i => i.pieces - receivedOf(po, i.productId) > 0);
  const needPrice = owed.some(i => !(productById(i.productId) || {}).price);
  el("priceHead").hidden = !needPrice;
  el("receiveLines").replaceChildren(...owed.map(i => {
    const p = productById(i.productId), left = i.pieces - receivedOf(po, i.productId);
    const inp = (cls, props, label) => { const e = make("input", { className: cls, ...props }); e.setAttribute("aria-label", `${label}, ${medName(i.productId)}`); return e; };
    const tr = make("tr", {},
      make("td", {}, make("span", { textContent: medName(i.productId) }), make("small", { style: "display:block", textContent: `Cost ${peso(i.unitCost / i.perUnit)} / piece` })),
      make("td", { className: "num", textContent: left }),
      make("td", {}, inp("got", { inputMode: "numeric", value: left }, "Pieces received")),
      make("td", {}, inp("exp", { type: "month" }, "Expiry")),
      needPrice ? make("td", {}, p && !p.price ? inp("sell", { inputMode: "decimal", placeholder: "₱" }, "Selling price per piece") : make("span", { className: "muted", textContent: p ? peso(p.price) : "" })) : null);
    tr.dataset.pid = i.productId;
    return tr;
  }));
  open(el("receiveDlg"));
}

onSubmit(el("receiveForm"), async () => {
  const lines = [];
  for (const tr of el("receiveLines").children) {
    const pid = Number(tr.dataset.pid), name = medName(pid), n = num(tr.querySelector(".got").value) ?? 0;
    if (!isWhole(n)) throw new Error(name + ": pieces received must be a whole number, 0 or more.");
    if (!n) continue;
    const exp = tr.querySelector(".exp").value;
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(exp)) throw new Error(name + ": enter the expiry (month and year).");
    const expiry = endOfMonth(exp);
    if (expiry < today()) throw new Error(name + ": that expiry has already passed. Please check it.");
    const sell = tr.querySelector(".sell"), price = sell ? num(sell.value) : null;
    if (sell && !(Number.isFinite(price) && price > 0)) throw new Error(name + ": enter the selling price per piece.");
    lines.push({ pid, n, expiry, price });
  }
  if (!lines.length) throw new Error("Enter the pieces that arrived for at least one item.");
  const remarks = rf.remarks.value.trim(), id = current.id;
  await db.transaction("rw", db.purchaseOrders, db.batches, db.products, db.suppliers, async () => {
    const po = await db.purchaseOrders.get(id);
    if (!poOpen(po)) throw new Error("This purchase order is no longer waiting for delivery.");
    const sup = await db.suppliers.get(po.supplierId), now = new Date().toISOString(), got = [];
    for (const l of lines) {
      const item = po.items.find(i => i.productId === l.pid), left = item.pieces - receivedOf(po, l.pid);
      if (l.n > left) throw new Error(`${medName(l.pid)}: only ${left} piece(s) still to receive.`);
      const cost = item.unitCost / item.perUnit;
      const batchId = await db.batches.add({ productId: l.pid, expiry: l.expiry, qty: l.n, received: l.n, cost, supplier: sup ? sup.name : po.supplier, supplierId: po.supplierId, poId: id, by: Lock.role(), added: now });
      await db.products.update(l.pid, l.price ? { cost, price: round2(l.price) } : { cost });
      got.push({ productId: l.pid, pieces: l.n, expiry: l.expiry, batchId });
    }
    po.deliveries.push({ date: now, by: Lock.role(), remarks, items: got });
    const done = po.items.every(i => receivedOf(po, i.productId) >= i.pieces);
    await db.purchaseOrders.update(id, { deliveries: po.deliveries, status: done ? "received" : "partial", updated: now });
  });
  el("receiveDlg").close(); await refresh(); showDetail(id);
});

// ---------- Isara kahit kulang ----------
function openClose(po) {
  current = po;
  el("closeForm").reset();
  el("closeInfo").textContent = `${poNo(po.id)} will be marked received with the items that came. The rest will no longer be expected.`;
  open(el("closeDlg"));
}
onSubmit(el("closeForm"), async () => {
  const id = current.id, note = el("closeForm").elements.note.value.trim();
  await db.transaction("rw", db.purchaseOrders, async () => {
    if ((await db.purchaseOrders.get(id)).status !== "partial") throw new Error("Only partially received orders can be closed.");
    await db.purchaseOrders.update(id, { status: "received", closedShort: true, closeNote: note, updated: new Date().toISOString() });
  });
  el("closeDlg").close(); await refresh(); showDetail(id);
});

// Galing sa Suppliers: #new=<supplier id> o #po=<PO id>
function fromHash() {
  const [, key, val] = location.hash.match(/^#(new|po)=(\d+)$/) || [];
  if (!key) return;
  history.replaceState(null, "", location.pathname);
  document.querySelectorAll("dialog[open]:not(.lock)").forEach(d => d.close());
  if (key === "po") showDetail(Number(val));
  else if (isManager()) openPO(null, Number(val));
}
addEventListener("hashchange", () => refresh().then(fromHash));
refresh().then(fromHash).catch(e => { el("list").textContent = "❌ Could not open the database: " + e.message; });
