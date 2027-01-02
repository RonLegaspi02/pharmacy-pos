let approved = false;
let sale = null, lines = [], isVoid = false;
const REASONS = { void: ["Wrong item", "Wrong quantity", "Customer cancelled", "Other"], return: ["Wrong item", "Damaged", "Customer returned", "Other"] };
document.querySelectorAll("[data-close]").forEach(b => b.onclick = () => b.closest("dialog").close());
const timeText = d => new Date(d).toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit" });
const unitText = (qty, unit, item) => `${qty} ${unitLower(item, unit)}`;
const left = l => l.qty - (l.returned || 0);
const sum = (a, f) => round2(a.reduce((n, x) => n + f(x), 0));

function dayRange(day) {
  const [y, m, d] = day.split("-").map(Number);
  return [new Date(y, m - 1, d).toISOString(), new Date(y, m - 1, d + 1).toISOString()];
}
const inDay = (table, day) => { const [a, b] = dayRange(day); return table.where("date").between(a, b, true, false).reverse().sortBy("date"); };

async function load() {
  const day = el("day").value || (el("day").value = today());
  el("next").disabled = day >= today();
  const [sales, returns] = await Promise.all([inDay(db.sales, day), inDay(db.returns, day)]);
  const all = await db.saleItems.where("saleId").anyOf(sales.map(s => s.id)).toArray();
  if (day !== el("day").value) return; // lumipat na ng araw habang naglo-load
  // Graph: 7 araw hanggang sa napiling araw (o hanggang ngayon kung nasa loob nito). I-tap ang bar para lumipat ng araw.
  const first = day >= daysFromNow(-6) ? daysFromNow(-6) : dateText(new Date(dayDate(day).getFullYear(), dayDate(day).getMonth(), dayDate(day).getDate() - 6));
  salesPoints(first, 7).then(p => { if (day === el("day").value) drawSales(el("chart"), p, { selected: day, onPick: d => { if (d !== day) { el("day").value = d; load(); } } }); });
  const good = sales.filter(s => s.status !== "voided"), back = returns.filter(r => r.type === "return");
  const total = sum(good, s => s.total), refunds = sum(back, r => r.refund);
  const stat = (k, v) => make("div", {}, make("small", { textContent: k }), make("b", { textContent: v }));
  el("stats").replaceChildren(stat("Transactions", good.length), stat("Sales", peso(total)), stat("Refunds", peso(refunds)), stat("Net cash", peso(round2(total - refunds))), stat("Discounts", peso(sum(good, s => s.discount))));
  el("list").replaceChildren(...sales.map(s => {
    const its = all.filter(i => i.saleId === s.id), dead = s.status === "voided";
    const b = make("button", { className: "item", onclick: () => openSale(s.id) },
      make("span", {}, make("b", { textContent: `No. ${slipNo(s)} · ${timeText(s.date)}${s.by ? " · " + roleName(s.by) : ""}` }), make("small", { textContent: its.map(i => `${i.name} (${unitText(i.qty, i.unit, i)})`).join(", ") }),
        s.discountType ? make("span", { className: "tag", textContent: s.discountType }) : null,
        dead ? make("span", { className: "tag bad", textContent: "Voided" }) : null,
        !dead && its.some(i => i.returned) ? make("span", { className: "tag warn", textContent: its.every(i => !left(i)) ? "Returned" : "Partly returned" }) : null),
      make("b", { className: dead ? "gone" : "", textContent: peso(s.total) }));
    return b;
  }));
  if (!sales.length) el("list").append(make("p", { className: "card", textContent: "No sales on this day." }));
  el("returns").replaceChildren(...(back.length ? [make("h3", { textContent: "Returns made on this day" }), ...back.map(r =>
    make("button", { className: "item", onclick: () => openSale(r.saleId) }, make("span", {}, make("b", { textContent: `From No. ${slipNo({ id: r.saleId, no: r.saleNo })} · ${timeText(r.date)}` }),
      make("small", { textContent: r.items.map(i => `${i.name} (${unitText(i.qty, i.unit, i)})`).join(", ") + " · " + r.reason })), make("b", { textContent: "−" + peso(r.refund) })))] : []));
}

async function openSale(id) {
  const found = await db.sales.get(id);
  if (!found) return false;
  sale = found; lines = await db.saleItems.where("saleId").equals(id).toArray();
  const past = await db.returns.where("saleId").equals(id).sortBy("date");
  el("receipt").replaceChildren(...slipNodes(sale, lines));
  if (sale.status === "voided") el("receipt").prepend(make("h2", { className: "center error", textContent: "VOIDED" }));
  el("history").replaceChildren(...past.map(r => make("span", { style: "display:block", textContent:
    `${r.type === "void" ? "Voided" : "Returned " + r.items.map(i => `${i.name} (${unitText(i.qty, i.unit, i)})`).join(", ")} on ${new Date(r.date).toLocaleString("en-PH")} · ${r.reason} · ${peso(r.refund)} given back${r.restocked ? "" : " · not put back in stock"}${r.by ? ` · by ${roleName(r.by)}${r.by === "staff" ? ", approved by Manager" : ""}` : ""}` })));
  const active = sale.status !== "voided";
  el("void").hidden = !(active && !past.length && sale.day === today()); // void: ngayong araw lang; kung luma na, return
  el("return").hidden = !(active && lines.some(left));
  if (!el("saleDlg").open) el("saleDlg").showModal();
  return true;
}

// Ang ibabalik na pera ay may bawas na ring discount, at hindi lalampas sa binayad.
function refundFor(s, all, chosen) {
  const before = sum(all, l => l.price * (l.returned || 0));
  const after = round2(before + sum(all, l => l.price * (chosen.get(l.id) || 0)));
  return round2(round2(after * s.total / s.subtotal) - (s.refunded || 0));
}
function chosen() {
  if (isVoid) return new Map(lines.map(l => [l.id, l.qty]));
  return new Map([...el("undoLines").querySelectorAll("select")].map(i => [Number(i.dataset.id), Number(i.value)]));
}
const showRefund = () => { el("refund").textContent = peso(refundFor(sale, lines, chosen())); };

function openUndo(asVoid) {
  isVoid = asVoid;
  el("saleDlg").close(); el("undoError").textContent = "";
  el("undoTitle").textContent = `${asVoid ? "Void" : "Return items from"} No. ${slipNo(sale)}`;
  el("undoInfo").textContent = asVoid ? "The whole sale will be cancelled and all items will go back in stock. This cannot be undone." : "Choose how many to return. This cannot be undone.";
  el("undoLines").replaceChildren(...(asVoid ? [] : lines.filter(left).map(l => {
    const pick = make("select", { onchange: showRefund, style: "width:90px" }, ...Array.from({ length: left(l) + 1 }, (_, n) => make("option", { value: n, textContent: n })));
    pick.dataset.id = l.id; pick.setAttribute("aria-label", `Quantity of ${l.name} to return`);
    return make("div", { className: "batch" }, make("span", {}, make("b", { textContent: l.name }), make("br"), make("small", { textContent: `${unitText(left(l), l.unit, l)} can be returned` })), pick);
  })));
  el("reason").replaceChildren(...REASONS[asVoid ? "void" : "return"].map(r => make("option", { textContent: r })));
  el("restock").checked = true; el("restockRow").hidden = asVoid;
  el("undoSave").textContent = asVoid ? "Void sale" : "Return items";
  showRefund(); el("undoDlg").showModal();
}
el("reason").onchange = () => { if (!isVoid) el("restock").checked = el("reason").value !== "Damaged"; };
async function askUndo(asVoid) {
  approved = isManager() || await Lock.approve(`To ${asVoid ? "void" : "return items from"} No. ${slipNo(sale)}, the manager must enter their PIN.`);
  if (approved) openUndo(asVoid);
}
el("void").onclick = () => askUndo(true);
el("return").onclick = () => askUndo(false);

// Isang transaction lahat: benta, stock, at record ng return.
async function saveUndo() {
  if (!approved) throw new Error("The manager must approve this.");
  const pick = chosen(), restocked = isVoid || el("restock").checked, id = sale.id;
  if (![...pick.values()].some(n => n > 0)) throw new Error("Choose at least one item to return.");
  await db.transaction("rw", db.sales, db.saleItems, db.batches, db.products, db.returns, async () => {
    const s = await db.sales.get(id), all = await db.saleItems.where("saleId").equals(id).toArray();
    if (s.status === "voided" || (isVoid && all.some(l => l.returned))) throw new Error("This sale was already changed. Close and open it again.");
    const refund = refundFor(s, all, pick), items = [];
    for (const l of all) {
      const qty = pick.get(l.id) || 0;
      if (!qty) continue;
      if (qty > left(l)) throw new Error("Some items were already returned. Close and open the sale again.");
      const pcs = qty * l.pieces / l.qty;
      let need = pcs, cost = 0; const from = [];
      for (const b of [...l.batches].reverse()) { // ibalik sa mismong batch na pinanggalingan
        const n = Math.min(need, b.qty - (b.returned || 0));
        if (!n) continue;
        b.returned = (b.returned || 0) + n; need -= n; cost += n * b.cost; from.push({ batchId: b.batchId, qty: n, cost: b.cost });
        if (restocked) { const now = await db.batches.get(b.batchId); await db.batches.update(b.batchId, { qty: now.qty + n }); }
      }
      if (restocked) await db.products.update(l.productId, { archived: false });
      await db.saleItems.update(l.id, { returned: (l.returned || 0) + qty, batches: l.batches });
      items.push({ saleItemId: l.id, productId: l.productId, name: l.name, unit: l.unit, soldBy: l.soldBy || "piece", qty, pieces: pcs, amount: round2(l.price * qty), cost, batches: from });
    }
    await db.sales.update(id, { refunded: round2((s.refunded || 0) + refund), ...(isVoid ? { status: "voided" } : {}) });
    await db.returns.add({ saleId: id, ...(s.no ? { saleNo: s.no } : {}), date: new Date().toISOString(), type: isVoid ? "void" : "return", reason: el("reason").value, restocked, refund, items, by: Lock.role() });
  });
  return id;
}
el("undoForm").onsubmit = async e => {
  e.preventDefault();
  const b = el("undoSave"); if (b.disabled) return;
  b.disabled = true; el("undoError").textContent = "";
  try { const id = await saveUndo(); approved = false; el("undoDlg").close(); await load(); await openSale(id); }
  catch (err) { el("undoError").textContent = err.message; } finally { b.disabled = false; }
};

function move(n) { const [y, m, d] = el("day").value.split("-").map(Number); el("day").value = dateText(new Date(y, m - 1, d + n)); load(); }
el("prev").onclick = () => move(-1);
el("next").onclick = () => move(1);
el("todayBtn").onclick = () => { el("day").value = today(); load(); };
el("day").onchange = load;
el("day").max = today();
el("print").onclick = () => print();
el("findForm").onsubmit = async e => {
  e.preventDefault();
  const text = el("slip").value.trim();
  if (!text) { el("findError").textContent = ""; return load(); } // hindi required: blangko = ipakita lang ang benta ng araw
  const want = text.toUpperCase().replace(/[^A-Z0-9]/g, ""), letters = want.replace(/\d/g, ""), n = Number(want.replace(/\D/g, ""));
  const found = n ? (await db.sales.toArray()).filter(s => { const no = slipNo(s); return Number(no.replace(/\D/g, "")) === n && (!letters || no.replace(/\d/g, "") === letters); }) : [];
  el("findError").textContent = found.length > 1 ? "Two devices used that number. Add the letter: " + found.map(slipNo).join(" or ") : found.length ? "" : "No sale with that slip number.";
  if (found.length === 1) await openSale(found[0].id);
};
window.onSynced = load;
load().catch(e => { el("list").textContent = "❌ Could not open the database: " + e.message; });
