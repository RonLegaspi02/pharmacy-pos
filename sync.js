// Sync ng lahat ng device. Sa device pa rin unang nase-save ang lahat (kaya gumagana offline), tapos ipinapadala sa cloud.
const Sync = (() => {
  let Cloud = null, state = syncOn() ? "connecting" : "off", running = null, again = false;
  const exclusive = fn => navigator.locks ? navigator.locks.request("mnt-sync", fn) : fn(); // isang tab lang ang nagsi-sync
  const loadCloud = () => Cloud ? Promise.resolve(Cloud) : new Promise((ok, no) => {
    const s = make("script", { src: "./cloud.js" });
    s.onload = () => ok(Cloud = window.Cloud); s.onerror = () => no(new Error("Could not load the sync files. Check the internet."));
    document.head.append(s);
  });
  const TEXT = { off: "⚪ Sync is off: data stays on this device only", connecting: "⏳ Connecting...", synced: "✅ Synced with all devices", pending: "⏳ Sending changes...", offline: "📴 No internet. Changes will be sent when it is back", login: "⚠️ Sign in again to continue syncing", error: "❌ Sync problem" };
  async function show(s, detail = "") {
    state = s;
    const n = el("net"), waiting = s === "off" ? 0 : await db.outbox.count();
    if (el("syncNote")) el("syncNote").textContent = TEXT[s] + (detail ? ": " + detail : "") + (waiting && s !== "pending" ? ` (${waiting} waiting)` : "") + (s !== "off" && local.get("device") ? ` · Device ${local.get("device")}` : "");
    if (el("syncBtn")) el("syncBtn").textContent = s === "off" ? "Sync devices" : s === "login" ? "Sign in again" : "Sync options";
    if (n && s !== "off") { n.classList.toggle("wait", s === "pending" || s === "connecting"); n.classList.toggle("bad", s === "login" || s === "error"); n.title = TEXT[s]; n.setAttribute("aria-label", TEXT[s]); }
    if ((s === "login" || s === "error") && el("openSettings")) el("openSettings").classList.add("dot");
  }

  // ---------- Padala ----------
  async function push() {
    if (!Cloud || state === "off" || state === "login" || !navigator.onLine) return;
    if (running) { again = true; return running; }
    running = (async () => {
      do {
        again = false;
        for (let more = true, fix = []; more;) {
          more = await exclusive(async () => {
          const first = await db.outbox.orderBy("seq").first();
          if (!first) return false;
          show("pending");
          let batch = first.batch;
          if (!batch) { // tinatatakan muna ang grupo, para iisa pa rin kahit maputol at maulit
            batch = (local.get("device") || "X") + "-" + newId();
            const keys = await db.outbox.orderBy("seq").limit(150).filter(r => !r.batch).primaryKeys();
            await db.outbox.where("seq").anyOf(keys).modify({ batch });
          }
          const ops = await db.outbox.where("batch").equals(batch).sortBy("seq");
          fix = await Cloud.push(batch, ops);
          await db.outbox.where("batch").equals(batch).delete();
          return true;
          });
          if (fix.length) { await apply(fix, false); fix = []; }
        }
      } while (again);
      show("synced");
    })().catch(e => show(navigator.onLine ? "error" : "offline", navigator.onLine ? e.message : "")).finally(() => { running = null; });
    return running;
  }

  // ---------- Tanggap ----------
  const apply = (docs, advance = true) => exclusive(async () => {
    let changed = false;
    await db.transaction("rw", db.tables, async () => {
      fromCloud.add(Dexie.currentTransaction.idbtrans);
      const mine = new Map(); // ang hindi pa naipapadala ay ipinapatong sa galing sa cloud
      for (const o of await db.outbox.orderBy("seq").toArray()) { const id = o.t + "_" + o.k; mine.set(id, [...(mine.get(id) || []), o]); }
      let cursor = (await db.settings.get("cursor"))?.value || null;
      for (const x of docs) {
        if (!SYNCED.includes(x.t)) continue;
        let v = x.del ? null : { ...x.d };
        for (const o of mine.get(x.t + "_" + x.k) || []) {
          if (o.op === "put") v = { ...o.d }; else if (o.op === "del") v = null;
          else if (v) { Object.assign(v, o.d); for (const f in o.inc) v[f] = (v[f] || 0) + o.inc[f]; }
        }
        const t = db.table(x.t), now = await t.get(x.k);
        if (v ? !sameValue(now, v) : now) { changed = true; if (v) await t.put(v); else await t.delete(x.k); }
        if (!advance) continue; // pagtatama lang; hindi inuusad ang cursor
        if (!cursor || x.u.s > cursor.s || (x.u.s === cursor.s && x.u.n > cursor.n)) cursor = x.u;
      }
      if (cursor) await db.settings.put({ key: "cursor", value: cursor });
    });
    if (changed && window.onSynced) await window.onSynced();
  });

  let stop = null;
  async function start() {
    if (!syncOn()) return show("off");
    show(navigator.onLine ? "connecting" : "offline");
    try {
      await loadCloud();
      if (!await Cloud.user()) return show("login");
      const cursor = (await db.settings.get("cursor"))?.value || null;
      if (stop) stop();
      return await new Promise(ready => { stop = Cloud.listen(cursor, docs => apply(docs).then(() => { show(navigator.onLine ? "synced" : "offline"); push(); ready(); }).catch(e => { show("error", e.message); retry(); ready(); }), e => { retry(); show("error", e.code === "permission-denied" ? "access was refused. Check the login" : e.message); ready(); }); });
    } catch (e) { show(navigator.onLine ? "error" : "offline", navigator.onLine ? e.message : ""); retry(); }
  }
  // Kapag pumalya: itigil ang pakikinig at magsimula ulit sa huling naitala, para walang malaktawan.
  let timer = 0;
  const retry = () => { if (stop) { stop(); stop = null; } clearTimeout(timer); timer = setTimeout(() => state !== "off" && state !== "login" && start(), 8000); };
  addEventListener("outbox", () => push());
  addEventListener("online", () => state === "off" || (stop ? push() : start()));
  addEventListener("offline", () => state === "off" || show("offline"));
  document.addEventListener("visibilitychange", () => { if (!document.hidden && stop) push(); });

  // ---------- Pagkonekta ng device ----------
  const box = make("dialog", { className: "syncDlg" }); document.body.append(box);
  const letter = n => String.fromCharCode(65 + (n - 1) % 26) + (n > 26 ? Math.floor((n - 1) / 26) + "-" : "");
  const button = (text, cls, fn) => make("button", { type: "button", textContent: text, className: cls, onclick: fn });
  function page(title, lines, buttons) {
    box.replaceChildren(make("h2", { textContent: title }), ...lines.map(t => typeof t === "string" ? make("p", { textContent: t }) : t), make("p", { className: "error" }), make("div", { className: "row actions" }, ...buttons));
    if (!box.open) box.showModal();
  }
  const busy = text => page(text, ["Keep the app open."], []);
  const closeBtn = () => button("Cancel", "", () => box.close());
  async function wipe(keepPins) {
    await db.transaction("rw", db.tables, async () => {
      fromCloud.add(Dexie.currentTransaction.idbtrans);
      const keep = keepPins ? (await db.settings.bulkGet(SYNCED_SETTINGS)).filter(Boolean) : [];
      for (const t of db.tables) await t.clear();
      await db.settings.bulkPut(keep);
    });
  }
  const queueAll = () => db.transaction("rw", db.tables, async () => {
    await db.outbox.clear();
    for (const t of SYNCED) for (const d of await db.table(t).toArray()) { const k = t === "settings" ? d.key : d.id; if (t !== "settings" || SYNCED_SETTINGS.includes(k)) await db.outbox.add({ t, k, op: "put", d }); }
  });
  async function link(mode) { // upload: data ng device na ito; empty: blangko; download: galing sa cloud
    try {
      busy(mode === "download" ? "Getting the pharmacy data..." : "Setting up...");
      const top = async t => { const r = await db.table(t).orderBy("id").last(); return r ? r.id : 0; };
      const seqs = mode === "upload" ? [await top("sales"), await top("purchaseOrders")] : [0, 0];
      const n = await Cloud.register();
      if (mode !== "upload") await wipe(mode === "empty");
      local.set("device", letter(n)); local.set("seq-sales", seqs[0]); local.set("seq-purchaseOrders", seqs[1]); local.set("syncOn", "1");
      if (mode !== "download") await queueAll();
      state = "connecting";
      await start(); await push();
      if (mode === "download") try { sessionStorage.removeItem("lastSeen"); } catch {} // PIN ng botika na ang gagamitin
      location.reload();
    } catch (e) { page("Could not connect", [e.message], [closeBtn()]); }
  }
  async function connect() {
    if (syncOn() && state !== "login") return page("Sync options", [el("syncNote") ? el("syncNote").textContent : "", "Disconnecting stops the sync on this device only. The data stays here and on the other devices."],
      [button("Disconnect", "danger", async () => {
        if (await db.outbox.count()) { box.querySelector(".error").textContent = "Some changes are not sent yet. Connect to the internet first."; return; }
        local.set("syncOn", null); if (stop) stop(); await loadCloud().then(c => c.leave()).catch(() => {}); location.reload();
      }), button("Close", "main", () => box.close())]);
    const email = make("input", { type: "email", autocomplete: "username", autocapitalize: "off" }), pass = make("input", { type: "password", autocomplete: "current-password" });
    const go = button("Connect", "main", async () => {
      const err = box.querySelector(".error"); err.textContent = ""; go.disabled = true;
      try {
        if (!navigator.onLine) throw new Error("This step needs internet.");
        await loadCloud(); await Cloud.signIn(email.value.trim(), pass.value);
        if (syncOn()) { box.close(); return start(); }
        const info = await Cloud.info(), mine = await db.products.count() + await db.sales.count();
        if (info) return mine ? page("Replace the data on this device?", [`This device has ${await db.products.count()} products and ${await db.sales.count()} sales. They will be erased and replaced with the pharmacy data from the other devices. Make a backup first if you need them.`, "The PIN of this device will also become the pharmacy PIN."], [closeBtn(), button("Replace and connect", "danger", () => link("download"))]) : link("download");
        if (!await db.settings.get("pin")) return page("Create the PIN first", ["No other device is connected yet. Create the manager PIN on this device, then open Settings › Sync devices."], [button("OK", "main", () => box.close())]);
        page("Start the shared data", ["This is the first device. What should all devices start with?"], [closeBtn(), button("Start empty", "", () => page("Erase the data on this device?", ["All medicines, stock, and sales on this device will be erased. The PINs stay."], [closeBtn(), button("Erase and start empty", "danger", () => link("empty"))])), button("Use this device’s data", "main", () => link("upload"))]);
      } catch (e) { err.textContent = /invalid|wrong|user-not-found/.test(e.code || "") ? "Wrong email or password." : e.code === "auth/too-many-requests" ? "Too many tries. Wait a few minutes." : e.message; } finally { go.disabled = false; }
    });
    page("Sync devices", ["Sign in with the pharmacy login. You only do this once on each device.", make("label", {}, "Email", email), make("label", {}, "Password", pass)], [closeBtn(), go]);
    pass.onkeydown = e => { if (e.key === "Enter") go.click(); };
  }
  box.addEventListener("close", () => { if (document.documentElement.classList.contains("locked")) { const l = document.querySelector("dialog.lock"); if (l && !l.open) l.showModal(); } });
  start();
  return { connect, push, start, state: () => state };
})();
