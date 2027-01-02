let orders = [], suppliers = [], products = [], prices = [], tab = "all", current = null, editing = null;
const num = v => { const s = String(v).replace(/,/g, "").trim(); return s === "" ? null : Number(s); };
const isWhole = n => Number.isInteger(n) && n >= 0;
const pf = el("poForm").elements, rf = el("receiveForm").elements;
const dateOnly = d => new Date(d.length === 10 ? d + "T00:00" : d).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
const productById = id => products.find(p => p.id === id);
const supplierById = id => suppliers.find(s => s.id === id);
const supplierName = po => (supplierById(po.supplierId) || {}).name || po.supplier;
const medName = id => { const p = productById(id); return p ? productName(p) : "Deleted medicine"; };
const unitSize = (p, unit) => unit === "box" ? p.perBox : unit === "banig" ? p.perBanig : 1;
const statusTag = po => make("span", { className: "tag " + PO_STATUS[po.status][0], textContent: PO_STATUS[po.status][1] });
const receivedOf = (po, pid) => po.deliveries.reduce((n, d) => n + d.items.filter(i => i.productId === pid).reduce((m, i) => m + i.pieces, 0), 0);
const editable = po => po.status === "ordered" && !po.deliveries.length;
const qtyText = i => i.unit === "piece" ? countText(productById(i.productId), i.pieces) : `${i.unitQty} ${unitLower(null, i.unit)}${i.unitQty === 1 ? "" : i.unit === "box" ? "es" : "s"} (${countText(productById(i.productId), i.pieces)})`;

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
  const found = orders.filter(o => (!sid || o.supplierId === sid) && (!q || supplierName(o).toLowerCase().includes(q) || (digits && Number(poNo(o).replace(/\D/g, "")) === digits)));
  el("tabs").replaceChildren(...[["all", "All"], ...Object.entries(PO_STATUS).map(([k, v]) => [k, v[1]])].map(([k, label]) => {
    const b = make("button", { type: "button", textContent: `${label} ${k === "all" ? found.length : found.filter(o => o.status === k).length}` });
    b.setAttribute("aria-pressed", k === tab);
    b.onclick = () => { tab = k; render(); };
    return b;
  }));
  const shown = found.filter(o => tab === "all" || o.status === tab);
  el("list").replaceChildren(...shown.map(o => {
    const b = make("button", { className: "item" },
      make("span", {}, make("b", { textContent: `${poNo(o)} · ${supplierName(o)}` }),
        make("small", { textContent: `Ordered ${dateOnly(o.date)}` }), statusTag(o)),
      make("span", {}, make("b", { textContent: peso(o.total) }), make("small", { textContent: `${o.items.length} item(s)` })));
    b.onclick = () => showDetail(o.id);
    return b;
  }));
  if (!shown.length) el("list").append(make("p", { className: "card", textContent: orders.length ? "No purchase orders match." : "No purchase orders yet. Tap “+ New purchase order” to start." }));
}

// ---------- Gumawa o mag-edit ng PO ----------
const catalog = sid => prices.filter(x => x.supplierId === sid).map(sp => ({ sp, p: productById(sp.productId) }))
  .filter(x => x.p && (!x.p.archived || (editing && editing.items.some(i => i.productId === x.p.id))))
  .sort((a, b) => productName(a.p).localeCompare(productName(b.p)));

function openPO(po, supplierId) {
  editing = po;
  el("poForm").reset();
  el("poTitle").textContent = po ? "Edit " + poNo(po) : "New purchase order";
  el("poSave").textContent = po ? "Save changes" : "Create purchase order";
  const keep = po && po.supplierId;
  pf.supplier.replaceChildren(make("option", { value: "", textContent: "Choose a supplier" }),
    ...suppliers.filter(s => !s.archived || s.id === keep).map(s => make("option", { value: s.id, textContent: s.name })));
  pf.supplier.value = keep || supplierId || "";
  pf.date.value = po ? po.date : today();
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
  if (sel.refreshSearch) sel.refreshSearch();
}
function addLine(item) {
  const med = make("select", { className: "med" }), unit = make("select", { className: "unit" });
  const qty = make("input", { className: "qty", inputMode: "numeric", value: item ? item.unitQty : "" });
  med.setAttribute("aria-label", "Medicine"); unit.setAttribute("aria-label", "Unit"); qty.setAttribute("aria-label", "Quantity");
  const tr = make("tr", {}, make("td", {}, med), make("td", {}, unit), make("td", {}, qty),
    make("td", { className: "num nowrap price" }), make("td", { className: "num nowrap" }, make("span", { className: "sub" }), make("small", { className: "pcs", style: "display:block" })),
    make("td", {}, make("button", { type: "button", textContent: "Remove", onclick: () => {
      if (el("lines").children.length > 1) tr.remove(); else { med.value = ""; med.refreshSearch(); qty.value = ""; }
      update();
    } })));
  searchable(med, "Medicine");
  el("lines").append(tr);
  fillMeds(tr);
  if (item) { med.value = item.productId; med.refreshSearch(); updateLine(tr); unit.value = item.unit; }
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
  tr.querySelector(".price").textContent = sp ? `${peso(cost)} / ${unitLower(p, unit.value)}` : "";
  tr.querySelector(".sub").textContent = sp ? peso(sub) : "";
  tr.querySelector(".pcs").textContent = sp && unit.value !== "piece" && qty > 0 ? countText(p, qty * unitSize(p, unit.value)) : "";
  return sub;
}
function update() { el("poTotal").textContent = peso(round2([...el("lines").children].reduce((n, tr) => n + updateLine(tr), 0))); }

onSubmit(el("poForm"), async () => {
  const s = supplierById(Number(pf.supplier.value));
  if (!s) throw new Error("Choose a supplier.");
  if (!pf.date.value) pf.date.value = today();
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
  const d = { supplierId: s.id, supplier: s.name, date: pf.date.value, items, total: round2(items.reduce((n, i) => n + i.subtotal, 0)), updated: new Date().toISOString() };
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
  const s = supplierById(po.supplierId) || {};
  const btn = (text, cls, fn) => make("button", { type: "button", className: cls, textContent: text, onclick: fn });
  const go = fn => () => { el("detailDlg").close(); fn(); };
  const info = (label, value) => make("tr", {}, make("th", { textContent: label }), make("td", {}, value || make("span", { className: "muted", textContent: "Not set" })));
  const th = (t, n) => make("th", { className: n ? "num" : "", textContent: t });
  const closed = po.status === "cancelled" || po.closedShort;

  box.replaceChildren(...[
    make("img", { src: "./logo.png", alt: "Mar N Tess Pharmacy", className: "sliplogo printonly" }),
    make("h2", { textContent: "Purchase order " + poNo(po) }),
    po.status === "partial" ? make("div", { className: "card notice noprint" },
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
          make("td", { className: "num", textContent: `${peso(i.unitCost)} / ${unitLower(productById(i.productId), i.unit)}` }),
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
      editable(po) ? btn("Cancel order", "danger", cancelPO) : null, make("span", { style: "flex:1" }),
      btn("View / Send PDF", "", () => openPdf(po)),
      editable(po) ? btn("Edit", "", go(() => openPO(po))) : null,
      btn("Close", "", () => el("detailDlg").close()),
      poOpen(po) ? btn("Receive delivery", "main", go(() => openReceive(po))) : null)].filter(Boolean));
  if (!el("detailDlg").open) el("detailDlg").showModal();
}

// ---------- PDF para sa supplier: ang inorder lang, walang "received" ----------
let pdfFile = null;
const loadPdf = () => window.jspdf ? Promise.resolve() : new Promise((ok, no) => { const s = make("script", { src: "./jspdf.min.js" }); s.onload = ok; s.onerror = () => no(new Error("Could not load the PDF maker.")); document.head.append(s); });
const unitOnly = i => qtyText(i);
async function makePdf(po) {
  await loadPdf();
  const doc = new window.jspdf.jsPDF({ unit: "mm", format: "a4" }), s = supplierById(po.supplierId) || {}, L = 15, R = 195;
  const money = n => "PHP " + Number(n).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); // walang peso sign ang font ng PDF
  const text = (t, x, y, o = {}) => { doc.setFont("helvetica", o.bold ? "bold" : "normal"); doc.setFontSize(o.size || 10); doc.setTextColor(o.color || "#17301f"); doc.text(t, x, y, { align: o.align || "left" }); };
  const img = new Image(); img.src = "./logo.png"; await img.decode();
  doc.addImage(img, "PNG", L, 12, 64, 64 * img.naturalHeight / img.naturalWidth);
  text("PURCHASE ORDER", R, 19, { bold: true, size: 16, color: "#0a7f49", align: "right" }); text(poNo(po), R, 26, { bold: true, size: 12, align: "right" });
  doc.setDrawColor("#0a7f49").setLineWidth(.8).line(L, 33, R, 33); doc.setDrawColor("#b90310").setLineWidth(.5).line(L, 34.4, R, 34.4);
  let y = 43;
  for (const [k, v] of [["Supplier", supplierName(po)], ["Contact", [s.contact, s.phone, s.email].filter(Boolean).join(" / ")], ["Address", s.address], ["Order date", dateOnly(po.date)]]) if (v) {
    const lines = doc.splitTextToSize(String(v).replace(/\n/g, ", "), 145); text(k, L, y, { color: "#4f6657" }); text(lines, L + 28, y, { bold: k === "Supplier" }); y += 6 * lines.length;
  }
  const head = () => { doc.setFillColor("#e9f6ee").rect(L, y - 5, R - L, 8, "F"); const h = { bold: true, size: 9, color: "#0a7f49" }; text("#", L + 2, y, h); text("Medicine", L + 10, y, h); text("Quantity", 131, y, { ...h, align: "right" }); text("Cost", 163, y, { ...h, align: "right" }); text("Subtotal", R - 2, y, { ...h, align: "right" }); y += 9; };
  y += 5; head();
  po.items.forEach((i, n) => {
    const name = doc.setFont("helvetica", "normal").setFontSize(10).splitTextToSize(medName(i.productId), 78), q = doc.splitTextToSize(unitOnly(i), 34), h = Math.max(name.length, q.length, 2) * 4.6 + 2.5;
    if (y + h > 275) { doc.addPage(); y = 20; head(); }
    text(String(n + 1), L + 2, y); text(name, L + 10, y); text(q, 131, y, { align: "right" }); text([money(i.unitCost), "/ " + unitLower(productById(i.productId), i.unit)], 163, y, { align: "right" }); text(money(i.subtotal), R - 2, y, { align: "right" });
    y += h; doc.setDrawColor("#dcebe1").setLineWidth(.2).line(L, y - 4.5, R, y - 4.5);
  });
  if (y > 265) { doc.addPage(); y = 20; }
  text("Total", 131, y + 4, { bold: true, size: 12, align: "right" }); text(money(po.total), R - 2, y + 4, { bold: true, size: 12, color: "#b90310", align: "right" });
  const pages = doc.getNumberOfPages(); for (let p = 1; p <= pages; p++) { doc.setPage(p); text(`Mar N Tess Pharmacy · ${poNo(po)} · Page ${p} of ${pages}`, 105, 288, { size: 8, color: "#4f6657", align: "center" }); }
  const name = `${poNo(po)} ${supplierName(po)}`.replace(/[^\p{L}\p{N} _-]/gu, "").replace(/ +/g, " ").trim() + ".pdf";
  return new File([doc.output("blob")], name, { type: "application/pdf" });
}
async function openPdf(po) {
  const s = supplierById(po.supplierId) || {}, send = el("pdfSend"), cell = (t, n) => make("td", { className: n ? "num" : "", textContent: t }), th = (t, n) => make("th", { className: n ? "num" : "", textContent: t });
  const line = (k, v) => v ? make("p", {}, make("small", { textContent: k + ": " }), v) : null;
  el("pdfPaper").replaceChildren(...[make("img", { src: "./logo.png", alt: "Mar N Tess Pharmacy", className: "sliplogo" }), make("h2", { textContent: "Purchase order " + poNo(po) }),
    line("Supplier", supplierName(po)), line("Contact", [s.contact, s.phone, s.email].filter(Boolean).join(" / ")), line("Address", s.address), line("Order date", dateOnly(po.date)),
    make("div", { className: "scroll" }, make("table", {}, make("thead", {}, make("tr", {}, th("Medicine"), th("Quantity", 1), th("Cost", 1), th("Subtotal", 1))),
      make("tbody", {}, ...po.items.map(i => make("tr", {}, cell(medName(i.productId)), cell(unitOnly(i), 1), cell(`${peso(i.unitCost)} / ${unitLower(productById(i.productId), i.unit)}`, 1), cell(peso(i.subtotal), 1)))),
      make("tfoot", {}, make("tr", {}, make("th", { colSpan: 3, textContent: `Total (${po.items.length} item${po.items.length === 1 ? "" : "s"})` }), make("th", { className: "num", textContent: peso(po.total) })))))].filter(Boolean));
  el("pdfError").textContent = ""; pdfFile = null; send.disabled = true; send.textContent = "Preparing PDF...";
  el("pdfDlg").showModal(); el("pdfDlg").scrollTop = 0;
  try { const f = await makePdf(po); if (current !== po) return; pdfFile = f; send.disabled = false; send.textContent = "Send PDF"; } catch (e) { el("pdfError").textContent = e.message; send.textContent = "Send PDF"; }
}
el("pdfSend").onclick = async () => {
  try {
    if (navigator.maxTouchPoints > 0 && navigator.canShare && navigator.canShare({ files: [pdfFile] })) return await navigator.share({ files: [pdfFile] });
    const url = URL.createObjectURL(pdfFile), a = make("a", { href: url, download: pdfFile.name });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (e) { if (e.name !== "AbortError") el("pdfError").textContent = e.message; }
};

async function cancelPO() {
  const po = current;
  if (!confirm(`Cancel ${poNo(po)}? This cannot be undone.`)) return;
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
  el("receiveInfo").textContent = `${poNo(po)} · ${supplierName(po)}`;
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
    if (price !== null && !(Number.isFinite(price) && price > 0)) throw new Error(name + ": enter a valid selling price.");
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
  el("closeInfo").textContent = `${poNo(po)} will be marked received with the items that came. The rest will no longer be expected.`;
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
  else openPO(null, Number(val));
}
addEventListener("hashchange", () => refresh().then(fromHash));
window.onSynced = refresh;
refresh().then(fromHash).catch(e => { el("list").textContent = "❌ Could not open the database: " + e.message; });
