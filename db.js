// Database sa loob ng iPad. Ang stock ay LAGING per piraso.
const db = new Dexie("PharmacyPOS");
db.version(1).stores({
  products: "++id, generic, brand, category",
  batches: "++id, productId, expiry",
  sales: "++id, date",
  saleItems: "++id, saleId, productId",
  adjustments: "++id, date, productId, batchId",
  settings: "key"
});

// Mga void at return ng benta
db.version(2).stores({ returns: "++id, saleId, date" });

// Mga supplier at ang presyo nila (puhunan natin) bawat gamot
db.version(3).stores({ suppliers: "++id, name", supplierPrices: "++id, supplierId, productId" })
  .upgrade(tx => linkSupplierNames(n => tx.table(n)));

// Purchase orders: nasa loob ng bawat PO ang items at ang mga delivery nito
db.version(4).stores({ purchaseOrders: "++id, supplierId, status" });

// Mga pagbabagong hindi pa naipapadala sa cloud (sync.js)
db.version(5).stores({ outbox: "++seq, batch" });
const SYNCED = ["products", "batches", "sales", "saleItems", "adjustments", "returns", "suppliers", "supplierPrices", "purchaseOrders", "settings"];
const SYNCED_SETTINGS = ["pin", "staffPin"]; // ang ibang settings ay sa device lang na ito
const local = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} } };
const syncOn = () => local.get("syncOn") === "1";
const fromCloud = new WeakSet(), announced = new WeakSet(); // mga transaction
let lastId = 0; // kapag naka-sync: ID na hindi magkakapareho kahit magkaibang device
const newId = () => lastId = Math.max(lastId + 1, (Date.now() - Date.UTC(2026, 0, 1)) * 4096 + Math.floor(Math.random() * 4096));
function nextNo(table) { // numero ng resibo o PO: letra ng device + bilang, hal. A000012
  const n = Number(local.get("seq-" + table) || 0) + 1;
  local.set("seq-" + table, n);
  return (local.get("device") || "") + String(n).padStart(table === "sales" ? 6 : 5, "0");
}
const sameValue = (a, b) => a === b || JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
const sorted = v => Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted(v[k])])) : v;
// Itinatala ang bawat pagbabago sa loob ng parehong transaction. Ang dami ng stock ay ipinapadala bilang dagdag/bawas,
// para magsama nang tama ang benta ng dalawang device.
db.use({ stack: "dbcore", name: "sync", create: down => ({ ...down,
  transaction: (stores, mode, o) => down.transaction(mode === "readwrite" && !stores.includes("outbox") ? [...stores, "outbox"] : stores, mode, o),
  table(name) {
    const t = down.table(name);
    if (!SYNCED.includes(name)) return t;
    const pk = name === "settings" ? "key" : "id", mine = k => name !== "settings" || SYNCED_SETTINGS.includes(k);
    const log = (trans, ops) => {
      if (!ops.length) return;
      if (!announced.has(trans)) { announced.add(trans); trans.addEventListener("complete", () => dispatchEvent(new Event("outbox"))); }
      return down.table("outbox").mutate({ type: "add", trans, values: ops });
    };
    return { ...t, mutate(req) {
      if (!syncOn() || fromCloud.has(req.trans)) return t.mutate(req);
      const { trans, type } = req;
      if (type === "delete" || type === "deleteRange") {
        const keys = type === "delete" ? Promise.resolve(req.keys) : t.query({ trans, values: false, query: { index: t.schema.primaryKey, range: req.range } }).then(r => r.result);
        return keys.then(ks => t.mutate(req).then(res => Promise.resolve(log(trans, ks.filter(mine).map(k => ({ t: name, k, op: "del" })))).then(() => res)));
      }
      const values = name === "settings" ? req.values : req.values.map(v => {
        if (v[pk] != null) return v;
        return { ...v, id: newId(), ...(name === "sales" || name === "purchaseOrders" ? { no: nextNo(name) } : {}) };
      });
      const before = type === "put" ? t.getMany({ trans, keys: values.map(v => v[pk]) }) : Promise.resolve([]);
      return before.then(old => t.mutate({ ...req, values }).then(res => {
        const ops = [];
        values.forEach((v, i) => {
          const k = v[pk], o = old[i];
          if (!mine(k)) return;
          if (!o) { ops.push({ t: name, k, op: "put", d: v }); return; }
          const d = {}, inc = {};
          for (const f of new Set([...Object.keys(o), ...Object.keys(v)])) {
            if (sameValue(o[f], v[f])) continue;
            if (name === "batches" && f === "qty") inc.qty = v.qty - o.qty; else d[f] = v[f] === undefined ? null : v[f];
          }
          if (Object.keys(d).length || inc.qty) ops.push({ t: name, k, op: "patch", d, inc });
        });
        return Promise.resolve(log(trans, ops)).then(() => res);
      }));
    } };
  }
}) });

const poNo = o => "PO-" + (o.no || String(o.id).padStart(5, "0"));
const PO_STATUS = { ordered: ["info", "Ordered"], partial: ["warn", "Partially received"], received: ["good", "Received"], cancelled: ["bad", "Cancelled"] };
const poOpen = po => po.status === "ordered" || po.status === "partial";

// Ginagawang supplier ang mga pangalang na-type dati sa "Add stock", at ikinakabit sa stock.
async function linkSupplierNames(table) {
  const ids = new Map();
  for (const s of await table("suppliers").toArray()) ids.set(s.name.toLowerCase(), s.id);
  for (const b of await table("batches").toArray()) {
    const name = (b.supplier || "").trim();
    if (!name || b.supplierId) continue;
    const key = name.toLowerCase();
    if (!ids.has(key)) ids.set(key, await table("suppliers").add({ name, contact: "", phone: "", email: "", address: "", added: new Date().toISOString() }));
    await table("batches").update(b.id, { supplierId: ids.get(key) });
  }
}

const NEAR_EXPIRY_DAYS = 90;
const pad = n => String(n).padStart(2, "0");
const dateText = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => dateText(new Date());
const daysFromNow = n => { const d = new Date(); d.setDate(d.getDate() + n); return dateText(d); };
// "2027-05" -> "2027-05-31" (puwede pang ibenta hanggang huling araw ng buwan)
const endOfMonth = ym => { const [y, m] = ym.split("-").map(Number); return dateText(new Date(y, m, 0)); };
const round2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
const peso = n => "₱" + Number(n || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// Halimbawa: Omeprazole (Inhibita) 40mg Tablet
const productName = p => [p.generic, p.brand && (p.generic ? `(${p.brand})` : p.brand), p.strength, p.form].filter(Boolean).join(" ");
// Kung paano binibilang ang isang piraso ng gamot: [pangalan, isa, marami]
const SOLD_BY = { piece: ["Piece", "piece", "pieces"], bottle: ["Bottle", "bottle", "bottles"], tube: ["Tube", "tube", "tubes"], sachet: ["Sachet", "sachet", "sachets"], pack: ["Pack", "pack", "packs"], vial: ["Vial or ampule", "vial", "vials"] };
const soldBy = p => SOLD_BY[p && p.soldBy] || SOLD_BY.piece;
const countText = (p, n) => `${n} ${soldBy(p)[n === 1 ? 1 : 2]}`;
const unitName = (p, unit) => unit === "box" ? "Box" : unit === "banig" ? "Blister pack" : soldBy(p)[0];
const unitLower = (p, unit) => unit === "piece" ? soldBy(p)[1] : unitName(p, unit).toLowerCase();
const unitPrice = (p, unit) =>
  unit === "box" ? (p.priceBox || round2(p.price * p.perBox)) :
  unit === "banig" ? (p.priceBanig || round2(p.price * p.perBanig)) : p.price;

// Puhunan sa isang unit ayon sa price list ng supplier. Kung walang presyo sa banig o box: piraso × dami.
const supplierCost = (sp, p, unit) =>
  unit === "box" ? (sp.priceBox || round2(sp.price * p.perBox)) :
  unit === "banig" ? (sp.priceBanig || round2(sp.price * p.perBanig)) : sp.price;
const byName = (a, b) => a.name.localeCompare(b.name);

async function loadInventory() {
  const [products, batches] = await Promise.all([db.products.toArray(), db.batches.toArray()]);
  const now = today(), near = daysFromNow(NEAR_EXPIRY_DAYS), map = new Map();
  for (const p of products) map.set(p.id, Object.assign(p, { batches: [], stock: 0, expired: 0, near: 0, pending: 0 }));
  for (const b of batches) {
    const p = map.get(b.productId);
    if (!p) continue;
    if (b.pending) p.pending++; // galing sa staff, wala pang puhunan
    if (b.qty < 0) p.short = (p.short || 0) - b.qty; // nabenta nang sobra habang parehong offline ang mga device
    if (b.qty === 0 && !b.pending) continue;
    p.batches.push(b);
    if (b.qty < 0) continue;
    if (b.expiry < now) p.expired += b.qty;
    else { p.stock += b.qty; if (b.expiry <= near) p.near += b.qty; }
  }
  for (const p of products) {
    p.batches.sort((a, b) => a.expiry.localeCompare(b.expiry));
    p.low = p.stock <= (p.reorder || 0);
  }
  return products.filter(p => !p.archived).sort((a, b) => productName(a).localeCompare(productName(b)));
}
