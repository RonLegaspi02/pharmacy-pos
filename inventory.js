let reviewing = null; // delivery ng staff na nilalagyan ng puhunan
let items = [], filter = "all", current = null, currentBatch = null, editing = false;
let suppliers = [], supplierPrices = [], autoCost = false; // autoCost: galing sa price list ang cost, hindi tinype
const num = v => { const s = String(v).replace(/,/g, "").trim(); return s === "" ? null : Number(s); };
const isWhole = n => Number.isInteger(n) && n >= 0;
const isMoney = n => Number.isFinite(n) && n >= 0;
const pf = el("productForm").elements, sf = el("stockForm").elements, af = el("adjustForm").elements;
const expiryText = d => new Date(d + "T00:00").toLocaleDateString("en-PH", { month: "short", year: "numeric" });

document.querySelectorAll("[data-close]").forEach(b => b.onclick = () => b.closest("dialog").close());
el("search").oninput = render;
el("filters").onclick = e => {
  if (!e.target.dataset.f) return;
  filter = e.target.dataset.f;
  for (const b of el("filters").children) b.setAttribute("aria-pressed", b === e.target);
  render();
};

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
  [items, suppliers, supplierPrices] = await Promise.all([loadInventory(), db.suppliers.toArray(), db.supplierPrices.toArray()]);
  suppliers.sort(byName);
  el("filters").querySelector('[data-f=pending]').hidden = !items.some(p => p.pending) && filter !== "pending";
  el("cats").replaceChildren(...[...new Set(items.map(p => p.category).filter(Boolean))].map(c => make("option", { value: c })));
  render();
}
function tags(p) {
  const t = [];
  if (p.rx) t.push(["", "Rx"]);
  if (p.low) t.push(["warn", p.stock ? "Low stock" : "Out of stock"]);
  if (p.pending) t.push(["warn", "Needs cost and price"]);
  if (p.near) t.push(["warn", "Expiring soon"]);
  if (p.short) t.push(["bad", `Short by ${p.short}: count the stock`]);
  if (p.expired) t.push(["bad", `${p.expired} expired`]);
  return t.map(([c, s]) => make("span", { className: "tag " + c, textContent: s }));
}
// Sort: i-tap ang heading; i-tap ulit para baligtarin. Ang walang laman ay laging nasa dulo.
const UNIT_MG = { mcg: .001, ug: .001, "µg": .001, mg: 1, g: 1000 };
const strengthParts = s => [...String(s || "").toLowerCase().matchAll(/([\d.,]+)\s*(mcg|µg|ug|mg|g|ml|iu|%)?/g)].map(m => Number(m[1].replace(/,/g, "")) * (UNIT_MG[m[2]] || 1)).filter(Number.isFinite);
const SORTS = { name: p => productName(p).toLowerCase(), strength: p => strengthParts(p.strength), category: p => (p.category || "").toLowerCase(), stock: p => p.stock, price: p => p.price || "" };
const isBlank = v => v === "" || (Array.isArray(v) && !v.length);
function compare(a, b) {
  if (Array.isArray(a)) { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] ?? -1) - (b[i] ?? -1); if (d) return d; } return 0; }
  return typeof a === "number" ? a - b : a.localeCompare(b, "en", { numeric: true });
}
let [sortBy, sortDir] = (local.get("stockSort") || "name 1").split(" "); sortDir = Number(sortDir) === -1 ? -1 : 1; if (!SORTS[sortBy]) sortBy = "name";
const sortItems = list => list.map(p => [SORTS[sortBy](p), SORTS.name(p), p]).sort(([a, an], [b, bn]) => isBlank(a) - isBlank(b) || (isBlank(a) ? 0 : compare(a, b) * sortDir) || compare(an, bn)).map(x => x[2]);
function showSort() {
  for (const b of el("sorts").querySelectorAll("button")) {
    const on = b.dataset.s === sortBy; b.classList.toggle("on", on); b.dataset.dir = on ? (sortDir === 1 ? "up" : "down") : "";
    b.setAttribute("aria-label", `Sort by ${b.textContent.toLowerCase()}${on ? (sortDir === 1 ? ", ascending" : ", descending") : ""}`);
  }
}
el("sorts").onclick = e => {
  const key = e.target.dataset.s; if (!key) return;
  sortDir = key === sortBy ? -sortDir : 1; sortBy = key;
  local.set("stockSort", sortBy + " " + sortDir); showSort(); render();
};
showSort();
function render() {
  const words = el("search").value.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = sortItems(items.filter(p => (filter === "all" || p[filter]) &&
    words.every(w => [p.generic, p.brand, p.strength, p.form, p.category].join(" ").toLowerCase().includes(w))));
  el("list").replaceChildren(...shown.map(p => {
    const b = make("button", { className: "item" },
      make("span", {}, make("b", { textContent: productName(p) }), make("small", { textContent: p.category || "" }), ...tags(p)),
      make("span", {}, make("b", { textContent: countText(p, p.stock) })), make("span", {}, make("span", { textContent: p.price ? peso(p.price) + " / " + soldBy(p)[1] : "No price yet" })));
    b.onclick = () => showDetail(p.id);
    return b;
  }));
  if (!shown.length) el("list").append(make("p", { className: "card", textContent: items.length ? "No results found." : "No medicines yet. Tap “+ New medicine” to start." }));
}

// Tubo <-> presyo: baguhin ang isa, kusang susunod ang isa.
function linkPrice(f, getCost) {
  f.markup.oninput = () => { const c = getCost(), m = num(f.markup.value); if (c && Number.isFinite(m)) f.price.value = round2(c * (1 + m / 100)); };
  f.price.oninput = () => { const c = getCost(), p = num(f.price.value); f.markup.value = c && Number.isFinite(p) ? round2((p / c - 1) * 100) : ""; };
}
// Ang eksaktong puhunan (hal. 1,037.74 ÷ 100) ay hindi binabago kung hindi ginalaw ang field.
const formCost = () => { const c = num(pf.cost.value); return editing && current.cost && c === round2(current.cost) ? current.cost : isMoney(c) ? c : 0; };
linkPrice(pf, formCost);
let markupFirst = false; // tubo ang huling tinype, kaya presyo ang susunod kapag binago ang puhunan
pf.markup.addEventListener("input", () => { markupFirst = pf.markup.value !== ""; });
pf.price.addEventListener("input", () => { markupFirst = false; });
pf.cost.oninput = () => { if (markupFirst) pf.markup.oninput(); else pf.price.oninput(); };
const FORMS = ["Tablet", "Chewable Tablet", "Capsule", "Syrup", "Suspension", "Drops", "Gummies", "Solution", "Powder", "Cream", "Ointment", "Gel", "Lotion", "Spray", "Inhaler", "Patch", "Suppository", "Injection"];
const FORM_UNIT = { Syrup: "bottle", Suspension: "bottle", Drops: "bottle", Gummies: "bottle", Solution: "bottle", Lotion: "bottle", Spray: "bottle", Powder: "sachet", Cream: "tube", Ointment: "tube", Gel: "tube", Injection: "vial" };
pf.soldBy.replaceChildren(...Object.entries(SOLD_BY).map(([k, [name]]) => make("option", { value: k, textContent: name })));
let unitChosen = false; // pinili na ng user ang "Sold by"
function showUnit() {
  const [, one, many] = SOLD_BY[pf.soldBy.value];
  for (const l of el("productForm").querySelectorAll("[data-blister]")) l.hidden = one !== "piece" && !pf.perBanig.value;
  el("perBoxLabel").textContent = many[0].toUpperCase() + many.slice(1) + " per box";
  el("costNote").textContent = `Cost price is what the pharmacy pays for one ${one}. Selling price is what customers pay for one ${one}. Stock is counted the same way.` +
    (editing ? " Changing the cost here does not change the cost of stock already added." : " If you only know the cost per box, leave the cost blank and enter it in the next step.");
}
pf.soldBy.onchange = () => { unitChosen = true; showUnit(); };
pf.form.onchange = () => { if (!unitChosen) pf.soldBy.value = FORM_UNIT[pf.form.value] || "piece"; showUnit(); };

function openProduct(p) {
  editing = !!p; current = p; markupFirst = false;
  el("productForm").reset();
  el("productTitle").textContent = p ? "Edit medicine" : "New medicine";
  el("productSave").textContent = p ? "Save changes" : "Add medicine";
  // Ang dating na-type na form na wala sa listahan ay pinapanatili. Ang "Bottle" ay lalagyan, hindi form.
  const old = p ? (p.form || "").trim() : "", bottle = /^bottle$/i.test(old), known = FORMS.find(f => f.toLowerCase() === old.toLowerCase());
  pf.form.replaceChildren(make("option", { value: "", textContent: "Choose the form" }), ...(old && !known && !bottle ? [old] : []).concat(FORMS).map(f => make("option", { value: f, textContent: f })), make("option", { value: "none", textContent: "Not a medicine" }));
  pf.form.value = bottle ? (/gumm/i.test(p.brand + p.generic) ? "Gummies" : "") : p && !old ? "none" : known || old;
  pf.soldBy.value = p && SOLD_BY[p.soldBy] ? p.soldBy : bottle ? "bottle" : "piece";
  unitChosen = !!(p && p.soldBy);
  pf.reorder.value = p ? p.reorder || 0 : 5;
  if (p) {
    for (const k of ["generic", "brand", "strength", "category", "description", "perBanig", "perBox", "price", "priceBanig", "priceBox"]) pf[k].value = p[k] || "";
    pf.rx.value = p.rx ? "1" : "";
    pf.cost.value = p.cost ? round2(p.cost) : "";
    pf.price.oninput();
  }
  showUnit();
  open(el("productDlg"));
}
el("add").onclick = () => openProduct(null);

onSubmit(el("productForm"), async () => {
  const d = {};
  for (const k of ["generic", "brand", "strength", "form", "category", "description"]) d[k] = pf[k].value.trim();
  if (!d.generic && !d.brand) throw new Error("Enter the generic name or the brand name.");
  if (d.form === "none") d.form = "";
  d.soldBy = pf.soldBy.value;
  d.rx = pf.rx.value === "1";
  for (const [k, label] of [["perBanig", "Pieces per blister pack"], ["perBox", el("perBoxLabel").textContent], ["reorder", "Minimum stock"]]) {
    d[k] = num(pf[k].value) ?? 0;
    if (!isWhole(d[k])) throw new Error(label + ": whole numbers only.");
  }
  const same = items.find(x => x.id !== (current && current.id) &&
    ["generic", "brand", "strength", "form"].every(k => (x[k] || "").trim().toLowerCase() === d[k].toLowerCase()));
  if (same) throw new Error("This medicine is already on the list.");
  if (pf.cost.value.trim() && !isMoney(num(pf.cost.value))) throw new Error("Enter a valid cost price.");
  d.cost = formCost();
  d.price = num(pf.price.value) ?? 0;
  if (!isMoney(d.price) || (editing && current.price && !d.price)) throw new Error("Enter a valid selling price.");
  d.price = round2(d.price);
  for (const k of ["priceBanig", "priceBox"]) {
    d[k] = num(pf[k].value) ?? 0;
    if (!isMoney(d[k])) throw new Error("The blister pack or box price is not valid.");
  }
  if (editing) {
    await db.products.update(current.id, d);
    el("productDlg").close(); await refresh();
    return showDetail(current.id);
  }
  const id = await db.products.add(d);
  el("productDlg").close(); await refresh();
  openStock(items.find(x => x.id === id));
});

const unitSize = () => sf.unit.value === "box" ? current.perBox : sf.unit.value === "banig" ? current.perBanig : 1;
const stockCost = () => { const c = num(sf.cost.value); if (autoCost && current.cost && c === round2(current.cost * unitSize())) return current.cost; return isMoney(c) ? c / unitSize() : 0; };
linkPrice(sf, stockCost);
function openStock(p, batch = null) {
  current = p; reviewing = batch;
  el("stockForm").reset();
  el("stockName").textContent = productName(p);
  sf.unit.replaceChildren(make("option", { value: "piece", textContent: soldBy(p)[0] }));
  if (p.perBanig) sf.unit.append(make("option", { value: "banig", textContent: `Blister pack (${p.perBanig} pieces)` }));
  if (p.perBox) sf.unit.append(make("option", { value: "box", textContent: `Box (${countText(p, p.perBox)})` }));
  el("stockTitle").textContent = batch ? "Review delivery" : "Add stock";
  el("stockSave").textContent = batch ? "Save cost and price" : "Add stock";
  el("qtyRow").hidden = !!batch;
  if (batch) {
    el("stockName").textContent += ` · ${countText(p, batch.received)} received${batch.added ? " " + new Date(batch.added).toLocaleDateString("en-PH") : ""}`;
    sf.unit.value = batch.unit; if (!sf.unit.value) sf.unit.value = "piece";
    sf.expiry.value = batch.expiry.slice(0, 7);
  }
  // Ang mga aktibong supplier; kasama rin ang supplier ng delivery kahit na-delete na ito
  const keep = batch && batch.supplierId;
  sf.supplier.replaceChildren(make("option", { value: "", textContent: suppliers.some(s => !s.archived) ? "None" : "None (add suppliers in Suppliers)" }),
    ...suppliers.filter(s => !s.archived || s.id === keep).map(s => make("option", { value: s.id, textContent: s.name })));
  sf.supplier.value = keep || "";
  autoCost = false;
  sf.markup.value = p.cost ? round2((p.price / p.cost - 1) * 100) : "";
  sf.price.value = p.price || "";
  el("pieceCost").textContent = p.price ? `Current price: ${peso(p.price)} per ${soldBy(p)[1]}` : "";
  const fixed = [p.priceBanig && `blister pack ${peso(p.priceBanig)}`, p.priceBox && `box ${peso(p.priceBox)}`].filter(Boolean);
  el("fixedNote").textContent = fixed.length ? `These set prices will not change: ${fixed.join(", ")}. Use “Edit” to change them.` : "";
  fillCost();
  open(el("stockDlg"));
}
sf.cost.oninput = () => {
  const c = stockCost();
  el("pieceCost").textContent = (c ? `Cost: ${peso(c)} per ${soldBy(current)[1]}. ` : "") + (current.price ? `Current price: ${peso(current.price)}` : "");
  if (sf.markup.value !== "") sf.markup.oninput(); else sf.price.oninput();
};
sf.cost.addEventListener("input", () => { autoCost = false; el("supplierNote").textContent = ""; }); // tinype ng user
// Kusang nilalagay ang cost galing sa price list ng napiling supplier (kung hindi pa tinype ng user).
function fillCost() {
  const sp = supplierPrices.find(x => x.supplierId === Number(sf.supplier.value) && x.productId === current.id);
  const typed = sf.cost.value !== "" && !autoCost;
  el("supplierNote").textContent = "";
  if (sp && !typed) {
    sf.cost.value = supplierCost(sp, current, sf.unit.value); autoCost = true;
    el("supplierNote").textContent = "Cost filled in from this supplier’s price list. You can change it.";
  } else if (!sp && !typed && !reviewing && current.cost && !current.batches.length) { // bagong gamot na may puhunan na
    sf.cost.value = round2(current.cost * unitSize()); autoCost = true;
    el("supplierNote").textContent = "Cost filled in from the medicine’s cost price. You can change it.";
  } else if (!sp && autoCost) { sf.cost.value = ""; autoCost = false; }
  if (sf.cost.value !== "") sf.cost.oninput();
}
sf.unit.onchange = sf.supplier.onchange = () => { fillCost(); sf.cost.oninput(); };
onSubmit(el("stockForm"), async () => {
  const qty = num(sf.qty.value), cost = num(sf.cost.value), price = num(sf.price.value);
  if (!reviewing && (!isWhole(qty) || !qty)) throw new Error("Enter the quantity received (whole number).");
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(sf.expiry.value)) throw new Error("Enter the expiry (for example 2028-05).");
  const expiry = endOfMonth(sf.expiry.value);
  if (expiry < today() && !(reviewing && reviewing.expiry === expiry)) throw new Error("That date has already passed. Please check it.");
  const id = current.id, supplierId = Number(sf.supplier.value) || null;
  const supplier = supplierId ? suppliers.find(s => s.id === supplierId).name : "";
  // Puwedeng blangko ang puhunan at presyo: lalabas ang stock sa "To review" hanggang malagyan ng puhunan.
  const noCost = cost === null;
  if (!noCost && !isMoney(cost)) throw new Error("Enter a valid cost price.");
  if (price !== null && (!isMoney(price) || !price)) throw new Error("Enter a valid selling price.");
  const pieceCost = noCost ? 0 : stockCost(), changes = { ...(noCost ? {} : { cost: pieceCost }), ...(price ? { price: round2(price) } : {}) };
  await db.transaction("rw", db.products, db.batches, db.saleItems, db.returns, async () => {
    if (reviewing) {
      const bid = reviewing.id;
      await db.batches.update(bid, { cost: pieceCost, expiry, supplier, supplierId, pending: noCost });
      // Kung may nabenta na bago ang review, itama rin ang puhunan doon para tama ang profit.
      await db.saleItems.where("productId").equals(id).modify(i => { for (const b of i.batches) if (b.batchId === bid) b.cost = pieceCost; });
      await db.returns.toCollection().modify(r => { for (const i of r.items) for (const b of i.batches || []) if (b.batchId === bid) { i.cost += b.qty * (pieceCost - b.cost); b.cost = pieceCost; } });
    } else await db.batches.add({ productId: id, expiry, qty: qty * unitSize(), received: qty * unitSize(), cost: pieceCost, supplier, supplierId, ...(noCost ? { pending: true } : {}), by: Lock.role(), added: new Date().toISOString() });
    if (Object.keys(changes).length) await db.products.update(id, changes);
  });
  el("stockDlg").close(); await refresh(); showDetail(id);
});

function showDetail(id) {
  const p = current = items.find(x => x.id === id), box = el("detail");
  const btn = (text, cls, fn) => make("button", { type: "button", className: cls, textContent: text, onclick: fn });
  const go = fn => () => { el("detailDlg").close(); fn(); };
  // Presyo ng bawat supplier para sa gamot na ito, pinakamura ang una
  const offers = supplierPrices.filter(x => x.productId === p.id).map(x => [suppliers.find(s => s.id === x.supplierId && !s.archived), x])
    .filter(([s]) => s).sort((a, b) => a[1].price - b[1].price);
  const prices = p.price ? [`${soldBy(p)[0]} ${peso(p.price)}`, p.perBanig && `Blister pack ${peso(unitPrice(p, "banig"))}`, p.perBox && `Box ${peso(unitPrice(p, "box"))}`].filter(Boolean).join(" · ") : "No price yet";
  box.replaceChildren(...[
    make("h2", { textContent: productName(p) }),
    make("p", { className: "muted", textContent: p.category || "" }),
    make("div", {}, ...tags(p)),
    make("p", {}, make("b", { textContent: `${countText(p, p.stock)} available to sell` })),
    make("p", { textContent: prices }),
    make("p", { className: "muted", textContent: p.cost ? `Cost ${peso(p.cost)}${p.price ? ` · Markup ${round2((p.price / p.cost - 1) * 100)}%` : ""}` : "" }),
    p.description ? make("p", { className: "description", textContent: p.description }) : null,
    offers.length ? make("p", { className: "muted", textContent: "Supplier cost per piece: " + offers.map(([s, x]) => `${s.name} ${peso(x.price)}`).join(" · ") }) : null,
    make("h3", { textContent: "Stock by expiry" }),
    ...p.batches.map(b => make("div", { className: "batch" },
      make("span", {}, make("b", { textContent: countText(p, b.qty) }), make("br"), make("small", { textContent: `${b.expiry < today() ? "EXPIRED" : "Exp"} ${expiryText(b.expiry)}${b.pending ? " · No cost yet" : ` · Cost ${peso(b.cost)}`}${b.supplier ? " · " + b.supplier : ""}` })),
      make("span", { className: "row" }, b.pending ? btn("Set cost", "main", go(() => openStock(p, b))) : null, btn("Adjust", "", go(() => openAdjust(p, b)))))),
    p.batches.length ? null : make("p", { className: "muted", textContent: "No stock." }),
    make("div", { className: "row actions" },
      p.batches.length ? null : btn("Hide medicine", "danger", async () => { await db.products.update(p.id, { archived: true }); el("detailDlg").close(); refresh(); }),
      btn("Close", "", () => el("detailDlg").close()), btn("Edit", "", go(() => openProduct(p))), btn("+ Add stock", "main", go(() => openStock(p))))].filter(Boolean));
  if (!el("detailDlg").open) el("detailDlg").showModal();
}

function openAdjust(p, b) {
  current = p; currentBatch = b;
  el("adjustForm").reset();
  if (b.expiry < today()) { af.reason.value = "Expired"; af.qty.value = b.qty; }
  el("adjustInfo").textContent = `${productName(p)} · Exp ${expiryText(b.expiry)} · ${countText(p, b.qty)} on record`;
  af.reason.onchange(); open(el("adjustDlg"));
}
af.reason.onchange = () => { el("adjustLabel").textContent = af.reason.value === "Wrong count" ? "Correct count" : "Quantity to remove"; };
onSubmit(el("adjustForm"), async () => {
  const n = num(af.qty.value), reason = af.reason.value, count = reason === "Wrong count";
  if (n === null || !isWhole(n) || (!count && !n)) throw new Error("Enter a whole number.");
  await db.transaction("rw", db.batches, db.adjustments, async () => {
    const b = await db.batches.get(currentBatch.id), after = count ? n : b.qty - n;
    if (after < 0) throw new Error(`${b.qty} pieces on record only.`);
    await db.batches.update(b.id, { qty: after });
    await db.adjustments.add({ date: new Date().toISOString(), productId: b.productId, batchId: b.id, reason, before: b.qty, after, by: Lock.role() });
  });
  el("adjustDlg").close(); await refresh(); showDetail(current.id);
});
// Galing sa Reports: inventory.html#low, #near, #expired, o #pending
const wanted = el("filters").querySelector(`[data-f="${location.hash.slice(1).replace(/\W/g, "")}"]`);
if (wanted) wanted.click();
// ---------- Import ng listahan (JSON). Hindi ginagalaw ang mga gamot na nasa listahan na. ----------
let importing = [];
const plain = s => String(s || "").toLowerCase().replace(/[^a-z0-9+]/g, "");
const sameMedicine = (a, b) => plain(a.strength) === plain(b.strength) && (a.brand && b.brand ? plain(a.brand) === plain(b.brand) : plain(a.generic) === plain(b.generic) && plain(a.brand) === plain(b.brand) && plain(a.form) === plain(b.form));
el("importBtn").onclick = () => el("importFile").click();
el("importFile").onchange = async e => {
  const file = e.target.files[0]; e.target.value = ""; el("importError").textContent = "";
  if (!file) return;
  try {
    const data = JSON.parse(await file.text()), text = (v, n) => String(v ?? "").trim().slice(0, n), whole = v => Number.isInteger(v) && v > 0 ? v : 0;
    if (data.type !== "pharmacy-medicines" || !Array.isArray(data.items) || !data.items.length) throw 0;
    importing = data.items.map(i => {
      const size = i.unit === "box" ? whole(i.perBox) : 1;
      if (!text(i.generic, 1) || !size || !(Number(i.cost) >= 0)) throw 0;
      const d = { generic: text(i.generic, 120), brand: text(i.brand, 80), strength: text(i.strength, 60), form: text(i.form, 40), category: text(i.category, 60), rx: !!i.rx, soldBy: SOLD_BY[i.soldBy] ? i.soldBy : "piece", description: text(i.description, 1000), perBanig: whole(i.perBanig), perBox: whole(i.perBox), reorder: whole(i.reorder), price: 0, priceBanig: 0, priceBox: 0, cost: Number(i.cost) / size };
      const stock = (i.stock || []).map(b => { if (!/^\d{4}-\d\d-\d\d$/.test(b.expiry) || !whole(b.qty)) throw 0; return { expiry: b.expiry, received: b.qty * size }; });
      return { d, stock, unit: i.unit === "box" ? "box" : "piece", unitCost: Number(i.cost), have: items.some(p => sameMedicine(p, d)) };
    });
  } catch { el("importError").textContent = "This is not a valid medicine list. Nothing was added."; return; }
  const fresh = importing.filter(x => !x.have), cell = (t, n) => make("td", { className: n ? "num" : "", textContent: t }), th = (t, n) => make("th", { className: n ? "num" : "", textContent: t });
  el("importList").replaceChildren(make("thead", {}, make("tr", {}, th("Medicine"), th("Cost", 1), th("Delivered", 1))), make("tbody", {}, ...importing.map(x => make("tr", { className: x.have ? "muted" : "" },
    make("td", {}, productName(x.d), x.have ? make("span", { className: "tag", style: "margin-left:8px", textContent: "Already on the list" }) : null),
    cell(`${peso(x.unitCost)} / ${unitLower(x.d, x.unit)}`, 1), cell(x.stock.length ? countText(x.d, x.stock.reduce((n, b) => n + b.received, 0)) : "", 1)))));
  el("importStock").checked = false; el("importStockRow").hidden = !fresh.some(x => x.stock.length);
  el("importGo").disabled = !fresh.length; el("importGo").textContent = fresh.length ? `Add ${fresh.length} medicine${fresh.length === 1 ? "" : "s"}` : "Nothing new to add";
  open(el("importDlg"));
};
el("importGo").onclick = async () => {
  const go = el("importGo"); if (go.disabled) return;
  go.disabled = true;
  try {
    await db.transaction("rw", db.products, db.batches, async () => {
      for (const x of importing.filter(x => !x.have)) {
        const id = await db.products.add({ ...x.d });
        if (el("importStock").checked) for (const b of x.stock) await db.batches.add({ productId: id, expiry: b.expiry, qty: b.received, received: b.received, unit: x.unit, cost: x.d.cost, supplier: "", by: Lock.role(), added: new Date().toISOString() });
      }
    });
    el("importDlg").close(); await refresh();
  } catch (e) { el("importDlg").querySelector(".error").textContent = e.message; go.disabled = false; }
};
window.onSynced = refresh;
refresh().catch(e => { el("list").textContent = "❌ Could not open the database: " + e.message; });
