let mode = "day", expectedSales = 0, loadNo = 0;
const f = el("cashForm").elements;
const sum = (a, fn) => a.reduce((n, x) => n + fn(x), 0);
const toDate = s => { const [y, m, d = 1] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const thisMonth = () => today().slice(0, 7);
const longDate = s => toDate(s).toLocaleDateString("en-PH", { weekday: "short", month: "long", day: "numeric", year: "numeric" });
const signed = n => (n < 0 ? "−" : "") + peso(Math.abs(n));
const amount = n => make("span", { className: n < 0 ? "minus" : "", textContent: signed(round2(n)) });

function table(id, heads, rows, empty) { // ang heading na may "#" sa unahan ay numero (nasa kanan)
  const num = heads.map(h => h[0] === "#");
  el(id).replaceChildren(...(rows.length ? [
    make("thead", {}, make("tr", {}, ...heads.map((h, i) => make("th", { className: num[i] ? "num" : "", textContent: h.replace("#", "") })))),
    make("tbody", {}, ...rows.map(r => make("tr", {}, ...r.map((c, i) => make("td", { className: num[i] ? "num" : "" }, c)))))
  ] : [make("tbody", {}, make("tr", {}, make("td", { className: "muted", textContent: empty })))]));
}

// Tubo = benta (bawas discount) − puhunan. Ang return ay ibinabawas sa araw na ibinalik.
function compute(sales, items, returns) {
  const revenue = sum(sales, s => s.total), refunds = sum(returns, r => r.refund);
  const cost = sum(items, i => sum(i.batches, b => b.qty * b.cost)) - sum(returns, r => r.restocked ? sum(r.items, i => i.cost) : 0);
  return { count: sales.length, revenue: round2(revenue), refunds: round2(refunds), net: round2(revenue - refunds), cost: round2(cost), profit: round2(revenue - refunds - cost), discounts: round2(sum(sales, s => s.discount)) };
}

async function load() {
  const mine = ++loadNo, isDay = mode === "day";
  if (!el("day").value) el("day").value = today();
  if (!el("month").value) el("month").value = thisMonth();
  const key = isDay ? el("day").value : el("month").value, start = toDate(key);
  const end = isDay ? new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1) : new Date(start.getFullYear(), start.getMonth() + 1, 1);
  const between = t => t.where("date").between(start.toISOString(), end.toISOString(), true, false).toArray();
  const [allSales, allReturns, adjustments, inventory, products, batches, saved] = await Promise.all([between(db.sales), between(db.returns), between(db.adjustments), loadInventory(), db.products.toArray(), db.batches.toArray(), db.settings.get("cash-" + key)]);
  const sales = allSales.filter(s => s.status !== "voided"), returns = allReturns.filter(r => r.type === "return");
  const items = await db.saleItems.where("saleId").anyOf(sales.map(s => s.id)).toArray();
  if (mine !== loadNo) return;
  const t = compute(sales, items, returns);

  el("day").hidden = !isDay; el("month").hidden = isDay; el("closing").hidden = !isDay; el("daysCard").hidden = isDay;
  el("next").disabled = key >= (isDay ? today() : thisMonth());
  el("title").textContent = isDay ? longDate(key) : start.toLocaleDateString("en-PH", { month: "long", year: "numeric" });
  const stat = (k, v) => make("div", {}, make("small", { textContent: k }), make("b", {}, v));
  el("stats").replaceChildren(stat("Transactions", String(t.count)), stat("Sales", peso(t.revenue)), stat("Refunds", peso(t.refunds)), stat("Net sales", amount(t.net)), stat("Cost of items sold", amount(t.cost)), stat("Profit", amount(t.profit)));
  const voided = allSales.length - sales.length;
  const noCost = new Set(batches.filter(b => b.pending).map(b => b.id));
  const estimated = items.some(i => i.batches.some(b => noCost.has(b.batchId)));
  el("note").textContent = `${estimated ? "⚠️ Some items sold have no confirmed cost yet, so the profit is only an estimate. Review them in Inventory. " : ""}Profit = net sales − cost. Rent, salaries, and stock losses are not included.${voided ? ` ${voided} voided sale(s) not counted.` : ""}`;

  // Bilang ng cash sa pagsasara
  expectedSales = t.net;
  if (isDay) {
    f.start.value = saved ? saved.value.start : ""; f.counted.value = saved ? saved.value.counted : "";
    el("cashError").textContent = ""; el("cashSaved").textContent = saved ? "Saved " + new Date(saved.value.savedAt).toLocaleString("en-PH") + (saved.value.by ? " by " + roleName(saved.value.by) : "") : "";
    showCash();
  }

  // Benta kada araw (monthly)
  if (!isDay) {
    const dayOf = x => dateText(new Date(x.date)), saleDay = new Map(sales.map(s => [s.id, dayOf(s)]));
    const days = [...new Set([...sales, ...returns].map(dayOf))].sort();
    table("days", ["Date", "#Transactions", "#Net sales", "#Profit"], days.map(d => {
      const x = compute(sales.filter(s => dayOf(s) === d), items.filter(i => saleDay.get(i.saleId) === d), returns.filter(r => dayOf(r) === d));
      return [make("button", { textContent: toDate(d).toLocaleDateString("en-PH", { month: "short", day: "numeric", weekday: "short" }), onclick: () => { el("day").value = d; setMode("day"); scrollTo(0, 0); } }), String(x.count), amount(x.net), amount(x.profit)];
    }), "No sales this month.");
  }

  // Pinakamabenta (bawas na ang mga ibinalik)
  const best = new Map(), saleOf = new Map(sales.map(s => [s.id, s]));
  const addTo = (i, sign, ratio, gross) => { const b = best.get(i.productId) || { name: i.name, pieces: 0, amount: 0 }; b.pieces += sign * i.pieces; b.amount += sign * gross * ratio; best.set(i.productId, b); };
  for (const i of items) { const s = saleOf.get(i.saleId); addTo(i, 1, s.total / s.subtotal, i.total); }
  for (const r of returns) { const gross = sum(r.items, i => i.amount); for (const i of r.items) addTo(i, -1, r.refund / gross, i.amount); }
  table("best", ["Medicine", "#Pieces", "#Sales"], [...best.values()].filter(b => b.pieces > 0).sort((a, b) => b.pieces - a.pieces).slice(0, 20).map(b => [b.name, String(b.pieces), amount(b.amount)]), "No sales in this period.");

  // Senior/PWD
  const disc = sales.filter(s => s.discountType);
  const discRows = disc.map(s => [make("span", {}, `No. ${slipNo(s.id)}`, make("br"), make("small", { textContent: new Date(s.date).toLocaleDateString("en-PH") })), make("span", {}, `${s.discountType}: ${s.discountName}`, make("br"), make("small", { textContent: "ID " + s.discountId + (s.refunded ? ` · ${peso(s.refunded)} refunded` : "") })), peso(s.subtotal), peso(s.discount)]);
  if (disc.length) discRows.push([make("b", { textContent: "Total" }), `${disc.length} transaction(s)`, "", make("b", { textContent: peso(t.discounts) })]);
  table("discounts", ["Slip", "Customer", "#Before discount", "#Discount"], discRows, "No senior or PWD discounts in this period.");

  // Nawalang stock, ayon sa puhunan. Hindi kasama ang "Wrong count" dahil pagtatama lang iyon.
  const pName = new Map(products.map(p => [p.id, productName(p)])), bCost = new Map(batches.map(b => [b.id, b.cost]));
  const lost = adjustments.filter(a => !["Wrong count", "Maling bilang"].includes(a.reason)).map(a => ({ name: pName.get(a.productId) || "", reason: a.reason, pieces: a.before - a.after, cost: (a.before - a.after) * (bCost.get(a.batchId) || 0) }));
  for (const r of returns) if (!r.restocked) for (const i of r.items) lost.push({ name: i.name, reason: "Returned, not restocked", pieces: i.pieces, cost: null });
  const lostRows = lost.map(l => [l.name, l.reason, String(l.pieces), l.cost === null ? "Counted in profit" : peso(l.cost)]);
  if (lost.length) lostRows.push([make("b", { textContent: "Total" }), "", "", make("b", { textContent: peso(round2(sum(lost, l => l.cost || 0))) })]);
  table("losses", ["Medicine", "Reason", "#Pieces", "#Cost"], lostRows, "None in this period.");

  const alert = (label, k) => make("a", { href: "./inventory.html#" + k }, String(inventory.filter(p => p[k]).length), make("small", { textContent: label }));
  el("alerts").replaceChildren(alert("Low stock", "low"), alert("Expiring soon", "near"), alert("Expired", "expired"));
}

const money = v => { const s = v.replace(/[,₱\s]/g, ""); return s === "" ? null : Number(s); };
function showCash() {
  const start = money(f.start.value) ?? 0, counted = money(f.counted.value), expected = round2((Number.isFinite(start) ? start : 0) + expectedSales);
  el("expected").textContent = signed(expected);
  const d = counted === null || !Number.isFinite(counted) ? null : round2(counted - expected);
  el("diffLabel").textContent = d === null ? "Difference" : d < 0 ? "Short" : d > 0 ? "Over" : "Balanced";
  el("diff").textContent = d === null ? "—" : peso(Math.abs(d)); el("diff").className = d < 0 ? "minus" : "";
}
el("cashForm").oninput = () => { el("cashSaved").textContent = "Not saved yet"; el("cashError").textContent = ""; showCash(); };
el("cashForm").onsubmit = async e => {
  e.preventDefault();
  const start = money(f.start.value) ?? 0, counted = money(f.counted.value);
  if (counted === null || ![start, counted].every(n => Number.isFinite(n) && n >= 0)) { el("cashError").textContent = "Enter the cash counted."; return; }
  try {
    const savedAt = new Date().toISOString();
    await db.settings.put({ key: "cash-" + el("day").value, value: { start, counted, savedAt, by: "manager" } });
    el("cashSaved").textContent = "✅ Saved " + new Date(savedAt).toLocaleString("en-PH");
  } catch (err) { el("cashError").textContent = err.message; }
};

const run = () => load().catch(e => { el("title").textContent = "❌ Could not load the report: " + e.message; });
function setMode(m) { mode = m; for (const b of el("mode").querySelectorAll("[data-m]")) b.setAttribute("aria-pressed", b.dataset.m === m); run(); }
el("mode").onclick = e => { if (e.target.dataset.m) setMode(e.target.dataset.m); };
function move(n) {
  if (mode === "day") { const d = toDate(el("day").value); d.setDate(d.getDate() + n); el("day").value = dateText(d); }
  else { const d = toDate(el("month").value); d.setMonth(d.getMonth() + n); el("month").value = dateText(d).slice(0, 7); }
  run();
}
el("prev").onclick = () => move(-1);
el("next").onclick = () => move(1);
el("day").onchange = el("month").onchange = run;
el("day").max = today(); el("month").max = thisMonth();
el("print").onclick = () => print();
run();
