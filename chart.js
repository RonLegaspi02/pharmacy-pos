// Sales graph: net sales (benta − refund, hindi kasama ang void). Isang bar bawat araw o buwan.
const dayDate = s => { const [y, m, d = 1] = s.split("-").map(Number); return new Date(y, m - 1, d); };
async function salesPoints(from, count, unit = "day") {
  const start = dayDate(from), at = i => unit === "day" ? new Date(start.getFullYear(), start.getMonth(), start.getDate() + i) : new Date(start.getFullYear(), start.getMonth() + i, 1);
  const keyOf = d => unit === "day" ? dateText(d) : dateText(d).slice(0, 7);
  const points = Array.from({ length: count }, (_, i) => { const d = at(i); return { key: keyOf(d), value: 0, count: 0,
    label: d.toLocaleDateString("en-PH", unit === "month" ? { month: "short" } : count <= 7 ? { weekday: "short" } : { day: "numeric" }),
    full: d.toLocaleDateString("en-PH", unit === "month" ? { month: "long", year: "numeric" } : { weekday: "short", month: "short", day: "numeric" }) }; });
  const map = new Map(points.map(p => [p.key, p]));
  const range = t => t.where("date").between(start.toISOString(), at(count).toISOString(), true, false);
  const [sales, returns] = await Promise.all([range(db.sales).toArray(), range(db.returns).toArray()]);
  for (const s of sales) if (s.status !== "voided") { const p = map.get(keyOf(new Date(s.date))); p.value += s.total; p.count++; }
  for (const r of returns) if (r.type === "return") map.get(keyOf(new Date(r.date))).value -= r.refund;
  for (const p of points) p.value = round2(p.value);
  return points;
}
const pesoSigned = n => (n < 0 ? "−" : "") + peso(Math.abs(n));
const pesoShort = n => (n < 0 ? "−" : "") + "₱" + Math.abs(n).toLocaleString("en-PH", { notation: "compact", maximumFractionDigits: 1 });
function niceStep(span) { const raw = span / 4, mag = 10 ** Math.floor(Math.log10(raw)); return [1, 2, 2.5, 5, 10].find(k => k * mag >= raw) * mag; }

function drawSales(box, points, { selected = "", onPick = null } = {}) {
  const top = Math.max(0, ...points.map(p => p.value)), low = Math.min(0, ...points.map(p => p.value));
  const total = round2(points.reduce((n, p) => n + p.value, 0)), step = niceStep(top - low || 100);
  const max = Math.max(step, Math.ceil(top / step) * step), min = Math.floor(low / step) * step, pct = v => (v - min) / (max - min) * 100;
  const big = make("b"), note = make("small");
  const show = p => { big.textContent = pesoSigned(p ? p.value : total); note.textContent = p ? `${p.full} · ${p.count} sale${p.count === 1 ? "" : "s"}` : "Total net sales"; };
  const ticks = []; for (let v = min; v <= max + step / 1e6; v += step) ticks.push(round2(v));
  const best = points.reduce((a, p) => p.value > (a ? a.value : 0) ? p : a, null), every = points.length > 12 ? 5 : 1;
  const bars = points.map((p, i) => {
    const a = pct(Math.min(0, p.value)), h = Math.abs(pct(p.value) - pct(0));
    const bar = make("i", { className: p.value < 0 ? "neg" : "" }); bar.style.bottom = a + "%"; bar.style.height = p.value ? `max(2px, ${h}%)` : "0";
    const tip = (p === best || p.key === selected) && p.value && points.length <= 12 ? make("em", { textContent: pesoShort(p.value) }) : null;
    if (tip) tip.style.bottom = `calc(${Math.max(pct(p.value), pct(0))}% + 3px)`;
    const col = make("button", { type: "button", className: "col" + (p.key === selected ? " on" : "") }, make("span", { className: "plot" }, bar, tip), make("span", { className: "xl", textContent: i % every && p.key !== selected ? "" : p.label }));
    col.setAttribute("aria-label", `${p.full}: ${pesoSigned(p.value)}, ${p.count} sales`);
    col.onpointerenter = col.onfocus = () => show(p);
    col.onclick = () => { show(p); if (onPick) onPick(p.key); };
    return col;
  });
  const grid = make("div", { className: "gridLines" }, ...ticks.map(v => { const l = make("span", { className: v ? "" : "zero" }, make("small", { textContent: pesoShort(v) })); l.style.bottom = pct(v) + "%"; return l; }));
  const plot = make("div", { className: "bars" }, grid, ...bars); plot.onpointerleave = e => { if (e.pointerType === "mouse") show(null); };
  const body = make("tbody", {}, ...points.filter(p => p.value || p.count).map(p => make("tr", {}, make("td", { textContent: p.full }), make("td", { className: "num", textContent: p.count }), make("td", { className: "num", textContent: pesoSigned(p.value) }))));
  show(null);
  box.classList.add("salesChart");
  box.replaceChildren(make("p", { className: "readout" }, big, note), plot,
    body.children.length ? make("details", { className: "noprint" }, make("summary", { textContent: "View as table" }), make("table", {}, make("thead", {}, make("tr", {}, make("th", { textContent: "Date" }), make("th", { className: "num", textContent: "Sales made" }), make("th", { className: "num", textContent: "Net sales" }))), body))
      : make("p", { className: "muted", textContent: "No sales in this period yet." }));
}
