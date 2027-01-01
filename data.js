"use strict";
/* Data safety: every write to the library goes through putNovels here. It
   - keeps a time stamp per field, so syncing two devices can merge field by field,
   - re-reads the stored record inside the same transaction, so a second window cannot undo newer work,
   - records what changed in the reading history,
   and every record that enters the app (from storage or from a file) is cleaned first. */

const STAMPED = ["title","altTitle","url","chapter","total","status","rating","note","shelves","titleAr","descAr","desc","deleted","customCover","links","lastChapterUrl","catSlug","queue","notes","why","blocked","alertEvery","hideRecent"];
const snap = new Map(); // key -> the record as last read from or written to storage

const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const same = (a, b) => JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b);
const copy = o => JSON.parse(JSON.stringify(o));
const isHttp = u => typeof u === "string" && /^https?:\/\//i.test(u);
const asText = (v, max = 4000) => typeof v === "string" ? v.slice(0, max) : typeof v === "number" ? String(v) : "";
const asNum = v => { const x = Number(v); return Number.isFinite(x) && x >= 0 ? x : 0; };
const asList = v => Array.isArray(v) ? [...new Set(v.filter(x => typeof x === "string" && x).map(x => x.slice(0, 300)))] : [];

// a record with every field the app reads in the shape it expects; null when it is not a record at all
function cleanRecord(r){
  if (!r || typeof r !== "object" || typeof r.key !== "string" || !r.key) return null;
  const n = {...r};
  n.title = asText(r.title, 500) || r.key;
  ["altTitle","note","titleAr","author","source"].forEach(f => { if (f in r) n[f] = asText(r[f]); });
  ["desc","descAr"].forEach(f => { if (f in r) n[f] = asText(r[f], 20000); });
  ["url","lastChapterUrl"].forEach(f => { if (f in r) n[f] = isHttp(r[f]) ? r[f] : ""; });
  if ("coverUrl" in r) n.coverUrl = isHttp(r.coverUrl) || /^data:image\//.test(r.coverUrl) ? r.coverUrl : "";
  if (n.coverUrl) n.coverUrl = n.coverUrl.replace("novelping.com/novel_200_89/", "novelping.com/novel_150_223/"); // the old strip was cropped
  n.chapter = Math.floor(asNum(r.chapter)); n.total = Math.floor(asNum(r.total));
  n.status = own(STATUS, r.status) ? r.status : "planned";
  n.rating = Math.min(5, Math.floor(asNum(r.rating)));
  n.shelves = asList(r.shelves); n.genres = asList(r.genres); n.aliases = asList(r.aliases);
  if ("links" in r) n.links = asList(r.links);
  n.createdAt = asNum(r.createdAt); n.updatedAt = asNum(r.updatedAt);
  ["lastReadAt","seenLatest","hideRecent","alertEvery"].forEach(f => { if (f in r) n[f] = asNum(r[f]); });
  if ("notes" in r || r.recap || r.voices) n.notes = cleanNotes(r);
  delete n.recap; delete n.recapAt; delete n.voices;
  if ("why" in r) n.why = cleanWhy(r.why);
  if ("blocked" in r) n.blocked = cleanBlocked(r.blocked);
  if ("queue" in r) n.queue = Number.isFinite(r.queue) && r.queue ? r.queue : null;
  if ("catSlug" in r) n.catSlug = asText(r.catSlug, 300);
  if ("deleted" in r) n.deleted = !!r.deleted;
  if ("customCover" in r) n.customCover = !!r.customCover;
  if ("seenFull" in r && typeof r.seenFull !== "boolean") delete n.seenFull;
  if ("at" in r){ const at = {}; if (r.at && typeof r.at === "object") Object.keys(r.at).forEach(k => { if (asNum(r.at[k])) at[k] = asNum(r.at[k]); }); n.at = at; }
  return n;
}

// what storage holds becomes the in-memory list; objects already on screen are updated in place
function adopt(stored){
  const old = new Map(all.map(n => [n.key, n]));
  snap.clear();
  return stored.map(cleanRecord).filter(Boolean).map(r => {
    snap.set(r.key, copy(r));
    const o = old.get(r.key); if (!o) return r;
    Object.keys(o).forEach(k => { if (!(k in r)) delete o[k]; });
    return Object.assign(o, r);
  });
}

/* ---------- writing ---------- */
const channel = "BroadcastChannel" in window ? new BroadcastChannel("maktabati") : null;
const announce = () => { if (channel) channel.postMessage("changed"); };
let reloadTimer = null;
if (channel) channel.onmessage = () => { clearTimeout(reloadTimer); reloadTimer = setTimeout(async () => { if (!db) return; await loadAll(); render(); }, 150); };

// options.raw: an import or its undo, which carries its own stamps and writes no history
async function putNovels(list, options = {}){
  if (!list.length) return;
  const now = Date.now(), done = [], events = [];
  try {
    await new Promise((res, rej) => {
      const t = db.transaction("novels", "readwrite"), store = t.objectStore("novels");
      t.oncomplete = res; t.onerror = t.onabort = () => rej(t.error);
      list.forEach(n => {
        if (!options.raw && n.blocked && n.status !== "dropped") n.blocked = null; // given another status by hand
        const req = store.get(n.key);
        req.onsuccess = () => {
          let rec = n;
          const before = snap.get(n.key), stored = cleanRecord(req.result);
          if (!options.raw && before){
            const changed = [...new Set([...Object.keys(n), ...Object.keys(before)])].filter(k => k !== "at" && !same(n[k], before[k]));
            // written elsewhere since we read it: keep that, and lay only our own changes on top
            if (stored && !same(stored, before)){ rec = {...stored}; changed.forEach(k => rec[k] = k === "notes" ? joinNotes(stored.notes, n.notes) : k === "chapter" && options.delta ? Math.max(0, stored.chapter + options.delta) : n[k]); }
            const stamped = changed.filter(k => STAMPED.includes(k));
            if (stamped.length){
              const at = {...(rec.at || {_: before.updatedAt || 0})};
              stamped.forEach(k => at[k] = now); rec.at = at;
            }
            const was = stored || before;
            ["chapter","status","deleted"].forEach(f => { if (changed.includes(f) && !same(was[f], rec[f])) events.push({t: now, k: rec.key, title: rec.title, f, from: f === "deleted" ? !!was[f] : was[f], to: f === "deleted" ? !!rec[f] : rec[f]}); });
          } else if (!options.raw && !rec.deleted){
            if (rec.chapter > 0 && !(rec.at && rec.at.chapter)) rec.at = {...(rec.at || {_: rec.updatedAt || now}), chapter: now};
            events.push({t: now, k: rec.key, title: rec.title, f: "add", from: null, to: rec.status});
          }
          store.put(rec); done.push([n, rec]);
        };
      });
    });
  } catch(e){
    // nothing was saved: put the screen back to what is stored
    list.forEach(n => { const b = snap.get(n.key); if (b) Object.assign(n, copy(b)); });
    toast(e && e.name === "QuotaExceededError" ? "امتلأت المساحة ولم يُحفظ التغيير" : "تعذّر الحفظ، حاول مرة أخرى");
    throw e;
  }
  done.forEach(([n, rec]) => { if (rec !== n) Object.assign(n, rec); snap.set(n.key, copy(n)); });
  if (events.length) await addHistory(events.slice(-200));
  announce();
}

/* ---------- reading history (on this device and in the sync file) ---------- */
const HISTORY_MAX = 1500;
function addHistory(events){
  return new Promise(res => {
    const t = db.transaction("meta", "readwrite"), store = t.objectStore("meta"), req = store.get("history");
    let list = [];
    req.onsuccess = () => {
      list = Array.isArray(req.result) ? req.result : [];
      events.forEach(ev => {
        // several taps on the same novel within ten minutes are one reading session
        let i = list.length - 1; while (i >= 0 && !(list[i].k === ev.k && list[i].f === ev.f)) i--;
        const last = list[i];
        if (last && ev.f === "chapter" && ev.t - last.t < 600000){ list.splice(i, 1); const merged = {...last, t: ev.t, to: ev.to, title: ev.title}; if (merged.from !== merged.to) list.push(merged); }
        else list.push(ev);
      });
      list = list.slice(-HISTORY_MAX); store.put(list, "history");
    };
    t.oncomplete = () => { meta.history = list; res(); };
    t.onerror = t.onabort = () => res(); // history is a nicety: never fail a save over it
  });
}

/* ---------- merging two copies of a novel ---------- */
const fieldTime = (r, f) => { const at = r.at; if (at){ if (at[f]) return at[f]; if (at._) return at._; } return r.updatedAt || 0; };
const chapterTime = r => (r.at && r.at.chapter) || r.lastReadAt || 0;
const emptyValue = v => v === undefined || v === null || v === "" || v === 0 || (Array.isArray(v) && !v.length);

// local + incoming -> {rec, changed}. The newer value of each field wins; progress goes by when you read.
function mergeRecords(ex, r, kind){
  const m = {...ex, at: {...(ex.at || {_: ex.updatedAt || 0})}};
  if (kind !== "starter"){
    const ti = chapterTime(r), te = chapterTime(ex);
    if (ti || te ? ti > te : (r.updatedAt || 0) > (ex.updatedAt || 0)){
      m.chapter = r.chapter; m.at.chapter = ti || r.updatedAt || 0;
      if (r.lastChapterUrl) m.lastChapterUrl = r.lastChapterUrl;
      if (r.lastReadAt) m.lastReadAt = r.lastReadAt;
    }
    STAMPED.forEach(f => {
      if (f === "chapter" || f === "lastChapterUrl" || f === "deleted" || f === "links" || f === "notes" || !(f in r)) return;
      if (same(m[f], r[f])){ if (r.at && r.at[f] > fieldTime(ex, f)) m.at[f] = r.at[f]; return; }
      if (kind === "claude" && (f === "shelves" || f === "altTitle")) return; // the old page had neither
      if (f === "title" && /…$/.test(r.title) && !/…$/.test(ex.title || "")) return;
      // a blank from a file that does not say when it was cleared never wipes what you wrote
      if (emptyValue(r[f]) && !(r.at && r.at[f])) return;
      if (fieldTime(r, f) > fieldTime(ex, f)){ m[f] = r[f]; m.at[f] = fieldTime(r, f); }
    });
    if (!!r.deleted !== !!ex.deleted && fieldTime(r, "deleted") > fieldTime(ex, "deleted")){ m.deleted = !!r.deleted; m.at.deleted = fieldTime(r, "deleted"); }
  }
  CATALOG_FIELDS.forEach(f => { if (emptyValue(m[f]) && !emptyValue(r[f])) m[f] = r[f]; });
  ["titleAr","descAr","altTitle"].forEach(f => { if (!m[f] && r[f]) m[f] = r[f]; });
  // every note of both sides survives, whichever device it was written on
  if (ex.notes || r.notes) m.notes = joinNotes(ex.notes, r.notes);
  const links = [...new Set([...(m.links || []), ...(r.links || [])])]; if (links.length) m.links = links;
  const al = new Set([...(m.aliases || []), ...(r.aliases || [])]); if (r.key !== m.key) al.add(r.key); al.delete(m.key); m.aliases = [...al];
  if (r.seenLatest > (m.seenLatest || 0)) m.seenLatest = r.seenLatest;
  if (r.seenFull) m.seenFull = true;
  if (kind !== "starter") m.updatedAt = Math.max(ex.updatedAt || 0, r.updatedAt || 0);
  const bare = o => JSON.stringify(Object.keys(o).filter(k => k !== "at" && k !== "updatedAt" && !emptyValue(o[k]) && o[k] !== false).sort().map(k => [k, o[k]]));
  const dated = Object.keys(m.at).some(k => k !== "_" && m.at[k] !== (ex.at || {})[k]);
  return {rec: m, changed: bare(m) !== bare(ex), dated};
}

/* ---------- sync: export ---------- */
const blobToDataURL = b => new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); });
async function buildExport(){
  await loadAll(true); // what is stored, not what this window happened to remember
  const covers = {};
  for (const n of lib()){ const b = await idb("covers", "readonly", s => s.get(n.key)); if (b) covers[n.key] = await blobToDataURL(b); }
  const translations = {}; Object.keys(meta).forEach(k => { if (k.startsWith("tr:")) translations[k] = meta[k]; });
  const positions = {}; if (typeof books !== "undefined") books.forEach((b, k) => { if (b.pos){ const c = b.toc.find(x => x.id === b.pos.id); if (c) positions[k] = {title: c.title, y: b.pos.y}; } });
  return {app: "maktabati", kind: "sync", version: 2, exportedAt: Date.now(), novels: all, shelves: meta.shelves || [], covers, voices: await exportVoices(),
    state: {readLog: meta.readLog || {}, history: meta.history || [], discHide: meta.discHide || [], presets: (meta.presets || []).map(p => ({name: p.name, filters: p.filters})), viewed: meta.viewed || [], translations, positions, settings: {wants: meta.wants, siteTpl: meta.siteTpl, readSite: meta.readSite, askReturn: meta.askReturn, tasteFix: meta.tasteFix, triaged: meta.triaged, notTwins: meta.notTwins}}};
}
async function exportSync(){
  const data = await buildExport();
  const d = new Date(); const name = "مكتبتي_" + d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0") + ".json";
  const file = new File([JSON.stringify(data)], name, {type: "application/json"});
  if (navigator.canShare && navigator.canShare({files: [file]})){
    try { await navigator.share({files: [file], title: "مكتبتي"}); await setMeta("lastExport", Date.now()); toast("تم التصدير"); return; }
    catch(e){ if (e.name === "AbortError") return; }
  }
  const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  await setMeta("lastExport", Date.now()); toast("حُفظ الملف في التنزيلات");
}

/* ---------- sync: import ---------- */
// the old Claude page exported a plain array of {title, chapter, status, …}
function fromClaudePage(r){
  if (!r || typeof r.title !== "string" || !KEY(r.title)) return null;
  return {key: KEY(r.title), aliases: [], title: r.title, altTitle: "", url: r.url || "", chapter: r.chapter || 0, total: r.total || 0, status: r.status || "planned",
    rating: r.rating || 0, note: r.note || "", shelves: [], titleAr: r.titleAr || "", descAr: r.descAr || "", createdAt: r.createdAt || Date.now(), updatedAt: r.updatedAt || Date.now()};
}
// reads the whole file and works out what would change; nothing is written yet
function planImport(d){
  let kind, recs;
  if (Array.isArray(d)){ kind = "claude"; recs = d.map(fromClaudePage); }
  else if (d && d.app === "maktabati" && Array.isArray(d.novels)){
    if (Number(d.version) > 2) return {error: "الملف من إصدار أحدث، حدّث التطبيق أولًا"};
    kind = d.kind; recs = d.novels;
  } else return {error: "الملف ليس ملف مكتبة صالحًا"};
  const work = new Map(), index = new Map(); let bad = 0;
  for (const raw of recs){
    const r = cleanRecord(raw); if (!r){ bad++; continue; }
    const names = [r.key, ...r.aliases];
    let key = names.map(k => index.get(k)).find(Boolean);
    let entry = key && work.get(key);
    if (!entry){
      const ex = names.map(find).find(Boolean);
      if (!ex && r.deleted && kind === "starter") continue;
      entry = ex ? {before: ex, rec: ex, changed: false, incoming: r} : {before: null, rec: r, changed: true, incoming: r};
      key = entry.rec.key; work.set(key, entry);
      if (ex){ const out = mergeRecords(ex, r, kind); entry.rec = out.rec; entry.changed = out.changed; entry.dated = out.dated; }
    } else { // the same novel twice in one file
      const out = mergeRecords(entry.rec, r, kind); entry.rec = out.rec; entry.changed = entry.changed || out.changed; entry.dated = entry.dated || out.dated; entry.incoming = r;
    }
    names.forEach(k => index.set(k, key));
  }
  const list = [...work.values()];
  const added = list.filter(e => !e.before && !e.rec.deleted);
  const removed = list.filter(e => e.before && !e.before.deleted && e.rec.deleted);
  const back = list.filter(e => e.before && !e.rec.deleted && e.rec.chapter < e.before.chapter);
  const updated = list.filter(e => e.before && e.changed && !removed.includes(e));
  return {kind, data: d, list, added, removed, back, updated, bad};
}
async function applyImport(plan){
  plan = planImport(plan.data); // the library may have moved while the preview was open
  const d = plan.data, write = plan.list.filter(e => e.changed || e.dated);
  const before = write.filter(e => e.before).map(e => copy(e.before));
  await putNovels(write.map(e => e.rec), {raw: true});
  await setMeta("undoImport", {t: Date.now(), before, added: write.filter(e => !e.before).map(e => e.rec.key)});
  // a damaged cover costs that cover only
  let badCovers = 0;
  const covers = d.covers && typeof d.covers === "object" ? d.covers : {};
  for (const e of plan.list){
    const c = covers[e.incoming.key]; if (c === undefined) continue;
    try {
      if (!/^data:image\//.test(c)) throw new Error("not an image");
      const k = e.rec.key;
      if (!coverUrls.has(k) || (e.before && e.incoming.customCover && fieldTime(e.incoming, "customCover") > fieldTime(e.before, "customCover")))
        await putCover(k, await (await fetch(c)).blob());
    } catch(err){ badCovers++; }
  }
  await importVoices(plan, d.voices);
  if (Array.isArray(d.shelves)) await setMeta("shelves", [...new Set([...(meta.shelves || []), ...asList(d.shelves)])]);
  await importState(d.state);
  await setMeta("lastImport", Date.now()); await loadAll(); render(); announce();
  const parts = [];
  if (plan.added.length) parts.push("أضيفت " + plan.added.length);
  if (plan.updated.length) parts.push("تحدّثت " + plan.updated.length);
  if (plan.removed.length) parts.push("حُذفت " + plan.removed.length);
  let msg = parts.length ? parts.join("، ") : "لا جديد في الملف، مكتبتك محدّثة";
  if (plan.bad) msg += "، وتُرك " + plan.bad + " سجل تالف";
  if (badCovers) msg += "، وتعذّر " + badCovers + " غلاف";
  toast(msg);
}
// the rest of what you did on the other device
async function importState(s){
  if (!s || typeof s !== "object") return;
  if (s.readLog && typeof s.readLog === "object"){
    const log = {...meta.readLog}; Object.keys(s.readLog).forEach(day => { if (/^\d{4}-\d\d-\d\d$/.test(day)) log[day] = Math.max(log[day] || 0, asNum(s.readLog[day])); });
    await setMeta("readLog", log);
  }
  if (Array.isArray(s.history)){
    const seen = new Set(), list = [];
    [...(meta.history || []), ...s.history].filter(e => e && typeof e.k === "string" && Number.isFinite(e.t) && typeof e.f === "string").sort((a, b) => a.t - b.t)
      .forEach(e => { const id = e.t + "|" + e.k + "|" + e.f; if (!seen.has(id)){ seen.add(id); list.push({...e, title: asText(e.title, 500)}); } });
    await setMeta("history", list.slice(-HISTORY_MAX));
  }
  // a setting already made on this device stays
  const set = s.settings && typeof s.settings === "object" ? s.settings : {};
  if (meta.wants === undefined && set.wants && typeof set.wants === "object") await setMeta("wants", {min: asNum(set.wants.min), avoid: asText(set.wants.avoid, 10).replace(/[^bgft]/g, "")});
  if (!meta.siteTpl && isHttp(set.siteTpl) && set.siteTpl.includes("{slug}")) await setMeta("siteTpl", set.siteTpl);
  if (meta.readSite === undefined && set.readSite === "kol") await setMeta("readSite", "kol");
  if (meta.askReturn === undefined && typeof set.askReturn === "boolean") await setMeta("askReturn", set.askReturn);
  const marks = (v, ok) => Object.fromEntries(Object.entries(v && typeof v === "object" && !Array.isArray(v) ? v : {}).filter(([, x]) => ok(x)));
  if (!meta.tasteFix && set.tasteFix) await setMeta("tasteFix", marks(set.tasteFix, x => [-1, 0, 1].includes(x)));
  if (set.triaged) await setMeta("triaged", {...marks(set.triaged, Number.isFinite), ...meta.triaged});
  if (Array.isArray(set.notTwins)) await setMeta("notTwins", [...new Set([...(meta.notTwins || []), ...asList(set.notTwins)])]);
  if (Array.isArray(s.viewed)){ const seen = new Map(); [...(meta.viewed || []), ...s.viewed].filter(v => v && typeof v.slug === "string" && Number.isFinite(v.t)).sort((a, b) => b.t - a.t).forEach(v => { if (!seen.has(v.slug)) seen.set(v.slug, {slug: v.slug, t: v.t}); }); await setMeta("viewed", [...seen.values()].slice(0, 100)); }
  if (Array.isArray(s.discHide)) await setMeta("discHide", [...new Set([...(meta.discHide || []), ...asList(s.discHide)])]);
  if (Array.isArray(s.presets)){ const names = new Set((meta.presets || []).map(p => p.name)); await setMeta("presets", [...(meta.presets || []), ...s.presets.filter(p => p && typeof p.name === "string" && !names.has(p.name) && p.filters && typeof p.filters === "object")]); }
  if (s.translations && typeof s.translations === "object") for (const [k, v] of Object.entries(s.translations)) if (k.startsWith("tr:") && typeof v === "string" && !meta[k]) await setMeta(k, v);
  if (s.positions && typeof books !== "undefined") for (const [k, p] of Object.entries(s.positions)){
    const b = books.get(k); if (!b || b.pos || !p) continue;
    const c = b.toc.find(x => x.title === p.title); if (c){ b.pos = {id: c.id, y: asNum(p.y)}; await saveBook(b); }
  }
}
async function importFile(file){
  let d; try { d = JSON.parse(await file.text()); } catch(e){ toast("الملف ليس ملف مكتبة صالحًا"); return; }
  const plan = planImport(d);
  if (plan.error){ toast(plan.error); return; }
  // an empty library, or nothing to change: no question to ask
  if (!lib().length || !plan.list.some(e => e.changed)){ await applyImport(plan); return; }
  importSheet(plan);
}
function importSheet(plan, after){
  const f = sheet("ماذا سيتغيّر؟");
  const line = (t, c) => { if (c) f.appendChild(el("p", "sub", t + ": " + c)); };
  line("روايات ستضاف", plan.added.length); line("روايات ستتحدّث", plan.updated.length); line("روايات ستُحذف", plan.removed.length); line("سجلات تالفة ستُترك", plan.bad);
  const names = (title, list, text) => {
    if (!list.length) return;
    f.appendChild(el("p", "section-title", title)); const box = el("div", "list-opt");
    list.slice(0, 30).forEach(e => { const row = el("div", "opt"); const t = el("span", "", e.rec.title); t.dir = "auto"; row.append(t, el("span", "", text(e))); box.appendChild(row); });
    f.appendChild(box);
  };
  names("سيرجع رقم الفصل للخلف", plan.back, e => e.before.chapter + " ← " + e.rec.chapter);
  names("ستُحذف", plan.removed, () => "");
  const acts = el("div", "acts");
  acts.append(btn("btn primary", "طبّق", async () => { back(); await applyImport(plan); if (after) await after(); }), btn("btn", "إلغاء", () => back()));
  f.appendChild(acts);
}
// a novel you have read or changed since the import keeps what you did
const changedSince = (k, t) => { const n = find(k); return !!n && (Object.values(n.at || {}).some(x => x > t) || liveNotes(n).some(x => x.u > t)); };
async function undoImport(){
  const u = meta.undoImport; if (!u){ toast("لا استيراد للتراجع عنه"); return; }
  const before = u.before.filter(n => !changedSince(n.key, u.t)), added = u.added.filter(k => !changedSince(k, u.t)), kept = u.before.length + u.added.length - before.length - added.length;
  await putNovels(before, {raw: true});
  for (const k of added){ await idb("novels", "readwrite", s => s.delete(k)); snap.delete(k); }
  await setMeta("undoImport", null); await loadAll(); render(); announce(); toast("أُلغي آخر استيراد" + (kept ? "، وبقيت " + kept + " رواية غيّرتها بعده" : ""));
}

// an error nobody caught should never pass silently
window.addEventListener("unhandledrejection", () => { if (document.getElementById("toast")) toast("حدث خطأ، ولم تكتمل العملية"); });
