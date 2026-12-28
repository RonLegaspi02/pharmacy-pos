const DISCOUNT_RATE = 0.20; // Senior at PWD: 20% ng subtotal, walang VAT compute
let items = [], sold = new Map(), discType = "";
let cart = []; // { productId, unit, qty }
try { cart = JSON.parse(sessionStorage.getItem("cart")) || []; } catch {}

const UNIT_NAMES = { piece: "Piece", banig: "Blister pack", box: "Box" };
const find = id => items.find(p => p.id === id);
const unitsOf = p => ["piece", p.perBanig && "banig", p.perBox && "box"].filter(Boolean);
const pieces = (p, unit) => unit === "box" ? p.perBox : unit === "banig" ? p.perBanig : 1;
const inCart = (id, except) => cart.reduce((n, l) => n + (l.productId === id && l !== except ? l.qty * pieces(find(id), l.unit) : 0), 0);
const lineTotal = l => round2(unitPrice(find(l.productId), l.unit) * l.qty);
const cashValue = () => { const s = el("cash").value.replace(/[,₱\s]/g, ""); return s === "" ? null : Number(s); };
function totals() {
  const subtotal = round2(cart.reduce((s, l) => s + lineTotal(l), 0));
  const discount = discType ? round2(subtotal * DISCOUNT_RATE) : 0;
  return { subtotal, discount, total: round2(subtotal - discount) };
}
const say = t => { el("error").textContent = t; };

async function load() {
  items = await loadInventory();
  sold = new Map();
  await db.saleItems.each(i => sold.set(i.productId, (sold.get(i.productId) || 0) + 1));
  cart = cart.filter(l => find(l.productId) && unitsOf(find(l.productId)).includes(l.unit) && l.qty > 0);
  renderProducts(); renderCart();
}

function renderProducts() {
  const words = el("search").value.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = items.filter(p => words.every(w => [p.generic, p.brand, p.strength, p.form, p.category].join(" ").toLowerCase().includes(w)))
    .sort((a, b) => (sold.get(b.id) || 0) - (sold.get(a.id) || 0)).slice(0, 60); // pinakamabenta ang una
  el("products").replaceChildren(...shown.map(p => {
    const left = p.stock - inCart(p.id);
    return make("button", { disabled: left < 1 || !p.price, onclick: () => add(p) },
      make("b", { textContent: productName(p) }), make("small", { textContent: p.brand || "" }),
      make("b", { textContent: p.price ? peso(p.price) : "No price" }),
      make("small", { textContent: (left > 0 ? `${left} left` : "Out of stock") + (p.rx ? " · Rx" : "") }));
  }));
  if (!shown.length) el("products").append(make("p", { textContent: items.length ? "No results found." : "No medicines yet. Add them in Inventory first." }));
}

function setQty(l, qty) {
  const p = find(l.productId), size = pieces(p, l.unit), max = Math.floor((p.stock - inCart(p.id, l)) / size);
  if (!Number.isInteger(qty) || qty < 1) qty = 1;
  if (qty > max) { say(`Only ${p.stock} pieces of ${productName(p)} in stock.`); qty = max; } else say("");
  l.qty = qty;
  if (qty < 1) cart = cart.filter(x => x !== l);
  changed();
}
function add(p) {
  let l = cart.find(x => x.productId === p.id && x.unit === "piece");
  if (!l) cart.push(l = { productId: p.id, unit: "piece", qty: 0 });
  setQty(l, l.qty + 1);
}
function setUnit(l, unit) {
  const p = find(l.productId), size = pieces(p, unit);
  if (p.stock - inCart(p.id, l) < size) { say(`Not enough stock for 1 ${UNIT_NAMES[unit].toLowerCase()} (${size} pieces).`); return changed(); }
  const same = cart.find(x => x !== l && x.productId === l.productId && x.unit === unit);
  if (same) { cart = cart.filter(x => x !== l); return setQty(same, same.qty + 1); }
  l.unit = unit; l.qty = 1; say(""); changed();
}
function changed() {
  try { sessionStorage.setItem("cart", JSON.stringify(cart)); } catch {}
  renderProducts(); renderCart();
}

function renderCart() {
  el("lines").replaceChildren(...cart.map(l => {
    const p = find(l.productId), name = productName(p);
    const btn = (t, label, fn) => { const b = make("button", { textContent: t, onclick: fn }); b.setAttribute("aria-label", `${label} ${name}`); return b; };
    const unit = make("select", { onchange: e => setUnit(l, e.target.value) }, ...unitsOf(p).map(u => make("option", { value: u, textContent: UNIT_NAMES[u], selected: u === l.unit })));
    unit.setAttribute("aria-label", `Unit for ${name}`);
    const qty = make("input", { value: l.qty, inputMode: "numeric", onchange: e => setQty(l, Number(e.target.value)) });
    qty.setAttribute("aria-label", `Quantity of ${name}`);
    return make("div", { className: "cartItem" },
      make("div", { className: "line" }, make("span", {}, make("b", { textContent: name }), make("br"),
        make("small", { textContent: `${peso(unitPrice(p, l.unit))} / ${UNIT_NAMES[l.unit].toLowerCase()}` }), p.rx ? make("span", { className: "tag warn", style: "margin-left:8px", textContent: "Check prescription" }) : null), make("b", { textContent: peso(lineTotal(l)) })),
      make("div", { className: "row" }, btn("−", "Remove one", () => l.qty > 1 ? setQty(l, l.qty - 1) : remove(l)), qty, btn("+", "Add one", () => setQty(l, l.qty + 1)), unit, btn("✕", "Remove", () => remove(l))));
  }));
  if (!cart.length) el("lines").append(make("p", { className: "muted", textContent: "Tap a medicine to add it." }));
  el("pay").hidden = el("clear").hidden = !cart.length;
  const t = totals();
  el("jump").hidden = !cart.length; el("jump").textContent = `View cart · ${peso(t.total)}`;
  el("subtotal").textContent = peso(t.subtotal); el("discount").textContent = "−" + peso(t.discount); el("total").textContent = peso(t.total);
  el("discLine").hidden = el("holder").hidden = !discType;
  const amounts = [...new Set([t.total, ...[20, 50, 100, 200, 500, 1000].filter(n => n > t.total).slice(0, 3)])];
  el("quick").replaceChildren(...amounts.map((n, i) => make("button", { textContent: i ? "₱" + n : "Exact", onclick: () => { el("cash").value = n; say(""); renderChange(); } })));
  renderChange();
}
const remove = l => { cart = cart.filter(x => x !== l); say(""); changed(); };
function renderChange() {
  const cash = cashValue(), diff = Number.isFinite(cash) && cash !== null ? round2(cash - totals().total) : null;
  el("changeLabel").textContent = diff !== null && diff < 0 ? "Still needed" : "Change";
  el("change").textContent = diff === null ? "—" : peso(Math.abs(diff));
}
function setDiscount(type) {
  discType = type;
  for (const b of el("disc").children) b.setAttribute("aria-pressed", b.dataset.d === type);
  renderCart();
}
function reset() {
  cart = []; for (const id of ["cash", "discName", "discId", "search"]) el(id).value = "";
  say(""); setDiscount(""); changed();
}
el("search").oninput = renderProducts;
el("cash").oninput = () => { say(""); renderChange(); };
// Sa phone: itago ang "View cart" kapag nakikita na ang bayaran.
new IntersectionObserver(([e]) => el("jump").classList.toggle("off", e.isIntersecting)).observe(el("pay"));
el("disc").onclick = e => { if (e.target.dataset.d !== undefined) setDiscount(e.target.dataset.d); };
el("clear").onclick = reset;

// Isang transaction lahat: kapag may pumalya, walang mababago sa stock o benta.
async function saveSale() {
  const t = totals(), cash = cashValue(), name = el("discName").value.trim(), idNo = el("discId").value.trim();
  if (!cart.length) throw new Error("The cart is empty.");
  if (discType && (!name || !idNo)) throw new Error(`Enter the ${discType} name and ID number.`);
  if (cash === null || !Number.isFinite(cash)) throw new Error("Enter the cash received.");
  if (cash < t.total) throw new Error("The cash received is not enough.");
  const sale = { date: new Date().toISOString(), day: today(), ...t, cash: round2(cash), change: round2(cash - t.total),
    discountType: discType, discountName: discType ? name : "", discountId: discType ? idNo : "", status: "completed" };
  const lines = cart.map(l => { const p = find(l.productId); return { productId: p.id, name: productName(p), brand: p.brand || "", unit: l.unit, qty: l.qty, pieces: l.qty * pieces(p, l.unit), price: unitPrice(p, l.unit), total: lineTotal(l) }; });
  await db.transaction("rw", db.sales, db.saleItems, db.batches, async () => {
    sale.id = await db.sales.add({ ...sale });
    for (const l of lines) {
      let need = l.pieces; l.batches = [];
      const batches = (await db.batches.where("productId").equals(l.productId).sortBy("expiry")).filter(b => b.qty > 0 && b.expiry >= today());
      for (const b of batches) { // unang mag-expire ang unang ibabawas
        if (!need) break;
        const take = Math.min(b.qty, need);
        await db.batches.update(b.id, { qty: b.qty - take });
        l.batches.push({ batchId: b.id, qty: take, cost: b.cost });
        need -= take;
      }
      if (need) throw new Error(`Not enough stock for ${l.name}. Nothing was saved.`);
      await db.saleItems.add({ saleId: sale.id, ...l });
    }
  });
  return { sale, lines };
}
el("checkout").onclick = async () => {
  const b = el("checkout"); if (b.disabled) return;
  b.disabled = true; say("");
  try {
    const { sale, lines } = await saveSale();
    showReceipt(sale, lines); reset();
    await load();
  } catch (e) { say(e.message); } finally { b.disabled = false; }
};

function showReceipt(s, lines) {
  const row = (a, b, big) => make("div", { className: "line" + (big ? " big" : "") }, make("span", { textContent: a }), make("span", { textContent: b }));
  el("receipt").replaceChildren(...[
    make("h2", { className: "center", textContent: "Sales slip" }),
    make("p", { className: "center", textContent: `No. ${String(s.id).padStart(6, "0")} · ${new Date(s.date).toLocaleString("en-PH")}` }), make("hr"),
    ...lines.map(l => make("div", {}, row(l.name, peso(l.total)), make("small", { textContent: `${l.qty} × ${peso(l.price)} / ${UNIT_NAMES[l.unit].toLowerCase()}` }))), make("hr"),
    row("Subtotal", peso(s.subtotal)), s.discountType ? row(`${s.discountType} discount (20%)`, "−" + peso(s.discount)) : null,
    row("Total", peso(s.total), true), row("Cash", peso(s.cash)), row("Change", peso(s.change), true),
    s.discountType ? make("small", { textContent: `${s.discountType}: ${s.discountName} · ID ${s.discountId}` }) : null,
    make("hr"), make("p", { className: "center", textContent: "This is not an official receipt." })].filter(Boolean));
  el("receiptDlg").showModal();
}
el("print").onclick = () => print();
el("newSale").onclick = () => { el("receiptDlg").close(); scrollTo(0, 0); };
load().catch(e => { el("products").textContent = "❌ Could not open the database: " + e.message; });
