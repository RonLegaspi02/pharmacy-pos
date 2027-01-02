// PIN lock na may dalawang role: manager at staff. Ang <html class="locked"> ang nagtatago ng laman ng page hanggang ma-unlock.
// Tandaan: hindi nito ini-encrypt ang data. Lagyan pa rin ng passcode ang iPad.
const IDLE_MINUTES = 10, MAX_TRIES = 5, WAIT_SECONDS = 30;
const Lock = (() => {
  const root = document.documentElement;
  const box = make("dialog", { className: "lock" });
  document.body.append(box);
  let pageRole = null, pending = null; // role ng nakabukas na page; hinihintay na approval
  let digits = "", need = 4, onFull = null, busy = false, timer = 0;

  const seen = () => { try { return Number(sessionStorage.getItem("lastSeen")) || 0; } catch { return 0; } };
  const touch = () => { try { sessionStorage.setItem("lastSeen", Date.now()); } catch {} };
  const getRole = () => { try { return sessionStorage.getItem("role"); } catch { return null; } };
  const setRole = r => { try { sessionStorage.setItem("role", r); } catch {} };
  const forget = () => { try { sessionStorage.removeItem("lastSeen"); sessionStorage.removeItem("role"); } catch {} };
  const fresh = () => Date.now() - seen() < IDLE_MINUTES * 60000;
  const locked = () => root.classList.contains("locked");

  const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
  async function hash(text, salt) {
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(text), "PBKDF2", false, ["deriveBits"]);
    return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(salt), iterations: 150000 }, key, 256));
  }
  const getPin = async () => (await db.settings.get("pin"))?.value; // manager
  const getStaff = async () => (await db.settings.get("staffPin"))?.value;
  const matches = async (text, rec, field = "pin") => !!rec && await hash(text, rec.salt) === rec[field];

  // Bilang ng maling subok; naka-save para hindi malampasan sa pag-refresh.
  const tries = () => { try { return JSON.parse(localStorage.getItem("pinTries")) || { n: 0, until: 0 }; } catch { return { n: 0, until: 0 }; } };
  const setTries = t => { try { localStorage.setItem("pinTries", JSON.stringify(t)); } catch {} };
  const waitLeft = () => Math.min(WAIT_SECONDS, Math.ceil((tries().until - Date.now()) / 1000));

  function screen(title, info, length, full, links = []) {
    clearInterval(timer);
    digits = ""; need = length; onFull = full; busy = false;
    const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "⌫"].map(k => {
      if (!k) return make("span");
      const b = make("button", { type: "button", textContent: k, onclick: () => press(k) });
      if (k === "⌫") b.setAttribute("aria-label", "Delete");
      return b;
    });
    const msg = make("p", { className: "error" }); msg.setAttribute("role", "alert");
    box.replaceChildren(make("div", { className: "lockbox" }, make("h2", { textContent: title }), make("p", { className: "muted", textContent: info }), make("div", { className: "dots" }), msg,
      make("div", { className: "keys" }, ...keys), ...links.map(([t, fn]) => make("button", { type: "button", className: "link", textContent: t, onclick: fn }))));
    dots();
    if (!box.open) box.showModal();
  }
  const say = t => { const m = box.querySelector(".error"); if (m) m.textContent = t; };
  const dots = () => { const d = box.querySelector(".dots"); if (d) { d.replaceChildren(...Array.from({ length: need }, (_, i) => make("i", { className: i < digits.length ? "on" : "" }))); d.setAttribute("aria-label", `${digits.length} of ${need} digits entered`); } };
  async function press(k) {
    if (busy || !onFull) return;
    if (k === "⌫") digits = digits.slice(0, -1); else if (digits.length < need) { digits += k; say(""); }
    dots();
    if (digits.length < need) return;
    busy = true;
    const entered = digits;
    try { await onFull(entered); } catch (e) { say(e.message); }
    if (digits === entered) { digits = ""; dots(); }
    busy = false;
  }
  addEventListener("keydown", e => {
    if (!box.open || !onFull) return;
    if (/^\d$/.test(e.key)) press(e.key); else if (e.key === "Backspace") press("⌫");
  });

  // Tinitingnan ang PIN o recovery code, may paghihintay matapos ang 5 mali.
  // Ibinabalik kung kaninong PIN: "manager" o "staff".
  async function check(text, field, allowStaff = false) {
    if (waitLeft() > 0) throw new Error(`Too many tries. Wait ${waitLeft()} seconds.`);
    const who = await matches(text, await getPin(), field) ? "manager" : allowStaff && await matches(text, await getStaff()) ? "staff" : null;
    if (who) { setTries({ n: 0, until: 0 }); return who; }
    const n = tries().n + 1, stop = n >= MAX_TRIES;
    setTries({ n: stop ? 0 : n, until: stop ? Date.now() + WAIT_SECONDS * 1000 : 0 });
    throw new Error(stop ? `Too many tries. Wait ${WAIT_SECONDS} seconds.` : `Wrong ${field === "pin" ? "PIN" : "recovery code"}. ${MAX_TRIES - n} tries left.`);
  }

  const hide = () => { onFull = null; box.close(); box.replaceChildren(); };
  function open(role) {
    setRole(role); touch();
    if (role !== pageRole) return location.reload(); // ibang user: buuin ulit ang page ayon sa role
    root.classList.remove("locked"); hide();
  }
  const cancel = [["Cancel", hide]];
  const settle = ok => { const p = pending; pending = null; if (p) p(ok); };
  // Para sa void at return ng staff: kailangan ang Manager PIN.
  const approve = why => new Promise(done => {
    pending = done;
    screen("Manager PIN needed", why, 4, async p => { await check(p, "pin"); hide(); settle(true); }, [["Cancel", () => { hide(); settle(false); }]]);
  });
  function askPin() {
    screen("Enter PIN", "Enter the manager PIN or the staff PIN.", 4, async p => { open(await check(p, "pin", true)); }, [["Forgot manager PIN?", askRecovery]]);
  }
  function askRecovery() {
    screen("Recovery code", "Enter the 8-digit code you wrote down when the manager PIN was made.", 8, async c => { await check(c, "recovery"); create(false); }, [["Back", askPin]]);
  }
  const easy = p => { if (/^(\d)\1{3}$/.test(p) || p === "1234") throw new Error("That PIN is too easy to guess. Choose another."); };
  const newSalt = () => hex(crypto.getRandomValues(new Uint8Array(16)));
  function create(canCancel, info = "Choose 4 digits. Only the manager should know this PIN.") {
    screen("Create the manager PIN", info, 4, async first => {
      easy(first);
      if (await matches(first, await getStaff())) throw new Error("The staff already uses that PIN. Choose another.");
      screen("Enter the PIN again", "Type the same 4 digits.", 4, async second => {
        if (first !== second) { create(canCancel); say("The PINs did not match. Try again."); return; }
        const salt = newSalt();
        const code = [...crypto.getRandomValues(new Uint32Array(8))].map(n => n % 10).join("");
        await db.settings.put({ key: "pin", value: { salt, pin: await hash(first, salt), recovery: await hash(code, salt) } });
        setTries({ n: 0, until: 0 });
        showCode(code);
      }, canCancel ? cancel : []);
    }, canCancel ? cancel : syncOn() ? [] : [["Already used on another device? Connect", () => Sync.connect()]]);
  }
  function showCode(code) {
    onFull = null;
    box.replaceChildren(make("div", { className: "lockbox" }, make("h2", { textContent: "Write down this recovery code" }),
      make("p", { className: "code", textContent: code.slice(0, 4) + " " + code.slice(4) }),
      make("p", { textContent: "You need it if you forget the PIN. It will not be shown again. Keep it on paper, away from the iPad." }),
      make("button", { type: "button", className: "main wide", textContent: "I wrote it down", onclick: () => open("manager") })));
  }
  function setStaff(done) {
    screen("Set the staff PIN", "Choose 4 digits for the staff.", 4, async first => {
      easy(first);
      if (await matches(first, await getPin())) throw new Error("It must be different from the manager PIN.");
      screen("Enter the staff PIN again", "Type the same 4 digits.", 4, async second => {
        if (first !== second) { setStaff(done); say("The PINs did not match. Try again."); return; }
        const salt = newSalt();
        await db.settings.put({ key: "staffPin", value: { salt, pin: await hash(first, salt) } });
        hide(); done();
      }, cancel);
    }, cancel);
  }

  // Manager -> Staff lang (gagawa muna ng Staff PIN kung wala pa). Ang staff ay walang daan papuntang Manager:
  // ang manager ay magla-login sa lock screen gamit ang sarili niyang PIN.
  async function switchUser() {
    if (pageRole !== "manager") return;
    return await getStaff() ? open("staff") : setStaff(() => open("staff"));
  }

  async function lock() {
    root.classList.add("locked"); forget(); settle(false);
    try { (await getPin()) ? askPin() : create(false); }
    catch (e) { screen("Could not open the app", e.message, 4, null); }
  }
  box.addEventListener("cancel", e => e.preventDefault());
  box.addEventListener("close", () => { if (locked()) box.showModal(); }); // hindi maisasara gamit ang Esc

  for (const t of ["pointerdown", "keydown"]) addEventListener(t, () => { if (!locked() && fresh()) touch(); }, true);
  const verify = () => { if (locked()) return; if (!fresh()) lock(); else if (getRole() !== pageRole) { root.classList.add("locked"); location.reload(); } };
  setInterval(verify, 10000);
  addEventListener("pageshow", verify);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) verify(); });

  if (fresh() && getRole()) {
    pageRole = root.dataset.role = getRole();
    if (root.dataset.only === "manager" && pageRole !== "manager") location.replace("./index.html");
    else open(pageRole);
  } else lock();
  return { lock, switchUser, approve, setStaff, role: () => pageRole || "staff", change: () => screen("Change manager PIN", "Enter the current manager PIN first.", 4, async p => { await check(p, "pin"); create(true, "Choose a new 4-digit manager PIN. You will also get a new recovery code."); }, cancel) };
})();
const isManager = () => Lock.role() === "manager";
const roleName = r => r === "manager" ? "Manager" : r === "staff" ? "Staff" : "";
