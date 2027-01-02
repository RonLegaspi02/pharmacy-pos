let suppliers = [], products = [], prices = [], deliveries = [], orders = [], current = null, currentPrice = null;
const num = v => { const s = String(v).replace(/,/g, "").trim(); return s === "" ? null : Number(s); };
const isMoney = n => Number.isFinite(n) && n >= 0;
const NAME_OK = /^\p{L}[\p{L} .'-]*$/u, EMAIL_OK = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const sf = el("supplierForm").elements, pf = el("priceForm").elements;
const dateOnly = d => new Date(d).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
const productById = id => products.find(p => p.id === id);
const fullName = productName;

document.querySelectorAll("[data-close]").forEach(b => b.onclick = () => b.closest("dialog").close());
el("search").oninput = render;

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
  let batches;
  [suppliers, products, prices, batches, orders] = await Promise.all([db.suppliers.toArray(), db.products.toArray(), db.supplierPrices.toArray(), db.batches.toArray(), db.purchaseOrders.toArray()]);
  orders.sort((a, b) => b.id - a.id);
  suppliers = suppliers.filter(s => !s.archived).sort(byName);
  deliveries = batches.filter(b => b.supplierId).sort((a, b) => (b.added || "").localeCompare(a.added || ""));
  render();
}

function render() {
  const words = el("search").value.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = suppliers.filter(s => words.every(w => [s.name, s.contact, s.phone, s.email].join(" ").toLowerCase().includes(w)));
  el("list").replaceChildren(...shown.map(s => {
    const priced = prices.filter(x => x.supplierId === s.id).length, last = deliveries.find(b => b.supplierId === s.id && b.added);
    const b = make("button", { className: "item" },
      make("span", {}, make("b", { textContent: s.name }), make("small", { textContent: [s.contact, s.phone, s.email].filter(Boolean).join(" · ") || "No contact details yet" })),
      make("span", {}, make("b", { textContent: `${priced} priced` }), make("small", { textContent: last ? "Last delivery " + dateOnly(last.added) : "No deliveries yet" })));
    b.onclick = () => showDetail(s.id);
    return b;
  }));
  if (!shown.length) el("list").append(make("p", { className: "card", textContent: suppliers.length ? "No results found." : "No suppliers yet. Tap “+ New supplier” to start." }));
}

// ---------- Magdagdag o mag-edit ng supplier ----------
function openSupplier(s) {
  current = s;
  el("supplierForm").reset();
  el("supplierTitle").textContent = s ? "Edit supplier" : "New supplier";
  el("supplierSave").textContent = s ? "Save changes" : "Add supplier";
  if (s) for (const k of ["name", "contact", "phone", "email", "address"]) sf[k].value = s[k] || "";
  open(el("supplierDlg"));
}
el("add").onclick = () => openSupplier(null);

const checkContact = d => {
  if (d.contact && !NAME_OK.test(d.contact)) throw new Error("Contact person: letters, spaces, hyphens, apostrophes, and periods only. No numbers.");
  if (d.phone && !/^[\d+()\-\s]{7,}$/.test(d.phone)) throw new Error("Enter a valid phone number.");
  if (d.email && !EMAIL_OK.test(d.email)) throw new Error("Enter a valid email address.");
};
onSubmit(el("supplierForm"), async () => {
  const d = {};
  for (const k of ["name", "contact", "phone", "email"]) d[k] = sf[k].value.trim().replace(/\s+/g, " ");
  d.address = sf.address.value.trim();
  if (!d.name) throw new Error("Enter the company name.");
  checkContact(d);
  if (suppliers.some(x => x.id !== (current && current.id) && x.name.toLowerCase() === d.name.toLowerCase())) throw new Error("A supplier with that name already exists.");
  let id;
  if (current) {
    id = current.id;
    await db.transaction("rw", db.suppliers, db.batches, async () => {
      await db.suppliers.update(id, d);
      // Palitan din ang pangalang nakatala sa mga stock na galing sa supplier na ito
      if (d.name !== current.name) await db.batches.filter(b => b.supplierId === id).modify({ supplier: d.name });
    });
  } else id = await db.suppliers.add({ ...d, added: new Date().toISOString() });
  el("supplierDlg").close(); await refresh(); showDetail(id);
});

// Contact details sa mismong detalye ng supplier: nase-save pagkatapos i-type ang bawat isa.
function contactFields(s) {
  const note = make("p", { className: "saveNote", textContent: "Type to change. It saves by itself." }); note.setAttribute("role", "status");
  const field = (key, label, tag, props) => {
    const input = make(tag, { value: s[key] || "", autocomplete: "off", placeholder: "Not set", ...props });
    input.onchange = async () => {
      const value = key === "address" ? input.value.trim() : input.value.trim().replace(/\s+/g, " ");
      try {
        checkContact({ [key]: value });
        await db.suppliers.update(s.id, { [key]: value });
        input.value = s[key] = value; input.removeAttribute("aria-invalid"); note.className = "saveNote good"; note.textContent = label + " saved.";
        await refresh();
      } catch (e) { input.setAttribute("aria-invalid", "true"); note.className = "saveNote bad"; note.textContent = e.message + " Not saved."; }
    };
    return make("label", {}, label, input);
  };
  return make("div", { id: "contactFields" }, make("div", { className: "two" },
    field("contact", "Contact person", "input", { maxLength: 50 }), field("phone", "Phone", "input", { type: "tel", maxLength: 30 }),
    field("email", "Email", "input", { type: "email", maxLength: 100, autocapitalize: "off" }), field("address", "Address", "textarea", { rows: 1, maxLength: 1000 })), note);
}

// ---------- Detalye: profile, price list, deliveries ----------
function showDetail(id) {
  const s = current = suppliers.find(x => x.id === id), box = el("detail");
  if (!s) return el("detailDlg").close();
  const btn = (text, cls, fn) => make("button", { type: "button", className: cls, textContent: text, onclick: fn });
  const go = fn => () => { el("detailDlg").close(); fn(); };
  const closeBtn = btn("Close", "", () => el("detailDlg").close());
  const table = (heads, rows) => make("div", { className: "scroll" }, make("table", {},
    make("thead", {}, make("tr", {}, ...heads.map(h => make("th", { className: h.endsWith(" ") ? "num" : "", textContent: h.trim() })))),
    make("tbody", {}, ...rows)));

  const list = prices.filter(x => x.supplierId === id).map(x => ({ ...x, p: productById(x.productId) })).filter(x => x.p)
    .sort((a, b) => productName(a.p).localeCompare(productName(b.p)));
  const recent = deliveries.filter(b => b.supplierId === id).slice(0, 10), pos = orders.filter(o => o.supplierId === id).slice(0, 10);

  box.replaceChildren(...[
    make("h2", { textContent: s.name }),
    make("h3", { textContent: "Company profile" }),
    contactFields(s),

    make("div", { className: "line" }, make("h3", { textContent: "Price list" }), btn("+ Set price", "", go(() => openPrice(s, null)))),
    make("p", { className: "muted", textContent: "What this supplier charges us. It fills in the cost when you add stock from them." }),
    list.length ? table(["Medicine", "Piece ", "Blister pack ", "Box ", ""], list.map(x => make("tr", {},
      make("td", {}, make("span", { textContent: fullName(x.p) }), x.p.archived ? make("span", { className: "tag", textContent: "Hidden" }) : null,
        make("small", { style: "display:block", textContent: "Updated " + dateOnly(x.updated) })),
      make("td", { className: "num", textContent: peso(x.price) }),
      make("td", { className: "num", textContent: x.p.perBanig ? peso(supplierCost(x, x.p, "banig")) : "—" }),
      make("td", { className: "num", textContent: x.p.perBox ? peso(supplierCost(x, x.p, "box")) : "—" }),
      make("td", { className: "num" }, btn("Edit", "", go(() => openPrice(s, x)))))))
      : make("p", { className: "muted", textContent: "No prices yet." }),

    make("div", { className: "line" }, make("h3", { textContent: "Recent purchase orders" }), make("a", { className: "button", href: "./purchase-orders.html#new=" + id, textContent: "+ New purchase order" })),
    pos.length ? table(["PO number", "Order date", "Total ", "Status", ""], pos.map(o => make("tr", {},
      make("td", { className: "nowrap", textContent: poNo(o) }),
      make("td", { className: "nowrap", textContent: dateOnly(o.date + "T00:00") }),
      make("td", { className: "num", textContent: peso(o.total) }),
      make("td", {}, make("span", { className: "tag " + PO_STATUS[o.status][0], textContent: PO_STATUS[o.status][1] })),
      make("td", { className: "num" }, make("a", { className: "button", href: "./purchase-orders.html#po=" + o.id, textContent: "View" })))))
      : make("p", { className: "muted", textContent: "No purchase orders for this supplier yet." }),

    make("h3", { textContent: "Recent deliveries" }),
    recent.length ? table(["Date", "Medicine", "Pieces received ","Cost / piece ", "Total "], recent.map(b => {
      const p = productById(b.productId), qty = b.received ?? b.qty;
      return make("tr", {},
        make("td", { className: "nowrap", textContent: b.added ? dateOnly(b.added) : "—" }),
        make("td", { textContent: p ? fullName(p) : "Deleted medicine" }),
        make("td", { className: "num", textContent: qty }),
        make("td", { className: "num", textContent: b.pending ? "No cost yet" : peso(b.cost) }),
        make("td", { className: "num", textContent: b.pending ? "—" : peso(round2(b.cost * qty)) }));
    })) : make("p", { className: "muted", textContent: "No stock has been added from this supplier yet." }),

    make("div", { className: "row actions" },
      btn("Delete", "danger", go(() => askDelete(s))), make("span", { style: "flex:1" }),
      closeBtn, btn("Edit", "main", go(() => openSupplier(s))))]);
  if (!el("detailDlg").open) { el("detailDlg").showModal(); closeBtn.focus({ preventScroll: true }); el("detailDlg").scrollTop = 0; }
}

// ---------- Price list ----------
function priceRows() {
  el("priceNote").textContent = `What this supplier charges for one ${soldBy(productById(Number(pf.product.value)))[1]}.`;
}
pf.product.onchange = priceRows;
searchable(pf.product, "Medicine");

function openPrice(s, row) {
  current = s; currentPrice = row;
  el("priceForm").reset();
  el("priceTitle").textContent = row ? "Edit price" : "Set price";
  el("priceSupplier").textContent = s.name;
  el("priceRemove").hidden = !row;
  const taken = new Set(prices.filter(x => x.supplierId === s.id).map(x => x.productId));
  const choices = row ? [row.p] : products.filter(p => !p.archived && !taken.has(p.id)).sort((a, b) => productName(a).localeCompare(productName(b)));
  pf.product.replaceChildren(...(row ? [] : [make("option", { value: "", textContent: choices.length ? "Choose a medicine" : "All medicines already have a price" })]),
    ...choices.map(p => make("option", { value: p.id, textContent: fullName(p) })));
  pf.product.disabled = !!row;
  if (row) { pf.product.value = row.productId; pf.price.value = row.price; }
  priceRows(); pf.product.refreshSearch();
  open(el("priceDlg"));
  if (row) pf.price.focus();
}

onSubmit(el("priceForm"), async () => {
  const p = productById(Number(pf.product.value));
  if (!p) throw new Error("Choose a medicine.");
  const price = num(pf.price.value);
  if (!isMoney(price) || !price) throw new Error("Enter the cost price.");
  const d = { price: Math.round(price * 10000) / 10000, updated: new Date().toISOString() };
  // Ang dating presyo ng banig o box ay para sa dating puhunan, kaya hindi na ito tama kapag nagbago ang puhunan.
  if (!currentPrice || d.price !== currentPrice.price) d.priceBanig = d.priceBox = 0;
  if (currentPrice) await db.supplierPrices.update(currentPrice.id, d);
  else await db.supplierPrices.add({ supplierId: current.id, productId: p.id, ...d });
  el("priceDlg").close(); await refresh(); showDetail(current.id);
});

el("priceRemove").onclick = async () => {
  if (!confirm(`Remove ${fullName(currentPrice.p)} from this price list?`)) return;
  await db.supplierPrices.delete(currentPrice.id);
  el("priceDlg").close(); await refresh(); showDetail(current.id);
};

// ---------- Delete ----------
// May bukas na PO: bawal. Walang stock o PO na galing dito: tuluyang buburahin. Mayroon: itatago lang para manatili ang pangalan.
function askDelete(s) {
  current = s;
  const open_ = orders.filter(o => o.supplierId === s.id && poOpen(o)).length;
  if (open_) return alert(`${s.name} has ${open_} open purchase order(s). Receive, close, or cancel them first, then delete the supplier.`);
  const used = deliveries.filter(b => b.supplierId === s.id).length + orders.filter(o => o.supplierId === s.id).length;
  el("deleteInfo").textContent = used
    ? `${s.name} can no longer be chosen for stock or purchase orders, and its price list will be removed. Its name stays on its past stock records and purchase orders.`
    : `${s.name} and its price list will be removed. This cannot be undone.`;
  open(el("deleteDlg"));
}
el("deleteYes").onclick = async () => {
  const s = current, btn = el("deleteYes");
  if (btn.disabled) return;
  btn.disabled = true;
  try {
    await db.transaction("rw", db.suppliers, db.supplierPrices, db.batches, db.purchaseOrders, async () => {
      const pos = await db.purchaseOrders.where("supplierId").equals(s.id).toArray();
      if (pos.some(poOpen)) throw new Error("This supplier has open purchase orders. Receive, close, or cancel them first.");
      const used = pos.length + await db.batches.filter(b => b.supplierId === s.id).count();
      await db.supplierPrices.where("supplierId").equals(s.id).delete();
      if (used) await db.suppliers.update(s.id, { archived: true }); else await db.suppliers.delete(s.id);
    });
    el("deleteDlg").close(); await refresh();
  } catch (e) { el("deleteDlg").querySelector(".error").textContent = e.message; } finally { btn.disabled = false; }
};

window.onSynced = refresh;
refresh().catch(e => { el("list").textContent = "❌ Could not open the database: " + e.message; });
