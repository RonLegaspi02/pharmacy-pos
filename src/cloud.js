// Koneksyon sa Firebase. Binubuo bilang ../cloud.js:
//   npm i firebase esbuild && npx esbuild src/cloud.js --bundle --minify --format=iife --global-name=Cloud --outfile=cloud.js
// Ang config ay hindi sikreto. Ang nagpoprotekta sa data ay ang login at ang firestore.rules.
import { initializeApp } from "firebase/app";
import { initializeAuth, indexedDBLocalPersistence, signInWithEmailAndPassword, signOut, onAuthStateChanged } from "firebase/auth";
import { initializeFirestore, doc, collection, getDoc, runTransaction, onSnapshot, query, where, orderBy, serverTimestamp, increment, Timestamp } from "firebase/firestore";

const app = initializeApp({
  apiKey: "AIzaSyBURDCldfHWgsMu3qD5joSndJ7UYrXpFww", authDomain: "mar-n-tess-pos.firebaseapp.com", projectId: "mar-n-tess-pos",
  storageBucket: "mar-n-tess-pos.firebasestorage.app", messagingSenderId: "790673334930", appId: "1:790673334930:web:00e82e488a5d0e8d58bc4b"
});
const auth = initializeAuth(app, { persistence: indexedDBLocalPersistence });
const fs = initializeFirestore(app, { ignoreUndefinedProperties: true, experimentalAutoDetectLongPolling: true });
const rows = collection(fs, "shops/main/rows"), infoRef = doc(fs, "shops/main/meta/info");

const row = s => { const d = s.data(); return { t: d.t, k: d.k, d: d.d, del: d.del, u: { s: d._u.seconds, n: d._u.nanoseconds } }; };

export const user = () => new Promise(done => { const stop = onAuthStateChanged(auth, u => { stop(); done(u && u.email); }); });
export const signIn = (email, password) => signInWithEmailAndPassword(auth, email, password).then(r => r.user.email);
export const leave = () => signOut(auth);
export const info = async () => { const d = await getDoc(infoRef); return d.exists() ? d.data() : null; };
export const register = () => runTransaction(fs, async tx => {
  const d = await tx.get(infoRef), devices = (d.exists() ? d.data().devices : 0) + 1;
  tx.set(infoRef, { devices, updated: serverTimestamp() });
  return devices;
});
// Bawat batch ay may "ack": kapag naipadala na pero naputol bago namin nalaman, hindi na uulitin.
export const push = (batch, ops) => runTransaction(fs, async tx => {
  const ack = doc(fs, "shops/main/acks", batch);
  if ((await tx.get(ack)).exists()) { // naipadala na dati: ibalik ang kasalukuyang laman para maitama ang device
    const now = [];
    for (const id of new Set(ops.map(o => `${o.t}_${o.k}`))) { const d = await tx.get(doc(rows, id)); if (d.exists()) now.push(row(d)); }
    return now;
  }
  for (const o of ops) {
    const ref = doc(rows, `${o.t}_${o.k}`), base = { t: o.t, k: o.k, _u: serverTimestamp() };
    if (o.op === "put") tx.set(ref, { ...base, d: o.d, del: false });
    else if (o.op === "del") tx.set(ref, { ...base, d: {}, del: true });
    else tx.set(ref, { ...base, d: { ...o.d, ...Object.fromEntries(Object.entries(o.inc || {}).map(([f, n]) => [f, increment(n)])) } }, { merge: true });
  }
  tx.set(ack, { _u: serverTimestamp() });
  return [];
});
// Kinukuha ang lahat ng nagbago mula sa cursor, tapos tuloy-tuloy na nakikinig.
export const listen = (cursor, onRows, onError) => onSnapshot(
  query(rows, where("_u", ">", cursor ? new Timestamp(Math.max(0, cursor.s - 60), cursor.n) : new Timestamp(0, 0)), orderBy("_u")),
  s => onRows(s.docChanges().filter(c => c.type !== "removed").map(c => row(c.doc))), onError);
