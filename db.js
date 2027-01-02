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
const poNo = id => "PO-" + String(id).padStart(5, "0");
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
const productName = p => [p.generic, p.brand && `(${p.brand})`, p.strength, p.form].filter(Boolean).join(" ");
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
    if (b.qty <= 0 && !b.pending) continue;
    p.batches.push(b);
    if (b.expiry < now) p.expired += b.qty;
    else { p.stock += b.qty; if (b.expiry <= near) p.near += b.qty; }
  }
  for (const p of products) {
    p.batches.sort((a, b) => a.expiry.localeCompare(b.expiry));
    p.low = p.stock <= (p.reorder || 0);
  }
  return products.filter(p => !p.archived).sort((a, b) => productName(a).localeCompare(productName(b)));
}
