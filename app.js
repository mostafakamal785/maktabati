"use strict";
/* مكتبتي: a personal web-novel library that lives on the device (IndexedDB).
   No server and no account. Devices sync by exporting a file on one and importing it on the other. */

const STATUS = {reading:"أقرأ الآن", planned:"أنوي قراءتها", paused:"متوقفة", done:"مكتملة", dropped:"تركتها", ignored:"متجاهلة"};
const ORDER = ["reading","planned","paused","done","dropped","ignored"];
const PROGRESS_FIELDS = ["title","altTitle","url","chapter","total","status","rating","note","shelves","titleAr","descAr","deleted","customCover","links","lastChapterUrl","lastReadAt","seenLatest","catSlug","seenFull","queue"];
const CATALOG_FIELDS = ["desc","genres","author","source","coverUrl"];
const $ = s => document.querySelector(s);
// Latin and Arabic titles keep the key they always had. A title with letters of another script (Chinese,
// Korean, ...) keeps all its letters, and one made of symbols only keeps itself, so no two share "".
const OTHER_SCRIPT = /[^\p{Script=Latin}\p{Script=Arabic}\P{L}]/u;
const KEY = s => { s = (s||"").toLowerCase(); return OTHER_SCRIPT.test(s) ? s.replace(/[^\p{L}\p{N}]/gu,"") : s.replace(/[^a-z0-9؀-ۿ]/g,"") || s.trim(); };

let db, all = [], coverUrls = new Map(), detailKey = null, meta = {};
let view = {q:"", status:"all", shelves:[], genres:[], cats:[], sort:"recent"};
try { Object.assign(view, JSON.parse(localStorage.getItem("view")||"{}"), {q:""}); } catch(e) {}

/* ---------- storage ---------- */
function openDB(){
  return new Promise((res, rej) => {
    const r = indexedDB.open("maktabati", 1);
    r.onupgradeneeded = () => { const d = r.result; d.createObjectStore("novels", {keyPath:"key"}); d.createObjectStore("covers"); d.createObjectStore("meta"); };
    r.onsuccess = () => { db = r.result; res(); };
    r.onerror = () => rej(r.error);
  });
}
// runs op on one store inside a single transaction; resolves with the request's result when the transaction commits
function idb(store, mode, op){
  return new Promise((res, rej) => {
    const t = db.transaction(store, mode); const r = op(t.objectStore(store));
    t.oncomplete = () => res(r && "result" in r ? r.result : undefined);
    t.onerror = t.onabort = () => rej(t.error);
  });
}
const putCover = (k, blob) => idb("covers", "readwrite", s => s.put(blob, k));
const setMeta = (k, v) => { meta[k] = v; return idb("meta", "readwrite", s => s.put(v, k)); };

const BIG_META = ["draftVoice", "catalog", "class", "tags", "fresh", "arabic", "trending", "avoid", "length", "pace"];
async function bigMeta(k){ if (meta[k] === undefined){ const v = await idb("meta", "readonly", s => s.get(k)); if (meta[k] === undefined) meta[k] = v; } return meta[k]; }
async function loadAll(keepCovers){
  all = adopt(await idb("novels", "readonly", s => s.getAll()));
  if (!keepCovers){
    let kr; const blobs = await idb("covers", "readonly", s => { kr = s.getAllKeys(); return s.getAll(); }), keys = kr.result;
    coverUrls.forEach(u => URL.revokeObjectURL(u)); coverUrls.clear();
    keys.forEach((k, i) => coverUrls.set(k, URL.createObjectURL(blobs[i])));
  }
  // the catalog files (some 6 MB) are left for bigMeta, so the library shows without waiting for them
  const next = {persisted: meta.persisted}; // known from the browser, not stored
  BIG_META.forEach(k => { if (k in meta) next[k] = meta[k]; });
  const mk = (await idb("meta", "readonly", s => s.getAllKeys())).filter(k => !BIG_META.includes(k));
  if (mk.length) await idb("meta", "readonly", s => { let r; mk.forEach(k => { r = s.get(k); const q = r; q.addEventListener("success", () => next[k] = q.result); }); return r; });
  meta = next;
}
const lib = () => all.filter(n => !n.deleted);
const find = k => k ? all.find(n => n.key === k || (n.aliases||[]).includes(k)) : null;

async function save(n, touch = true, options = {}){
  if (n.queue && ["done","dropped","ignored"].includes(n.status)) n.queue = null; // finished or left: nothing to read next
  if (touch) n.updatedAt = Date.now();
  await putNovels([n], options);
  const i = all.findIndex(x => x.key === n.key); if (i >= 0) all[i] = n; else all.push(n);
  render();
}

/* ---------- small helpers ---------- */
function el(tag, cls, text){ const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
function btn(cls, text, fn, label){ const b = el("button", cls, text); b.type = "button"; if (fn) b.onclick = fn; if (label) b.setAttribute("aria-label", label); return b; }
function toast(t, action, fn){
  const box = $("#toast"); box.innerHTML = ""; const sp = el("span", "", t);
  if (action){ const b = btn("toast-act", action, () => { box.innerHTML = ""; fn(); }); sp.appendChild(b); }
  box.appendChild(sp); clearTimeout(toast.t); toast.t = setTimeout(() => box.innerHTML = "", action ? 6000 : 2400);
}
function ago(t){
  if (!t) return ""; const d = Math.floor((Date.now() - t) / 86400000);
  const say = (x, one, two, few, many) => "قبل " + (x === 1 ? one : x === 2 ? two : x + " " + (x <= 10 ? few : many));
  if (d <= 0) return "اليوم"; if (d === 1) return "أمس"; if (d < 30) return say(d, "يوم", "يومين", "أيام", "يوما");
  if (d < 365) return say(Math.floor(d / 30), "شهر", "شهرين", "أشهر", "شهرا"); return say(Math.floor(d / 365), "سنة", "سنتين", "سنوات", "سنة");
}
function similar(a, b){
  if (a === b) return 1; const m = a.length, n = b.length; if (!m || !n) return 0;
  const d = Array(n + 1).fill(0).map((_, j) => j);
  for (let i = 1; i <= m; i++){ let p = d[0]; d[0] = i; for (let j = 1; j <= n; j++){ const t = d[j]; d[j] = Math.min(d[j] + 1, d[j-1] + 1, p + (a[i-1] === b[j-1] ? 0 : 1)); p = t; } }
  return 1 - d[n] / Math.max(m, n);
}
function saveView(){ try { localStorage.setItem("view", JSON.stringify({...view, q:""})); } catch(e) {} }
function coverNode(n, big){
  const box = el("div", "cover"); const url = coverUrls.get(n.key);
  const src = url || n.coverUrl;
  if (src){ const im = document.createElement("img"); im.src = src; im.alt = ""; im.loading = "lazy"; im.onerror = () => { box.textContent = (n.title || "؟").trim().charAt(0); }; box.appendChild(im); }
  else box.textContent = (n.title || "؟").trim().charAt(0).toUpperCase();
  if (big) box.style.cursor = "default";
  return box;
}
// a cover shown full screen; tap anywhere or press back to close
function zoomCover(src){
  if (!src) return;
  const z = el("div", "zoom"); z.setAttribute("role", "dialog"); z.setAttribute("aria-label", "الغلاف مكبّرًا");
  const im = document.createElement("img"); im.src = src; im.alt = ""; z.appendChild(im);
  z.onclick = back; pushLayer(z);
}
function allShelves(){ const s = new Set(meta.shelves || []); visible().forEach(n => (n.shelves||[]).forEach(x => s.add(x))); return [...s].sort((a, b) => a.localeCompare(b, "ar")); }
function allGenres(){ const s = new Map(); visible().forEach(n => (n.genres||[]).forEach(g => s.set(g, (s.get(g)||0) + 1))); return [...s].sort((a, b) => b[1] - a[1]); }

/* ---------- layers: novel page and sheets close with the phone's back button ---------- */
const layers = [];
function pushLayer(node, onClose){ $("#layer").appendChild(node); layers.push({node, onClose}); history.pushState({layer: layers.length}, ""); }
let leaving = 0; // steps asked for and not yet done: a second call before popstate must never walk out of the app
function back(steps){ steps = Math.min(typeof steps === "number" ? steps : 1, layers.length - leaving); if (steps > 0){ leaving += steps; history.go(-steps); } } // also used directly as a click handler
// one popstate can stand for several steps (history.go(-2)), so close down to the depth history now reports
window.addEventListener("popstate", e => {
  const depth = (e.state && e.state.layer) || 0;
  leaving = 0;
  while (layers.length > depth){ const L = layers.pop(); L.node.remove(); if (L.onClose) L.onClose(); }
});

/* ---------- quick change: status and lists from the card, in one sheet ---------- */
function quickSheet(n){
  const f = sheet(n.title); f.querySelector("h2").dir = "auto";
  f.appendChild(el("p", "section-title", "الحالة"));
  const sg = el("div", "status-grid");
  ORDER.forEach(k => { const b = btn("status-opt s-" + k, STATUS[k], async () => { if (n.status !== k){ n.status = k; await save(n); if (k === "paused") toast("صارت «" + STATUS[k] + "»", "اكتب أين وصلت", () => noteSheet(n)); else if (k === "dropped") toast("صارت «" + STATUS[k] + "»", "لماذا؟", () => whySheet(n)); else toast("صارت «" + STATUS[k] + "»"); } back(); }); b.setAttribute("aria-pressed", n.status === k); sg.appendChild(b); });
  f.appendChild(sg);
  if (!n.blocked) f.appendChild(btn("btn", "👎 لم تعجبني، لا تظهرها ثانية", () => dislike(n, true)));
  f.appendChild(btn("btn", "🎤 ملاحظة جديدة", () => { back(); setTimeout(() => noteSheet(n), 80); }));
  f.appendChild(el("p", "section-title", "القوائم"));
  const lg = el("div", "grid-opts");
  const paint = () => { lg.innerHTML = "";
    allShelves().forEach(s => { const on = (n.shelves||[]).includes(s); const b = btn("shelf-toggle", s, async () => { n.shelves = on ? n.shelves.filter(x => x !== s) : [...(n.shelves||[]), s]; await save(n); paint(); }); b.setAttribute("aria-pressed", on); lg.appendChild(b); });
    lg.appendChild(btn("shelf-toggle", "+ قائمة جديدة", () => newShelfSheet(n, paint))); };
  paint(); f.appendChild(lg);
  if (!["done","dropped","ignored"].includes(n.status)){ f.appendChild(el("p", "section-title", "التالي في القراءة")); const qa = el("div", "acts"); qa.append(...queueButtons(n, () => back())); f.appendChild(qa); }
  const acts = el("div", "acts"); acts.append(btn("btn", "صفحة الرواية", () => { back(); setTimeout(() => detail(n.key), 60); }), btn("btn", "تعديل", () => { back(); setTimeout(() => editSheet(n), 60); }));
  f.appendChild(acts);
}

/* ---------- multi-select: long-press a card, then change status or lists for all of them ---------- */
let sel = null, selBar = null;
function longPress(node, fn){
  let t = null, x = 0, y = 0;
  node.addEventListener("pointerdown", e => { x = e.clientX; y = e.clientY; t = setTimeout(() => { t = null; node.dataset.lp = "1"; if (navigator.vibrate) navigator.vibrate(15); fn(); }, 480); });
  const cancel = () => { if (t){ clearTimeout(t); t = null; } };
  node.addEventListener("pointerup", cancel); node.addEventListener("pointercancel", cancel); node.addEventListener("pointerleave", cancel);
  node.addEventListener("pointermove", e => { if (Math.abs(e.clientX - x) + Math.abs(e.clientY - y) > 12) cancel(); });
  // the click that ends a long-press must not also open the novel or toggle it again
  node.addEventListener("click", e => { if (node.dataset.lp){ delete node.dataset.lp; e.stopPropagation(); e.preventDefault(); } }, true);
  node.addEventListener("contextmenu", e => e.preventDefault());
}
function startSelect(k){
  sel = new Set(k ? [k] : []);
  selBar = el("div", "selbar");
  pushLayer(selBar, () => { sel = null; selBar = null; render(); });
  render();
}
function toggleSel(k){ if (sel.has(k)) sel.delete(k); else sel.add(k); const c = document.querySelector('.card[data-key="' + CSS.escape(k) + '"]'); if (c) c.classList.toggle("selected", sel.has(k)); updateSelBar(); }
function updateSelBar(){
  if (!selBar) return; selBar.innerHTML = ""; const inner = el("div", "inner");
  inner.appendChild(el("span", "sel-count", sel.size + " محددة"));
  const shown = [...document.querySelectorAll(".card[data-key]")].map(c => c.dataset.key);
  const acts = el("div", "acts");
  acts.append(
    btn("btn", shown.every(k => sel.has(k)) && shown.length ? "لا شيء" : "الكل", () => { const allOn = shown.every(k => sel.has(k)); shown.forEach(k => allOn ? sel.delete(k) : sel.add(k)); render(); }),
    Object.assign(btn("btn primary", "الحالة", bulkStatusSheet), {disabled: !sel.size}),
    Object.assign(btn("btn primary", "القوائم", bulkListsSheet), {disabled: !sel.size}),
    Object.assign(btn("btn danger", "حذف", bulkDelete), {disabled: !sel.size}),
    btn("btn", "إلغاء", () => back()));
  inner.appendChild(acts); selBar.appendChild(inner);
}
const picked = () => lib().filter(n => sel && sel.has(n.key));
function bulkStatusSheet(){
  const f = sheet("حالة " + sel.size + " رواية"); const sg = el("div", "status-grid");
  ORDER.forEach(k => sg.appendChild(btn("status-opt s-" + k, STATUS[k], async () => {
    const now = Date.now(); const list = picked(); list.forEach(n => { n.status = k; n.updatedAt = now; if (["done","dropped","ignored"].includes(k)) n.queue = null; });
    await putNovels(list); back(2); toast(list.length + " رواية صارت «" + STATUS[k] + "»");
  })));
  f.appendChild(sg);
}
function bulkListsSheet(){
  const f = sheet("قوائم " + sel.size + " رواية");
  f.appendChild(el("p", "small", "اضغط قائمة لإضافة كل المحدد إليها، واضغطها مرة أخرى لإخراجه منها."));
  const lg = el("div", "list-opt");
  const paint = () => { lg.innerHTML = ""; const list = picked();
    allShelves().forEach(s => { const c = list.filter(n => (n.shelves||[]).includes(s)).length; const all = c === list.length;
      const b = btn("opt", ""); b.append(el("span", "", s), el("span", "", all ? "كلها فيها ✓" : c ? c + " من " + list.length : "")); b.setAttribute("aria-pressed", all);
      b.onclick = async () => { const now = Date.now(); list.forEach(n => { n.shelves = all ? (n.shelves||[]).filter(x => x !== s) : [...new Set([...(n.shelves||[]), s])]; n.updatedAt = now; }); await putNovels(list); render(); paint(); };
      lg.appendChild(b); });
    lg.appendChild(btn("btn", "+ قائمة جديدة", () => newShelfSheet(null, paint))); };
  paint(); f.appendChild(lg);
  const acts = el("div", "acts"); acts.append(btn("btn primary", "تم", () => back(2))); f.appendChild(acts);
}
function bulkDelete(){
  const f = sheet("حذف " + sel.size + " رواية");
  f.appendChild(el("p", "sub", "ستُحذف من هذا الجهاز، وينتقل الحذف إلى جهازك الآخر عند المزامنة."));
  const acts = el("div", "acts"); acts.append(btn("btn danger", "احذفها", async () => {
    const now = Date.now(); const list = picked(); list.forEach(n => { n.deleted = true; n.updatedAt = now; }); await putNovels(list); back(2); toast("حُذفت " + list.length + " رواية");
  }), btn("btn", "إلغاء", () => back())); f.appendChild(acts);
}
function sheet(title){
  const wrapper = el("div"); const scrim = el("div", "scrim"); scrim.onclick = back;
  const sh = el("div", "sheet"); sh.setAttribute("role", "dialog"); sh.setAttribute("aria-modal", "true");
  const inner = el("div", "inner"); inner.appendChild(el("h2", "", title)); sh.appendChild(inner);
  wrapper.append(scrim, sh); pushLayer(wrapper); return inner;
}

/* ---------- progress ---------- */
// chapters read per day, kept on this device only, for the stats sheet
// returns what it really changed: a day never goes below zero, so undoing must not add more than was taken
async function logRead(d){
  if (!d) return 0; const day = new Date().toLocaleDateString("en-CA"), log = Object.assign({}, meta.readLog), was = log[day] || 0;
  log[day] = Math.max(0, was + d); await setMeta("readLog", log); return log[day] - was;
}
async function bump(n, d){
  const was = Number(n.chapter) || 0;
  const before = {chapter: n.chapter, status: n.status, queue: n.queue, lastReadAt: n.lastReadAt, seenLatest: n.seenLatest};
  n.chapter = Math.max(0, was + d); const counted = await logRead(n.chapter - was);
  if (n.status === "ignored"); // stays where you put it
  else if (d > 0 && isFinished(n, n.chapter)) n.status = "done";
  else if (d > 0 && n.status !== "reading" && n.status !== "done") n.status = "reading";
  n.lastReadAt = Date.now(); markSeen(n); if (d > 0) n.queue = null;
  await save(n, true, {delta: n.chapter - was});
  const read = n.chapter - was;
  if (read) toast("الفصل " + n.chapter, "تراجع", async () => { Object.assign(n, before); await logRead(-counted); await save(n); });
}

/* ---------- library list ---------- */
function filtered(skipStatus){
  const q = view.q.trim(), words = wordsOf(q);
  return visible().filter(n => {
    if (!skipStatus && !q && view.status !== "all" && n.status !== view.status) return false;
    if (view.shelves.length && !view.shelves.every(s => (n.shelves||[]).includes(s))) return false;
    if (view.cats.length && !view.cats.includes(classOfNovel(n).cat || "x")) return false;
    if (view.genres.length && !view.genres.some(g => (n.genres||[]).includes(g))) return false;
    if (q){ const hay = [n.title, n.altTitle, n.titleAr, n.desc, n.descAr, n.author, n.note, (n.genres||[]).join(" "), (n.shelves||[]).join(" "), (arFor(n) || [])[1], ...liveNotes(n).map(x => x.text)].join(" "); if (!hasWords(hay, words)) return false;
      // an ignored novel turns up only when you look for it by name
      if (n.status === "ignored" && !hasWords([n.title, n.altTitle, n.titleAr].join(" "), words)) return false; }
    return true;
  });
}
const SORTS = {
  recent: (a, b) => (b.updatedAt||0) - (a.updatedAt||0),
  name: (a, b) => (a.title||"").localeCompare(b.title||"", "ar"),
  rating: (a, b) => (b.rating||0) - (a.rating||0) || (b.updatedAt||0) - (a.updatedAt||0),
  progress: (a, b) => (totalOf(b) ? b.chapter / totalOf(b) : -1) - (totalOf(a) ? a.chapter / totalOf(a) : -1),
  left: (a, b) => (totalOf(a) ? totalOf(a) - a.chapter : 1e9) - (totalOf(b) ? totalOf(b) - b.chapter : 1e9),
  added: (a, b) => (b.createdAt||0) - (a.createdAt||0),
  piled: (a, b) => leftChapters(b) - leftChapters(a),
  fresh: (a, b) => newChapters(b) - newChapters(a) || (b.lastReadAt||0) - (a.lastReadAt||0),
};
function render(){
  if (tab === "cat"){ renderCatalog(); if (detailKey) drawDetail(); return; }
  const base = filtered(true);
  const chips = $("#statusChips"), chipsAt = chips.scrollLeft; chips.innerHTML = "";
  const searching = !!view.q.trim(), kept = searching ? base : base.filter(n => !["dropped","ignored"].includes(n.status));
  [...ORDER.slice(0, 1).map(k => [k, STATUS[k], base.filter(n => n.status === k).length]), ["all", "الكل", kept.length], ...ORDER.slice(1).map(k => [k, STATUS[k], base.filter(n => n.status === k).length])].forEach(([k, label, c]) => {
    if (k !== "all" && !c && view.status !== k) return;
    const b = btn("chip", label + " " + c, () => { view.status = k; if (searching && k !== "all"){ view.q = ""; $("#q").value = ""; } saveView(); render(); });
    b.setAttribute("aria-pressed", searching ? k === "all" : view.status === k); chips.appendChild(b);
  });
  const see = toSee().length; if (see) chips.children[0].after(btn("chip", "🔖 أرجع لها " + see, seeSheet));
  chips.scrollLeft = chipsAt;
  $("#count").textContent = visible().length ? visible().length + " رواية" : "";
  // lists bar: one tap shows a list, a second tap on it goes back to everything
  const lc = $("#listChips"); lc.innerHTML = ""; const lists = allShelves();
  lc.hidden = !view.shelves.length && !visible().some(n => (n.shelves||[]).length); // no row for lists nobody is in
  const allBtn = btn("chip list", "كل الروايات", () => { view.shelves = []; saveView(); render(); }); allBtn.setAttribute("aria-pressed", !view.shelves.length); lc.appendChild(allBtn);
  lists.forEach(s => { const on = view.shelves.includes(s);
    const b = btn("chip list", s + " " + visible().filter(n => (n.shelves||[]).includes(s)).length, () => { view.shelves = on && view.shelves.length === 1 ? [] : [s]; saveView(); render(); });
    b.setAttribute("aria-pressed", on); lc.appendChild(b); });
  const nf = view.genres.length + view.cats.length;
  $("#filterBtn").textContent = nf ? "التصنيف (" + nf + ")" : "التصنيف"; $("#filterBtn").classList.toggle("on", !!nf);
  $("#sort").value = view.sort;
  const af = $("#activeFilters"); af.innerHTML = ""; af.hidden = !nf;
  view.cats.forEach(c => af.appendChild(btn("af", SHELF[c] + " ✕", () => { view.cats = view.cats.filter(x => x !== c); saveView(); render(); })));
  view.genres.forEach(g => af.appendChild(btn("af", g + " ✕", () => { view.genres = view.genres.filter(x => x !== g); saveView(); render(); })));
  document.body.classList.toggle("selecting", !!sel);
  if (sel) updateSelBar();

  const list = $("#list"); list.innerHTML = "";
  if (!lib().length){
    const e = el("div", "empty"); e.append(el("b", "", "مكتبتك فارغة"),
      el("span", "", "استورد ملف البداية «مكتبتي_بداية.json» أو ملف مزامنة من جهازك الآخر، أو أضف أول رواية بيدك."),
      btn("btn primary", "استيراد ملف", () => $("#fileIn").click()), btn("btn", "استرجاع من GitHub", cloudSheet), btn("btn", "إضافة رواية", () => editSheet(null)));
    list.appendChild(e);
  } else {
    const shown = (searching || view.status === "all" ? kept.slice() : base.filter(n => n.status === view.status)).sort(SORTS[view.sort] || SORTS.recent);
    if (!shown.length){ const e = el("div", "empty"); e.append(el("b", "", "لا نتائج"), el("span", "", "غيّر البحث أو الحالة أو القائمة.")); list.appendChild(e); }
    const plain = !view.q && !view.shelves.length && !view.genres.length && !view.cats.length && !sel;
    // one tap back into the chapter comes before everything else, on the screen the app opens with
    if (plain && ["all", "reading"].includes(view.status)) list.append(recentStrip(), noticesStrip(), queueStrip());
    const frag = document.createDocumentFragment(); shown.forEach(n => frag.appendChild(card(n))); list.appendChild(frag);
    if (plain && !["dropped","ignored"].includes(view.status)) list.appendChild(btn("btn more", "ماذا أقرأ بعدها؟", nextPage));
  }
  if (detailKey) drawDetail();
}
/* ---------- notices at the top of the library; each stays until you act on it or close it ---------- */
const iso = t => "\u2068" + t + "\u2069"; // keeps an English name from flipping the Arabic sentence around it
function notice(text, actLabel, act, onClose){
  const b = el("div", "notice"); const t = el("span", "", text); t.dir = "auto"; b.appendChild(t);
  const acts = el("div", "acts"); if (actLabel) acts.appendChild(btn("btn primary", actLabel, act));
  acts.appendChild(btn("btn x", "✕", onClose, "إخفاء")); b.appendChild(acts);
  return b;
}
function noticesStrip(){
  const w = el("div", "notices"); siteNotice(w); cloudNotice(w);
  // new chapters: shown again only when the set of releases changes
  const fresh = visible().filter(n => newChapters(n) > 0);
  if (fresh.length){
    const sig = fresh.map(n => n.key + ":" + catFor(n).latest).sort().join("|");
    if (meta.freshSig !== sig) w.appendChild(notice(fresh.length === 1 ? "نزلت فصول جديدة في «" + iso(fresh[0].title) + "»" : "نزلت فصول جديدة في " + (fresh.length === 2 ? "روايتين تقرؤهما" : fresh.length + (fresh.length <= 10 ? " روايات" : " رواية") + " تقرؤها"), "اعرضها",
      async () => { await setMeta("freshSig", sig); view.status = "reading"; view.sort = "fresh"; saveView(); render(); window.scrollTo(0, 0); },
      async () => { await setMeta("freshSig", sig); render(); }));
  }
  // a novel you follow was finished on the site since the catalog first saw it
  const done = lib().filter(n => n.seenFull === false && ["reading", "planned", "paused"].includes(n.status) && (catFor(n) || {}).full);
  if (done.length){
    const seen = async () => { done.forEach(n => n.seenFull = true); await putNovels(done); render(); };
    w.appendChild(notice(done.length === 1 ? "اكتملت «" + iso(done[0].title) + "» في الموقع" : "اكتملت في الموقع " + (done.length === 2 ? "روايتان" : done.length + (done.length <= 10 ? " روايات" : " رواية")) + " من رواياتك: " + done.slice(0, 3).map(n => iso(n.title)).join("، ") + (done.length > 3 ? "…" : ""),
      "اعرضها", async () => { const k = done[0].key; await seen(); if (done.length === 1){ detail(k); return; }
        const f = sheet("روايات اكتملت في الموقع"); const box = el("div", "list-opt"); f.appendChild(box);
        done.forEach(n => { const o = btn("opt", ""); const t = el("span", "", n.title); t.dir = "auto"; o.append(t, el("span", "", (catFor(n).latest || "") + " فصل")); o.onclick = () => { back(); setTimeout(() => detail(n.key), 80); }; box.appendChild(o); }); }, seen));
  }
  alertNotices(w);
  // backup reminder: the library lives only on this device
  const since = meta.lastExport || meta.firstSeen, gap = since ? Math.floor((Date.now() - since) / 86400000) : 0;
  if (lib().length && gap >= 7 && !(meta.backupSnooze > Date.now()))
    w.appendChild(notice((meta.lastExport ? "مرّ " + gap + (gap <= 10 ? " أيام" : " يومًا") + " على آخر نسخة احتياطية." : "لم تحفظ نسخة احتياطية بعد.") + " مكتبتك محفوظة في هذا الجهاز فقط.", "صدّر الآن",
      async () => { await setMeta("backupSnooze", Date.now() + 86400000); exportSync(); render(); },
      async () => { await setMeta("backupSnooze", Date.now() + 3 * 86400000); render(); }));
  return w;
}
function card(n){
  const c = el("article", "card"); c.dataset.key = n.key;
  if (sel && sel.has(n.key)) c.classList.add("selected");
  const openOrPick = () => sel ? toggleSel(n.key) : detail(n.key);
  const cv = btn("cover", "", openOrPick, "تفاصيل " + n.title); cv.appendChild(coverNode(n).firstChild || document.createTextNode((n.title||"؟").charAt(0)));
  const body = el("div", "body");
  const open = btn("open", "", openOrPick); const h = el("h3", "title", n.title || "بدون اسم"); h.dir = "auto"; open.appendChild(h);
  if (n.titleAr) open.appendChild(el("p", "sub", n.titleAr));
  const badge = btn("badge s-" + n.status, (STATUS[n.status] || "") + " ▾", () => sel ? toggleSel(n.key) : quickSheet(n), "تغيير الحالة والقوائم");
  const r1 = el("div", "row1"); r1.append(open, badge); body.appendChild(r1);
  longPress(c, () => { if (!sel) startSelect(n.key); });
  body.appendChild(progress(n));
  const a = el("div", "acts");
  const go = readLink(n); if (go){ const l = el("a", "btn primary plus", !n.chapter ? "ابدأ القراءة" : "أكمل القراءة"); l.href = go; l.target = "_blank"; l.rel = "noopener"; a.appendChild(readingLink(l, n)); }
  a.append(Object.assign(btn("btn minus", "+1", () => bump(n, 1), "قرأت فصلا"), {dir: "ltr"}), Object.assign(btn("btn minus", "−1", () => bump(n, -1), "تراجع فصل"), {dir: "ltr"}));
  if (books.has(n.key)) a.appendChild(btn("btn", "📖 اقرأ", () => openReader(n.key)));
  body.appendChild(a);
  const m = el("div", "meta");
  const fresh = newChapters(n); if (fresh) m.appendChild(el("span", "new-ch", "+" + fresh + " جديد"));
  const left = n.status === "reading" || n.status === "paused" ? leftChapters(n) : 0; if (left) m.appendChild(n.status === "paused" ? el("span", "piled", "تراكم " + chaptersText(left)) : el("span", "", "متبقٍ " + left + " فصل"));
  if (["reading", "paused", "planned"].includes(n.status) && stalled(catFor(n))) m.appendChild(el("span", "stalled", paceText(catFor(n))));
  const arabic = sitesOf(n).find(s => s.site === "kol"); if (arabic){ const l = el("a", "ar-link", "عربي حتى " + arFor(n)[5]); l.href = arabic.url; l.target = "_blank"; l.rel = "noopener"; m.appendChild(readingLink(l, n)); }
  if (hasRecall(n)) m.appendChild(btn("recall-mark", "📝 ملاحظاتي " + liveNotes(n).length, () => detail(n.key)));
  if (n.rating > 0) m.appendChild(el("span", "stars", "★".repeat(n.rating) + "☆".repeat(5 - n.rating)));
  (n.shelves||[]).slice(0, 3).forEach(s => m.appendChild(el("span", "tag shelf", s)));
  if (n.lastReadAt || n.updatedAt) m.appendChild(el("span", "", "آخر تحديث " + ago(n.lastReadAt || n.updatedAt)));
  const cn = cardNote(n); if (cn){ const p = el("p", "recall-text short card-note", "📝 " + (cn.ch ? "ف" + cn.ch + ": " : "") + cn.text); p.dir = "auto"; body.appendChild(p); }
  if (m.childNodes.length) body.appendChild(m);
  c.append(cv, body); return c;
}
function progress(n){
  const p = el("div", "prog"); const num = btn("num", "", () => sel ? toggleSel(n.key) : returnSheet(n, true), "الفصل " + (n.chapter || 0) + "، اضغط لتغييره"); num.appendChild(el("b", "", String(n.chapter || 0)));
  const total = totalOf(n);
  num.appendChild(el("small", "", (total ? "من " + total : "فصل") + " ▾")); p.appendChild(num);
  if (total > 0){ const b = el("div", "bar"); const i = document.createElement("i"); i.style.width = Math.min(100, Math.round((n.chapter||0) / total * 100)) + "%"; b.appendChild(i); p.appendChild(b); }
  return p;
}

/* ---------- chapter links: share from the browser, paste a link, continue reading ---------- */
// a novel's id on a reading site, from any of its links: novelbin:<slug>, novelping:<slug>, webnovel:<number>
function linkId(u){
  try {
    const x = new URL(u); const site = x.hostname.replace(/^(www|m)\./, "").split(".")[0];
    const m = x.pathname.match(/^\/(?:b|book|novel|series|n)\/([^\/?#]+)/i); if (!m) return null;
    let id = decodeURIComponent(m[1]).toLowerCase(); const num = id.match(/(\d{8,})$/); if (num) id = num[1];
    return site + ":" + id;
  } catch(e){ return null; }
}
function isChapterLink(u){
  try { return /^\/(?:b|book|novel|series|n)\/[^\/]+\/[^\/]+/i.test(new URL(u).pathname); } catch(e){ return false; }
}
function chapterNum(...parts){
  for (const raw of parts){
    if (!raw) continue; let s = String(raw); try { s = decodeURIComponent(s); } catch(e) {}
    s = s.replace(/[٠-٩]/g, d => d.charCodeAt(0) - 0x660);
    const tail = /^https?:/i.test(s) && s.split(/[?#]/)[0].replace(/\/+$/, "").split("/").pop().match(/chapter[\s\-_:]*(\d{1,5})(?!\d)/i); if (tail) return +tail[1];
    const m = s.match(/chapter[\s\-_:]*(\d{1,5})(?!\d)/i) || s.match(/(?:الفصل|فصل)\s*(\d{1,5})/) || s.match(/\bch(?:ap)?[.\-_ ]?(\d{1,5})\b/i);
    if (m) return +m[1];
  }
  return 0;
}
const passed = n => { const c = n.lastChapterUrl ? chapterNum(n.lastChapterUrl) : 0; return c && c < n.chapter; };
const readLink = n => n.lastChapterUrl && !(passed(n) && mainUrl(n)) ? chapterLink(n) : mainUrl(n);
// reading happens on another site the app cannot see, so remember what was opened and ask on return
function readingLink(a, n){
  a.addEventListener("click", () => { try { localStorage.setItem("away", JSON.stringify({key: n.key, ch: Number(n.chapter) || 0, at: Date.now()})); } catch(e) {} });
  return a;
}
// off unless asked for: sharing the chapter's link records it without a question
function checkReturn(){
  if (!meta.askReturn){ try { localStorage.removeItem("away"); } catch(e) {} return; }
  let p = null; try { p = JSON.parse(localStorage.getItem("away") || "null"); } catch(e) {}
  if (!p) return;
  const gone = Date.now() - p.at; if (gone < 15000) return; // back too soon to have read anything
  try { localStorage.removeItem("away"); } catch(e) {}
  const n = find(p.key);
  // a shared chapter link already moved it, or the trip is too old to remember
  if (!n || n.deleted || gone > 86400000 || (Number(n.chapter) || 0) !== p.ch) return;
  returnSheet(n);
}
// asked on coming back from the reading site; byHand: opened by tapping the chapter number
function returnSheet(n, byHand){
  const c = Number(n.chapter) || 0;
  const f = sheet("إلى أي فصل وصلت؟");
  const t = el("p", "sub", n.title); t.dir = "auto"; f.append(t, el("p", "small", "كنت على الفصل " + c));
  const go = async ch => { back(); await applyChapter(n, ch); };
  const quick = el("div", "acts quick-ch");
  [1, 2, 3, 4, 5, 10, 15, 20, 30, 40].forEach(d => { const b = btn("btn", "", () => go(c + d), "الفصل " + (c + d)); b.append(Object.assign(el("b", "", "+" + d), {dir: "ltr"}),el("span", "small", String(c + d))); quick.appendChild(b); });
  f.appendChild(quick);
  const chIn = document.createElement("input"); chIn.type = "number"; chIn.min = 0; chIn.inputMode = "numeric"; chIn.value = byHand ? c : c + 6; chIn.onfocus = () => chIn.select();
  const l1 = el("label", "f", "أو اكتب رقم آخر فصل قرأته"); l1.appendChild(chIn); f.appendChild(l1);
  const acts = el("div", "acts");
  acts.append(btn("btn primary", "حفظ", () => { const v = parseInt(chIn.value); if (!(v >= 0)){ chIn.focus(); return; } go(v); }), btn("btn", byHand ? "إلغاء" : "لم أقرأ", () => back()));
  f.appendChild(acts);
}
function idsOf(n){ return new Set([...(n.links||[]), linkId(n.url), linkId(n.lastChapterUrl), n.catSlug && n.catSlug !== "-" && "novelping:" + n.catSlug].filter(Boolean)); }
function matchNovel(url, words){
  const id = linkId(url);
  if (id){
    const hit = lib().find(n => idsOf(n).has(id)); if (hit) return hit;
    // novelbin and novelping share title-based slugs, so a slug can name the novel on any site
    const slug = id.split(":")[1];
    if (!/^\d+$/.test(slug)){
      const byKey = find(KEY(slug)); if (byKey && !byKey.deleted) return byKey;
      const bySlug = lib().find(n => [...idsOf(n)].some(x => x.split(":")[1] === slug)); if (bySlug) return bySlug;
    }
  }
  // fall back to the novel's name inside the shared page title
  const k = KEY(words); if (k.length < 6) return null;
  let best = null;
  lib().forEach(n => [n.title, n.altTitle].filter(Boolean).forEach(t => { const tk = KEY(t); if (tk.length >= 6 && k.includes(tk) && (!best || tk.length > best[1])) best = [n, tk.length]; }));
  return best ? best[0] : null;
}
async function applyChapter(n, ch, url){
  const before = {chapter: n.chapter, status: n.status, lastChapterUrl: n.lastChapterUrl, lastReadAt: n.lastReadAt, queue: n.queue, seenLatest: n.seenLatest};
  n.chapter = ch;
  if (n.status === "ignored"); else if (isFinished(n, ch)) n.status = "done"; else if (n.status !== "reading") n.status = "reading";
  if (url){ n.lastChapterUrl = url; const id = linkId(url); if (id && !(n.links||[]).includes(id)) n.links = [...(n.links||[]), id]; }
  n.lastReadAt = Date.now(); markSeen(n); n.queue = null; await save(n);
  const read = !Number(before.chapter) && ch > 20 ? 0 : ch - (Number(before.chapter) || 0), counted = await logRead(read);
  toast("«" + n.title + "» على الفصل " + ch, "تراجع", async () => { Object.assign(n, before); await logRead(-counted); await save(n); toast("أُعيد كما كان"); });
}
// forward is saved at once; the same chapter changes nothing; an older one is a question, never a silent step back
async function shareChapter(n, ch, url){
  const was = Number(n.chapter) || 0;
  if (ch > was){ await applyChapter(n, ch, url); detail(n.key); return; }
  if (ch === was){ if (url && n.lastChapterUrl !== url){ n.lastChapterUrl = url; await save(n); } detail(n.key); toast("أنت على الفصل " + ch + " من قبل"); return; }
  const f = sheet("هذا الفصل أقدم من تقدّمك"), t = el("p", "sub", n.title); t.dir = "auto"; f.append(t, el("p", "small", "الرابط للفصل " + ch + "، وأنت على الفصل " + was + "."));
  const a = el("div", "acts"), then = fn => async () => { back(); await new Promise(r => setTimeout(r, 80)); if (fn) await fn(); detail(n.key); };
  a.append(btn("btn primary", "ابقَ على " + was, then()), btn("btn", "ارجع إلى " + ch, then(() => applyChapter(n, ch, url)))); f.appendChild(a);
}
async function handleLink({url = "", title = "", text = ""}){
  if (!url){ const m = (text + " " + title).match(/https?:\/\/[^\s]+/); url = m ? m[0] : ""; }
  const ch = chapterNum(url, title, text); const n = matchNovel(url, title + " " + text);
  if (n && n.blocked){ toast("«" + n.title + "» محجوبة لأنها لم تعجبك", "أرجعها", async () => { await unblock(n); handleLink({url, title, text}); }); return; }
  if (n && ch){ await shareChapter(n, ch, url); return; }
  // a novel's own page: just open it here. A deeper link is a chapter whose number we could not read, so ask
  if (n && !isChapterLink(url)){ detail(n.key); return; }
  const it = !n && catByLink(url);
  if (it){ const mine = inLibrary(it); if (mine && mine.blocked){ toast("«" + mine.title + "» محجوبة لأنها لم تعجبك", "أرجعها", async () => { await unblock(mine); handleLink({url, title, text}); }); return; } if (mine && ch){ await shareChapter(mine, ch, url); return; } if (mine && !ch){ detail(mine.key); return; } if (!mine){ catDetail(it, {shared: {url, ch}}); return; } }
  linkSheet(url, ch, title || text, n || (it && inLibrary(it)));
}
// when the link did not identify the novel or the chapter, ask once and remember the link for next time
function linkSheet(url, ch, title, guess){
  const f = sheet("تحديث من رابط");
  if (url){ const u = el("p", "small", url); u.dir = "ltr"; u.style.overflowWrap = "anywhere"; f.appendChild(u); }
  const chIn = document.createElement("input"); chIn.type = "number"; chIn.min = 0; chIn.inputMode = "numeric"; chIn.value = ch || "";
  const l1 = el("label", "f", ch ? "رقم الفصل" : "رقم الفصل (لم أجده في الرابط، اكتبه)"); l1.appendChild(chIn); f.appendChild(l1);
  const q = document.createElement("input"); q.type = "search"; q.placeholder = "ابحث عن الرواية في مكتبتك";
  q.value = guess ? guess.title : (title || "").replace(/(chapter|ch\.?|الفصل)[\s\S]*$/i, "").replace(/[|\-–—:]+\s*$/, "").trim().slice(0, 60);
  const l2 = el("label", "f", "أي رواية؟"); l2.appendChild(q); f.appendChild(l2);
  const box = el("div", "list-opt"); f.appendChild(box);
  const pick = async n => { const c = parseInt(chIn.value) || 0; if (!c){ chIn.focus(); return; } back(); await applyChapter(n, c, url); setTimeout(() => { if (detailKey !== n.key) detail(n.key); }, 80); };
  const paint = () => {
    box.innerHTML = ""; const k = KEY(q.value);
    const score = n => { if (!k) return 0; const t = KEY(n.title); return Math.max(similar(t, k), t.includes(k) ? 0.95 : 0, k.includes(t) && t.length > 5 ? 0.9 : 0); };
    visible().map(n => [n, score(n)]).sort((a, b) => b[1] - a[1] || (b[0].lastReadAt||0) - (a[0].lastReadAt||0)).slice(0, 6)
      .forEach(([n]) => { const b = btn("opt", ""); const t = el("span", "", n.title); t.dir = "auto"; b.append(t, el("span", "", "فصل " + (n.chapter||0))); b.onclick = () => pick(n); box.appendChild(b); });
    if (q.value.trim()) box.appendChild(btn("btn", "أضفها كرواية جديدة: " + q.value.trim().slice(0, 40), async () => {
      const c = parseInt(chIn.value) || 0; const t = q.value.trim(); const k2 = KEY(t); if (!k2) return;
      if (find(k2) && !find(k2).deleted){ pick(find(k2)); return; }
      const now = Date.now();
      const n = {key: k2, aliases: [], title: t, altTitle: "", url: "", chapter: 0, total: 0, status: "reading", rating: 0, note: "", shelves: [], genres: [], author: "", desc: "", source: "", createdAt: now, updatedAt: now};
      back(); await save(n); await applyChapter(n, c, url);
    }));
  };
  q.addEventListener("input", paint); paint();
}
function pasteSheet(n){
  const f = sheet(n ? "تحديث «" + n.title + "» من رابط" : "لصق رابط فصل");
  f.appendChild(el("p", "small", "الصق رابط الفصل الذي وصلت إليه، وسأقرأ رقم الفصل والرواية منه."));
  const i = document.createElement("input"); i.type = "url"; i.dir = "ltr"; i.placeholder = "https://…";
  const l = el("label", "f", "الرابط"); l.appendChild(i); f.appendChild(l);
  const go = async () => {
    const u = i.value.trim(); if (!u) return; back();
    if (n){ const c = chapterNum(u); if (c) await applyChapter(n, c, u); else setTimeout(() => linkSheet(u, 0, "", n), 60); }
    else setTimeout(() => handleLink({url: u}), 60);
  };
  const acts = el("div", "acts");
  const paste = btn("btn", "لصق", async () => { try { i.value = (await navigator.clipboard.readText()).trim(); if (i.value) go(); } catch(e){ i.focus(); toast("الصق الرابط بنفسك في الخانة"); } });
  acts.append(paste, btn("btn primary", "تحديث", go)); f.appendChild(acts);
  i.addEventListener("keydown", e => { if (e.key === "Enter") go(); });
}
function recentStrip(){
  const wrap = el("section", "recent");
  const items = lib().filter(n => n.lastReadAt > (n.hideRecent || 0) && n.status === "reading").sort((a, b) => b.lastReadAt - a.lastReadAt).slice(0, 8);
  if (!items.length){ wrap.hidden = true; return wrap; }
  wrap.appendChild(el("p", "section-title", "أكمل من حيث توقفت"));
  const row = el("div", "recent-row");
  items.forEach(n => {
    const go = readLink(n); const a = el(go ? "a" : "button", "recent-item");
    if (go){ a.href = go; a.target = "_blank"; a.rel = "noopener"; readingLink(a, n); } else { a.type = "button"; a.onclick = () => detail(n.key); }
    a.appendChild(coverNode(n)); const t = el("span", "recent-title", n.title); t.dir = "auto"; a.appendChild(t);
    a.appendChild(el("span", "recent-ch", "الفصل " + (n.chapter || 0)));
    swipeAway(a, "down", () => hideFromRecent(n));
    row.appendChild(a);
  });
  wrap.appendChild(row); return wrap;
}

/* ---------- «التالي»: the novels you mean to read next, in order ---------- */
const queued = () => lib().filter(n => n.queue).sort((a, b) => a.queue - b.queue);
async function setQueue(n, mode){
  const q = queued().filter(x => x !== n);
  n.queue = mode === "off" ? null : mode === "first" ? (q.length ? q[0].queue - 1 : Date.now()) : Date.now();
  await save(n);
  toast(mode === "off" ? "أُزيلت من «التالي»" : mode === "first" ? "صارت الأولى في «التالي»" : "أُضيفت إلى «التالي»");
}
function queueStrip(){
  const wrap = el("section", "recent queue"); const items = queued();
  if (!items.length){ wrap.hidden = true; return wrap; }
  wrap.appendChild(el("p", "section-title", "التالي في القراءة (" + items.length + ")"));
  const row = el("div", "recent-row");
  items.forEach((n, i) => {
    const a = btn("recent-item", "", () => detail(n.key)); a.appendChild(coverNode(n));
    const t = el("span", "recent-title", n.title); t.dir = "auto"; a.appendChild(t);
    a.appendChild(el("span", "recent-ch", (i + 1) + " · " + (STATUS[n.status] || "")));
    swipeAway(a, "down", () => dropFromQueue(n)); row.appendChild(a);
  });
  wrap.appendChild(row); return wrap;
}
// the buttons that add, move or remove a novel, for its page and the quick sheet
function queueButtons(n, after){
  const done = fn => async () => { await fn(); if (after) after(); };
  if (!n.queue) return [btn("btn", "+ أضف إلى «التالي»", done(() => setQueue(n, "add")))];
  const pos = queued().indexOf(n) + 1; const out = [];
  if (pos > 1) out.push(btn("btn", "اجعلها الأولى", done(() => setQueue(n, "first"))));
  out.push(btn("btn", "أزلها من «التالي» (رقم " + pos + ")", done(() => setQueue(n, "off"))));
  return out;
}

/* ---------- novel page ---------- */
let showAr = {}, trBusy = {}, moreOpen = null; const openDesc = new Set();
function detail(k){
  const before = detailKey, under = document.getElementById("page"); if (under) under.id = "";
  detailKey = k; const page = el("div", "page"); page.id = "page"; page.setAttribute("role", "dialog"); page.setAttribute("aria-modal", "true");
  pushLayer(page, () => { detailKey = under ? before : null; if (under && under.isConnected){ under.id = "page"; drawDetail(); } }); drawDetail();
}
function drawDetail(){
  const page = document.getElementById("page"); const n = find(detailKey);
  if (!page) return; if (!n || n.deleted){ back(); return; }
  const keep = page.scrollTop; page.innerHTML = ""; const w = el("div", "inner"); page.appendChild(w);
  const top = el("div", "p-top"); top.append(btn("btn", "رجوع", back), btn("btn", "تعديل", () => editSheet(n))); w.appendChild(top);
  const head = el("div", "p-head"); const pc = coverNode(n, true); head.appendChild(pc);
  // the catalog's large cover when the novel is linked, else the one we have
  const big = catFor(n) ? npCoverBig(catFor(n).slug) : (coverUrls.get(n.key) || n.coverUrl);
  if (big || pc.querySelector("img")){ pc.style.cursor = "zoom-in"; pc.onclick = () => zoomCover(big || pc.querySelector("img").src); }
  const ht = el("div", "body");
  const t = el("h2", "p-title", n.title); t.dir = "auto"; ht.appendChild(t);
  if (n.altTitle){ const s = el("p", "sub", n.altTitle); s.dir = "auto"; ht.appendChild(s); }
  const kol = arFor(n); // its Arabic translation on ملوك الروايات, if any: name and description stand in for missing ones
  const titleAr = n.titleAr || (kol ? kol[1] : ""), descAr = n.descAr || (kol ? kol[4] : "");
  if (titleAr) ht.appendChild(el("p", "p-title-ar", titleAr));
  if (n.author) ht.appendChild(el("p", "sub", "المؤلف: " + n.author));
  if ((n.genres||[]).length){ const tg = el("div", "tags"); n.genres.forEach(g => tg.appendChild(el("span", "tag", genreLabel(g)))); ht.appendChild(tg); }
  const st = btn("badge s-" + n.status, STATUS[n.status] + " ▾", () => quickSheet(n), "تغيير الحالة والقوائم"); st.style.alignSelf = "flex-start"; ht.appendChild(st);
  if (n.rating > 0) ht.appendChild(el("span", "stars", "★".repeat(n.rating) + "☆".repeat(5 - n.rating)));
  head.appendChild(ht); w.appendChild(head);
  w.appendChild(progress(n));
  const pace = paceLine(n); if (pace) w.appendChild(pace);
  const still = n.status !== "done" && paceText(catFor(n)); if (still) w.appendChild(el("p", "small" + (stalled(catFor(n)) ? " why-not" : ""), still));
  // one big way back into the novel, then what you do after reading; everything rare waits under «المزيد»
  const cont = chapterLink(n), main = cont && !passed(n) ? cont : mainUrl(n), sites = sitesOf(n).filter(s => s.url !== main);
  const link = (text, url, cls = "btn") => { const l = el("a", cls, text); l.href = url; l.target = "_blank"; l.rel = "noopener"; return readingLink(l, n); };
  if (books.has(n.key)) w.appendChild(offlineSection(n));
  w.appendChild(link(!sitesOf(n).length && !cont ? "ابحث عنها" : n.chapter ? "أكمل القراءة" : "ابدأ القراءة", main, "btn primary wide"));
  const a = el("div", "acts row-3");
  a.append(btn("btn", "+1 فصل", () => bump(n, 1)), Object.assign(btn("btn minus", "−1", () => bump(n, -1), "تراجع فصل"), {dir: "ltr"}), btn("btn", "🎤 ملاحظة", () => noteSheet(n)));
  w.appendChild(a);
  sites.filter(s => s.site === "kol").forEach(s => w.appendChild(link(s.label, s.url)));
  if (n.blocked) w.appendChild(btn("btn", "محجوبة، أرجعها", async () => { await unblock(n); toast("رجعت إلى مكانها"); }));
  if (n.status === "dropped") w.appendChild(btn("btn", n.why ? "السبب ✓" : n.blocked ? "لماذا لم تعجبك؟" : "لماذا تركتها؟", () => whySheet(n)));
  w.appendChild(notesPanel(n));
  // description + translation
  const dp = el("section", "panel"), dr = el("div", "panel-head"); dr.appendChild(el("h2", "", "الوصف")); dp.appendChild(dr);
  const ar = (showAr[n.key] !== false || !n.desc) && !!descAr; // Arabic first when there is one
  if (descAr && n.desc){ const seg = el("div", "seg"); [["الأصل", false], ["العربية", true]].forEach(([lb, v]) => { const b = btn("", lb, () => { showAr[n.key] = v; drawDetail(); }); b.setAttribute("aria-pressed", ar === v); seg.appendChild(b); }); dr.appendChild(seg); }
  const body = el("p", "p-desc", ar ? descAr : (n.desc || "لا يوجد وصف لهذه الرواية.")); body.dir = ar || !n.desc ? "rtl" : "ltr";
  // no description of its own: the catalog's (freewebnovel) one, when the novel is linked
  if (!n.desc && !descAr && catFor(n)){ dr.remove(); dp.appendChild(descBlock(catFor(n).slug)); }
  else {
    dp.appendChild(body);
    if (body.textContent.length > 260 && !openDesc.has(n.key)){ body.classList.add("clamp"); const more = btn("link", "اقرأ الوصف كاملا", () => { openDesc.add(n.key); body.classList.remove("clamp"); more.remove(); }); dp.appendChild(more); }
  }
  if (!descAr || !titleAr){
    const tr = el("div", "acts");
    const b = btn("btn", trBusy[n.key] ? "جارٍ الترجمة…" : "ترجمة الاسم والوصف", () => translate(n)); b.disabled = !!trBusy[n.key];
    const g = el("a", "btn", "ترجمة Google"); g.target = "_blank"; g.rel = "noopener";
    g.href = "https://translate.google.com/?sl=auto&tl=ar&op=translate&text=" + encodeURIComponent((n.title + "\n\n" + (n.desc||"")).slice(0, 4500));
    tr.append(b, g); dp.appendChild(tr);
  }
  w.appendChild(dp);
  if (n.note){ const p = el("section", "panel"), h = el("div", "panel-head"); h.appendChild(el("h2", "", "ملاحظتي")); const t = el("p", "recall-text", n.note); t.dir = "auto"; p.append(h, t); w.appendChild(p); }
  w.appendChild(similarSection(catFor(n) || {genres: n.genres, author: n.author, key: n.key}));
  // the rest, one tap away; it stays open while you work in it
  const more = el("details", "panel more-box"); more.open = moreOpen === n.key; more.addEventListener("toggle", () => { if (more.isConnected) moreOpen = more.open ? n.key : null; });
  more.appendChild(el("summary", "", "المزيد"));
  const ma = el("div", "acts"); ma.appendChild(btn("btn", "تحديث من رابط", () => pasteSheet(n)));
  sites.filter(s => s.site !== "kol").forEach(s => ma.appendChild(link("صفحتها في " + s.label, s.url)));
  if (!["done","dropped","ignored"].includes(n.status)) ma.append(...queueButtons(n));
  if (!n.blocked) ma.appendChild(dislikeBtn(n, true));
  more.appendChild(ma);
  if (!books.has(n.key)) more.appendChild(offlineSection(n));
  more.append(catSection(n), brokenLink(n));
  const info = [];
  if (n.source) info.push("مصدر الوصف والغلاف: " + n.source);
  if (n.createdAt) info.push("أضيفت " + ago(n.createdAt));
  if (info.length) more.appendChild(el("p", "small", info.join(" · ")));
  w.appendChild(more);
  page.scrollTop = keep;
}

/* ---------- free translation (MyMemory, no key; result is saved so each novel is translated once) ---------- */
async function mt(text){
  const parts = []; let cur = "";
  for (const s of text.split(/(?<=[.!?…])\s+|\n+/)){ if ((cur + " " + s).length > 450 && cur){ parts.push(cur); cur = s; } else cur = cur ? cur + " " + s : s; }
  if (cur) parts.push(cur);
  const out = [];
  for (const p of parts){
    const r = await fetch("https://api.mymemory.translated.net/get?langpair=en|ar&q=" + encodeURIComponent(p));
    const j = await r.json();
    if (j.responseStatus != 200 || /MYMEMORY WARNING/i.test(j.responseData?.translatedText || "")) throw new Error("quota");
    out.push(j.responseData.translatedText);
  }
  return out.join(" ");
}
async function translate(n){
  if (!navigator.onLine){ toast("الترجمة تحتاج إنترنت"); return; }
  trBusy[n.key] = true; drawDetail();
  try {
    if (!n.titleAr) n.titleAr = await mt(n.title);
    if (!n.descAr && n.desc) n.descAr = await mt(n.desc);
    showAr[n.key] = true; await save(n, false);
  } catch(e){ toast(e.message === "quota" ? "انتهت الترجمات المجانية لليوم، استخدم ترجمة Google" : "تعذّرت الترجمة، حاول لاحقًا"); }
  trBusy[n.key] = false; drawDetail();
}

/* ---------- add / edit ---------- */
function editSheet(n){
  const isNew = !n; const d = n ? {...n} : {title:"", url:"", chapter:0, total:0, status:"planned", rating:0, note:"", shelves:[]};
  const f = sheet(isNew ? "رواية جديدة" : "تعديل الرواية");
  const field = (label, input) => { const l = el("label", "f", label); l.appendChild(input); return l; };
  const inp = (type, val, extra = {}) => { const i = document.createElement("input"); i.type = type; i.value = val ?? ""; Object.assign(i, extra); return i; };
  const title = inp("text", d.title, {required: true, autocomplete: "off"}), alt = inp("text", d.altTitle || "");
  const url = inp("url", d.url, {placeholder: "https://", inputMode: "url"}); url.dir = "ltr";
  const ch = inp("number", d.chapter || 0, {min: 0, inputMode: "numeric"}), tot = inp("number", d.total || "", {min: 0, inputMode: "numeric", placeholder: "إن عرفته"});
  const st = document.createElement("select"); ORDER.forEach(k => { const o = el("option", "", STATUS[k]); o.value = k; st.appendChild(o); }); st.value = d.status;
  const note = document.createElement("textarea"); note.rows = 2; note.value = d.note || "";
  const desc = document.createElement("textarea"); desc.rows = 3; desc.value = d.desc || ""; desc.dir = "auto";
  let rating = d.rating || 0; const stars = el("div", "stars-in");
  const paint = () => { stars.innerHTML = ""; for (let i = 1; i <= 5; i++){ const b = btn(i <= rating ? "on" : "", "★", () => { rating = rating === i ? 0 : i; paint(); }, i + " من 5"); stars.appendChild(b); } }; paint();
  let shelves = [...(d.shelves||[])]; const shBox = el("div", "grid-opts");
  const paintSh = () => { shBox.innerHTML = ""; allShelves().concat(shelves.filter(s => !allShelves().includes(s))).forEach(s => { const on = shelves.includes(s); const b = btn("shelf-toggle", s, () => { shelves = on ? shelves.filter(x => x !== s) : [...shelves, s]; paintSh(); }); b.setAttribute("aria-pressed", on); shBox.appendChild(b); }); }; paintSh();
  let newCover = null; const coverBtn = btn("btn", "اختيار غلاف من الجهاز", () => { $("#coverIn").onchange = async e => { const file = e.target.files[0]; e.target.value = ""; if (file){ newCover = await shrink(file); coverBtn.textContent = "تم اختيار الغلاف ✓"; } }; $("#coverIn").click(); });
  const two1 = el("div", "two"); two1.append(field("آخر فصل قرأته", ch), field("عدد الفصول الكلي", tot));
  f.append(field("اسم الرواية", title), field("اسم آخر (اختياري)", alt), field("الرابط (اختياري)", url), two1, field("الحالة", st));
  const rl = el("div", "f", "تقييمك"); rl.appendChild(stars); f.appendChild(rl);
  const sl = el("div", "f", "القوائم"); sl.appendChild(shBox); f.appendChild(sl);
  f.append(field("الوصف", desc), field("ملاحظة", note), coverBtn);
  const warn = el("p", "small"); warn.hidden = true; f.appendChild(warn);
  let forceAdd = false;
  const saveBtn = btn("btn primary", "حفظ", async () => {
    const t = title.value.trim(); if (!t){ title.focus(); return; }
    if (isNew){
      const k = KEY(t), ex = find(k);
      if (ex && !ex.deleted){ warn.hidden = false; warn.textContent = "هذه الرواية موجودة في مكتبتك."; return; }
      const near = !forceAdd && lib().map(x => [x, similar(KEY(x.title), k)]).sort((a, b) => b[1] - a[1])[0];
      if (near && near[1] >= 0.85){ warn.hidden = false; warn.textContent = "تشبه رواية موجودة: «" + near[0].title + "». اضغط حفظ مرة أخرى لإضافتها على أي حال."; forceAdd = true; return; }
    }
    const rec = isNew ? {key: KEY(t), aliases: [], createdAt: Date.now(), genres: [], author: "", source: ""} : n;
    Object.assign(rec, {title: t, altTitle: alt.value.trim(), url: url.value.trim(), chapter: Math.max(0, parseInt(ch.value) || 0),
      total: Math.max(0, parseInt(tot.value) || 0), status: st.value, rating, note: note.value.trim(), shelves, desc: desc.value.trim(), deleted: false});
    if (rec.status === "reading" && isFinished(rec, rec.chapter)) rec.status = "done";
    if (newCover){ await putCover(rec.key, newCover); coverUrls.set(rec.key, URL.createObjectURL(newCover)); rec.customCover = true; }
    back(); await save(rec); toast("تم الحفظ");
  });
  const acts = el("div", "acts"); acts.append(saveBtn, btn("btn", "إلغاء", back)); f.appendChild(acts);
  if (!isNew){
    const del = btn("btn danger", "حذف الرواية", async () => {
      if (!del.dataset.sure){ del.dataset.sure = 1; del.textContent = "اضغط مرة أخرى للتأكيد"; return; }
      back(); n.deleted = true; await save(n); toast("تم الحذف");
    });
    f.appendChild(del);
  }
  if (isNew) setTimeout(() => title.focus(), 60);
}
async function shrink(file){
  const img = await createImageBitmap(file); const s = Math.min(1, 320 / img.height, 240 / img.width);
  const c = document.createElement("canvas"); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  return await new Promise(r => c.toBlob(r, "image/webp", 0.75));
}
function newShelfSheet(n, after){
  const f = sheet("قائمة جديدة"); const i = document.createElement("input"); i.placeholder = "مثل: المفضلة، أعيد قراءتها، نظام، زراعة، للعطلة";
  const l = el("label", "f", "اسم القائمة"); l.appendChild(i); f.appendChild(l);
  const add = async () => {
    const s = i.value.trim(); if (!s) return;
    await setMeta("shelves", [...new Set([...(meta.shelves||[]), s])]);
    if (n && !(n.shelves||[]).includes(s)){ n.shelves = [...(n.shelves||[]), s]; back(); await save(n); } else { back(); render(); }
    if (after) after();
  };
  i.addEventListener("keydown", e => { if (e.key === "Enter") add(); });
  const acts = el("div", "acts"); acts.append(btn("btn primary", "إضافة", add), btn("btn", "إلغاء", back)); f.appendChild(acts);
  setTimeout(() => i.focus(), 60);
}

/* ---------- categories filter ---------- */
function filterSheet(){
  const f = sheet("الأنواع والقوائم");
  const paint = () => {
    f.querySelectorAll(".dyn").forEach(x => x.remove());
    const add = node => { node.classList.add("dyn"); f.appendChild(node); };
    add(el("p", "section-title", "قوائمي"));
    const sh = el("div", "list-opt");
    const shelves = allShelves();
    if (!shelves.length) sh.appendChild(el("p", "small", "لا قوائم بعد. أنشئ قائمة من شريط القوائم أو من أي رواية."));
    shelves.forEach(s => { const c = visible().filter(n => (n.shelves||[]).includes(s)).length; const on = view.shelves.includes(s);
      const b = btn("opt", ""); b.append(el("span", "", s), el("span", "", c)); b.setAttribute("aria-pressed", on);
      b.onclick = () => { view.shelves = on ? view.shelves.filter(x => x !== s) : [...view.shelves, s]; saveView(); render(); paint(); }; sh.appendChild(b); });
    add(sh);
    if (CLASS){
      add(el("p", "section-title", "الفئة"));
      const cg = el("div", "grid-opts"), count = {}; visible().forEach(n => { const c = classOfNovel(n).cat || "x"; count[c] = (count[c] || 0) + 1; });
      SHELVES.filter(([c]) => count[c]).forEach(([c, t]) => { const on = view.cats.includes(c); const b = btn("shelf-toggle", t + " " + count[c], () => { view.cats = on ? view.cats.filter(x => x !== c) : [...view.cats, c]; saveView(); render(); paint(); }); b.setAttribute("aria-pressed", on); cg.appendChild(b); });
      add(cg);
    }
    add(el("p", "section-title", "النوع"));
    const gr = el("div", "grid-opts");
    allGenres().forEach(([g, c]) => { const on = view.genres.includes(g); const b = btn("shelf-toggle", g + " " + c, () => { view.genres = on ? view.genres.filter(x => x !== g) : [...view.genres, g]; saveView(); render(); paint(); }); b.setAttribute("aria-pressed", on); gr.appendChild(b); });
    add(gr);
    const acts = el("div", "acts"); acts.append(btn("btn primary", "عرض النتائج", back), btn("btn", "مسح الاختيار", () => { view.shelves = []; view.genres = []; view.cats = []; saveView(); render(); paint(); }));
    add(acts);
  };
  paint();
}

/* ---------- menu: stats, sync, bulk add, shelves ---------- */
function menuSheet(){
  const f = sheet("القائمة"), L = visible(), read = L.reduce((s, n) => s + (Number(n.chapter) || 0), 0);
  f.appendChild(el("p", "sub", L.length + " رواية · " + read.toLocaleString("ar") + " فصل مقروء"));
  // every entry closes the menu first; the wait lets the back button's history settle
  const go = (fn, wait = 60) => () => { back(); setTimeout(fn, wait); };
  const part = (title, rows, note) => {
    const g = el("div", "menu-grid"); rows.filter(Boolean).forEach(([label, fn, cls]) => g.appendChild(btn("btn" + (cls ? " " + cls : ""), label, fn)));
    f.append(el("p", "section-title", title), g); if (note) f.appendChild(el("p", "small", note)); return g;
  };
  const see = toSee().length, no = blockedList().length, same = twins().length, loose = CAT ? L.filter(n => !catFor(n) && n.catSlug !== "-").length : 0, c = cloud();
  part("القراءة", [["ماذا أقرأ بعدها؟", go(nextPage, 80)], ["راجع المؤجلة", go(triageSheet, 80)], ["ذوقي", go(tasteSheet, 80)], ["ذكّرني برواية", go(forgotten, 80)], see && ["🔖 أرجع لها (" + see + ")", go(seeSheet, 80)], ["سجل القراءة", go(() => historySheet())], ["الإحصاءات", go(statsSheet)]]);
  part("مكتبتي", [["إضافة عدة روايات", go(bulkSheet)], ["تحديد عدة روايات", go(() => { setTab("lib"); if (!sel) startSelect(null); })], ["إدارة القوائم", go(shelvesSheet)], same && ["مكررة؟ (" + same + ")", go(twinsSheet, 80)], loose && ["ربط بالفهرس (" + loose + ")", go(unlinkedSheet)], no && ["👎 لم تعجبني (" + no + ")", go(blockedSheet, 80)]]);
  part("النسخ الاحتياطي والمزامنة", [[c ? "النسخ التلقائي ✓" : "نسخ تلقائي", go(cloudSheet), c ? "" : "primary"], ["تصدير ملف", () => { back(); exportSync(); }], ["استيراد ملف", () => { back(); $("#fileIn").click(); }],
    meta.undoImport && ["تراجع عن آخر استيراد", go(async () => { if (await ask("يرجع ما غيّره استيراد " + ago(meta.undoImport.t) + " إلى ما كان قبله، إلا ما قرأته أو غيّرته بعده. متابعة؟")) await undoImport(); }, 80)]],
    (c && c.at ? "آخر نسخة تلقائية: " + ago(c.at) + "." : meta.lastExport ? "آخر تصدير: " + ago(meta.lastExport) + "." : "مكتبتك محفوظة في هذا الجهاز فقط.") + " الملف ينقل مكتبتك إلى جهاز آخر، ولا ينقل فصول EPUB.");
  part("القراءة بلا إنترنت", [["استيراد ملف EPUB", () => { back(); pickBooks(null); }], ["كيف أحصل عليه؟", go(helpSheet)]]);
  const set = part("الإعدادات", [["ما لا أقترحه عليك", go(wantsSheet)], ["حالة التطبيق", go(healthSheet)]]); menuExtras(set);
}
function statsSheet(){
  const f = sheet("الإحصاءات"); const L = visible(); const log = meta.readLog || {};
  const dayKey = t => new Date(t).toLocaleDateString("en-CA");
  const sumDays = n => { let s = 0; for (let i = 0; i < n; i++) s += log[dayKey(Date.now() - i * 86400000)] || 0; return s; };
  const days = Object.keys(log).filter(k => log[k] > 0).sort();
  const tiles = el("div", "stat-tiles");
  const tile = (v, t) => { const d = el("div", "stat"); d.append(el("b", "", Number(v).toLocaleString("ar")), el("span", "", t)); tiles.appendChild(d); };
  tile(sumDays(1), "فصل اليوم"); tile(sumDays(7), "فصل في 7 أيام"); tile(sumDays(30), "فصل في 30 يومًا");
  tile(L.reduce((s, n) => s + (Number(n.chapter) || 0), 0), "فصل مقروء في المكتبة"); tile(L.filter(n => n.status === "done").length, "رواية أنهيتها"); tile(L.filter(n => n.status === "reading").length, "أقرؤها الآن");
  f.appendChild(tiles);
  // the last 14 days as bars
  f.appendChild(el("p", "section-title", "آخر 14 يومًا"));
  const vals = []; for (let i = 13; i >= 0; i--){ const k = dayKey(Date.now() - i * 86400000); vals.push([k, log[k] || 0]); }
  const max = Math.max(1, ...vals.map(v => v[1])); const bars = el("div", "stat-bars");
  vals.forEach(([k, v]) => { const c = el("div", "sb"); const i = document.createElement("i"); i.style.height = Math.round(v / max * 100) + "%"; c.title = k + ": " + v; c.append(el("span", "", v ? String(v) : ""), i, el("small", "", k.slice(8))); bars.appendChild(c); });
  f.appendChild(bars);
  f.appendChild(el("p", "small", days.length ? "يُحسب ما تقرؤه منذ " + days[0] + "، في هذا الجهاز فقط." : "يبدأ العدّ من أول فصل تسجّله بعد هذا التحديث، في هذا الجهاز فقط."));
  // genres you read most, from your reading and finished novels
  const g = new Map(); L.filter(n => n.status === "reading" || n.status === "done").forEach(n => { const c = catFor(n); new Set([...(n.genres||[]), ...(c ? c.genres : [])].map(x => x.trim())).forEach(x => g.set(x, (g.get(x) || 0) + 1)); });
  const top = [...g].sort((a, b) => b[1] - a[1]).slice(0, 6);
  if (top.length){ f.appendChild(el("p", "section-title", "أكثر الأنواع في قراءتك")); const tg = el("div", "tags"); top.forEach(([x, c]) => tg.appendChild(el("span", "tag", x + " " + c))); f.appendChild(tg); }
}
function bulkSheet(){
  const f = sheet("إضافة عدة روايات");
  f.appendChild(el("p", "small", "رواية في كل سطر. يمكنك إضافة رقم الفصل والرابط بعد الاسم بخط عمودي: الاسم | 120 | https://…"));
  const ta = document.createElement("textarea"); ta.rows = 10; ta.dir = "auto";
  const l = el("label", "f", "القائمة"); l.appendChild(ta); f.appendChild(l);
  const st = document.createElement("select"); ORDER.forEach(k => { const o = el("option", "", STATUS[k]); o.value = k; st.appendChild(o); }); st.value = "planned";
  const l2 = el("label", "f", "الحالة للجميع"); l2.appendChild(st); f.appendChild(l2);
  const acts = el("div", "acts"); acts.append(btn("btn primary", "إضافة", async () => {
    const now = Date.now(); const add = []; const skip = [];
    ta.value.split(/\n+/).map(x => x.trim()).filter(Boolean).forEach((line, i) => {
      const [t, c, u] = line.split("|").map(x => (x || "").trim()); const k = KEY(t);
      if (!k || find(k) && !find(k).deleted || add.some(x => x.key === k)){ skip.push(t); return; }
      const chapter = parseInt(c) || 0;
      add.push({key: k, aliases: [], title: t, altTitle: "", url: u || "", chapter, total: 0, status: chapter > 0 && st.value === "planned" ? "reading" : st.value,
        rating: 0, note: "", shelves: [], genres: [], author: "", desc: "", source: "", createdAt: now - i, updatedAt: now - i});
    });
    await putNovels(add); all = all.filter(n => !add.some(a => a.key === n.key)).concat(add);
    back(); render(); toast("أضيفت " + add.length + (skip.length ? "، وتُركت " + skip.length + " موجودة أو مكررة" : ""));
  }), btn("btn", "إلغاء", back)); f.appendChild(acts);
}
function shelvesSheet(){
  const f = sheet("إدارة القوائم");
  const paint = () => {
    f.querySelectorAll(".dyn").forEach(x => x.remove());
    const box = el("div", "list-opt dyn");
    allShelves().forEach(s => {
      const row = el("div", "opt"); const c = visible().filter(n => (n.shelves||[]).includes(s)).length;
      row.append(el("span", "", s + " (" + c + ")"));
      const acts = el("span", "acts");
      acts.append(btn("btn", "تسمية", () => {
        const i = document.createElement("input"); i.value = s; i.className = "search"; row.replaceChildren(i, btn("btn primary", "حفظ", async () => {
          const t = i.value.trim(); if (!t || t === s) { paint(); return; }
          const changed = lib().filter(n => (n.shelves||[]).includes(s)); changed.forEach(n => { n.shelves = [...new Set(n.shelves.map(x => x === s ? t : x))]; n.updatedAt = Date.now(); });
          await putNovels(changed); await setMeta("shelves", [...new Set((meta.shelves||[]).map(x => x === s ? t : x).concat(t))]); render(); paint();
        }));
        i.focus();
      }), btn("btn danger", "حذف", async () => {
        const changed = lib().filter(n => (n.shelves||[]).includes(s)); changed.forEach(n => { n.shelves = n.shelves.filter(x => x !== s); n.updatedAt = Date.now(); });
        await putNovels(changed); await setMeta("shelves", (meta.shelves||[]).filter(x => x !== s)); view.shelves = view.shelves.filter(x => x !== s); saveView(); render(); paint();
      }));
      row.appendChild(acts); box.appendChild(row);
    });
    if (!allShelves().length) box.appendChild(el("p", "small", "لا قوائم بعد."));
    f.appendChild(box);
    const add = btn("btn primary dyn", "+ قائمة جديدة", () => { back(); setTimeout(() => newShelfSheet(null), 50); }); f.appendChild(add);
  };
  paint();
}

/* ---------- start ---------- */
$("#q").addEventListener("input", e => { if (tab === "cat"){ cview.q = e.target.value; cview.shown = 40; renderCatalog(); } else { view.q = e.target.value; render(); } });
$("#tabLib").onclick = () => setTab("lib");
$("#tabCat").onclick = () => setTab("cat");
$("#sort").addEventListener("change", e => { view.sort = e.target.value; saveView(); render(); });
$("#filterBtn").onclick = filterSheet;
$("#menuBtn").onclick = menuSheet;
$("#linkBtn").onclick = () => pasteSheet(null);
$("#addBtn").onclick = () => editSheet(null);
$("#fileIn").addEventListener("change", e => { const f = e.target.files[0]; e.target.value = ""; if (f) importFile(f); });

// start after every script (catalog.js too) has run
document.addEventListener("DOMContentLoaded", async () => {
  // a reload can land on an entry left by an open sheet; its stale depth would stop the next sheet from closing
  if (history.state) history.replaceState(null, "");
  try { await openDB(); await loadAll(); await loadBooks(); if (!meta.firstSeen) await setMeta("firstSeen", Date.now()); }
  catch(e){ $("#list").innerHTML = ""; const x = el("div", "empty"); x.append(el("b", "", "تعذّر فتح التخزين"), el("span", "", "افتح التطبيق في متصفح Chrome عادي، لا في وضع التصفح الخفي.")); $("#list").appendChild(x); return; }
  view.status = lib().some(n => n.status === "reading") ? "reading" : "all"; // open on what you are reading
  setTab("lib");
  const catReady = new Promise(r => setTimeout(r, 30)).then(() => loadCatalog()).then(() => { if (tab === "lib") render(); if (detailKey) drawDetail(); }).catch(() => {});
  catReady.then(loadExtras).then(changed => { if (changed) render(); }).then(refreshIfStale).catch(() => {}).then(() => cloudSave()).catch(() => {});
  if (navigator.storage && navigator.storage.persist){ try { const p = await navigator.storage.persist(); meta.persisted = p; } catch(e) {} }
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  // opened from Android's share menu: index.html?title=…&text=…&url=…
  const sp = new URLSearchParams(location.search);
  if (sp.has("url") || sp.has("text")){
    history.replaceState(null, "", location.pathname);
    try { localStorage.removeItem("away"); } catch(e) {}
    // wait a moment for the saved catalog (it helps match the name), never for a slow network
    const shared = {url: sp.get("url") || "", title: sp.get("title") || "", text: sp.get("text") || ""};
    const known = lib().length && matchNovel(shared.url || (shared.text.match(/https?:\/\/[^\s]+/) || [""])[0], shared.title + " " + shared.text);
    if (lib().length && !known) await Promise.race([catReady, new Promise(r => setTimeout(r, 2500))]);
    if (lib().length) handleLink(shared);
    else toast("استورد مكتبتك أولًا، ثم شارك الفصل مرة أخرى");
  }
  rescueVoice().catch(() => {});
  checkReturn();
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") checkReturn(); });
});
