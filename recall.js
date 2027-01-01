"use strict";
/* The notebook: what you want to remember about a novel or one of its chapters, typed, spoken or recorded.
   A novel carries notes: [{id, u, ch, text, sec, see, url}] - id is when it was made, u when it last changed, ch the
   chapter (0: the whole novel), sec the length of its recording, see: 1 = come back to it, 2 = done, url the chapter's link.
   A deleted note stays as {id, u, del} so another device drops it too. Recordings are blobs in meta, voice:<key>:<id>.
   Work in progress is written down as you go (meta.draft, meta.draftVoice) and picked up again after a crash. */

const VOICE_MAX = 180, NOTES_SHOWN = 3; // seconds in one recording, notes on the page before «كل الملاحظات»
const voiceKey = (k, id) => "voice:" + k + ":" + id;
const liveNotes = n => (n.notes || []).filter(x => !x.del).sort((a, b) => b.id - a.id);
const hasRecall = n => liveNotes(n).length > 0;
const clock = s => Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
const noteWhere = x => (x.ch ? "الفصل " + x.ch : "الرواية كلها") + (x.id > 1e12 ? " · " + ago(x.id) : "");

/* ---------- keeping notes ---------- */
// one cleaned list from a stored or imported record; the single recap and the voices of the first version become notes
function cleanNotes(r){
  const out = new Map(), put = x => { const old = out.get(x.id); if (!old || x.u > old.u) out.set(x.id, x); };
  (Array.isArray(r.notes) ? r.notes : []).forEach(x => {
    if (!x || !asNum(x.id)) return; const id = asNum(x.id), u = asNum(x.u) || id;
    put(x.del ? {id, u, del: true} : {id, u, ch: Math.floor(asNum(x.ch)), text: asText(x.text), sec: asNum(x.sec), see: [1, 2].includes(x.see) ? x.see : 0, url: isHttp(x.url) ? x.url : ""});
  });
  const base = {text: "", sec: 0, see: 0, url: ""};
  (Array.isArray(r.voices) ? r.voices : []).forEach(v => { if (v && asNum(v.t)) put({...base, id: asNum(v.t), u: asNum(v.t), ch: Math.floor(asNum(v.ch)), sec: asNum(v.sec) || 1}); });
  if (typeof r.recap === "string" && r.recap.trim()){ const w = r.recapAt || {}, t = asNum(w.t) || asNum(r.at && r.at.recap) || 1; put({...base, id: t, u: t, ch: Math.floor(asNum(w.ch)), text: asText(r.recap)}); }
  return [...out.values()].sort((a, b) => a.id - b.id);
}
// both sides' notes, the later version of each
const joinNotes = (a, b) => cleanNotes({notes: [...(a || []), ...(b || [])]});
async function keepNote(n, note){ n.notes = joinNotes(n.notes, [{...note, u: Math.max(Date.now(), (note.u || 0) + 1)}]); await save(n, false); }
async function dropNote(n, note){ await keepNote(n, {id: note.id, u: note.u, del: true}); await dropMeta(voiceKey(n.key, note.id)); }
async function dropMeta(k){ delete meta[k]; await idb("meta", "readwrite", s => s.delete(k)); }

/* ---------- speech to text ---------- */
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const SPEECH_SAYS = {"not-allowed": "اسمح للموقع باستعمال الميكروفون ثم أعد المحاولة.", "service-not-allowed": "الكتابة الصوتية غير متاحة في هذا المتصفح. استعمل التسجيل.",
  "network": "الكتابة الصوتية تحتاج إنترنت. استعمل التسجيل، فهو يعمل بلا إنترنت.", "audio-capture": "لم أجد ميكروفونًا.", "language-not-supported": "العربية غير متاحة للكتابة الصوتية هنا. استعمل التسجيل."};
// types into ta until stopped; short sessions one after another, because long ones repeat words on Android
function dictate(ta, ended, Engine = Recognition){
  let on = true, base = ta.value.trim(), quiet = 0, rec = null, problem = "", done, finished = new Promise(r => done = r);
  const over = () => { if (!problem && on && !ta.value.trim()) problem = "لم أسمع كلاما. قرب الهاتف من فمك، أو استعمل السماعة أو مايك لوحة المفاتيح."; ta.readOnly = false; done(); ended(problem); };
  const start = () => {
    let heard = ""; rec = new Engine();
    rec.lang = /^ar/i.test(navigator.language) ? navigator.language : "ar-EG"; rec.interimResults = true; rec.continuous = false;
    rec.onresult = e => { heard = [...e.results].map(r => r[0].transcript.trim()).join(" ").trim(); ta.value = [base, heard].filter(Boolean).join(" "); ta.scrollTop = ta.scrollHeight; };
    rec.onerror = e => { if (e.error !== "no-speech" && e.error !== "aborted"){ on = false; problem = SPEECH_SAYS[e.error] || "توقفت الكتابة الصوتية، حاول مرة أخرى."; } };
    rec.onend = () => { if (heard){ base = ta.value.trim(); quiet = 0; } else quiet++; if (on && quiet < 6) try { start(); return; } catch(e) {} over(); };
    rec.start();
  };
  ta.readOnly = true;
  try { start(); } catch(e){ problem = "تعذّر تشغيل الكتابة الصوتية."; over(); }
  return () => { on = false; try { rec.stop(); } catch(e) {} return Promise.race([finished, new Promise(r => setTimeout(r, 1500))]); };
}

/* ---------- recording ---------- */
// kept: called every few seconds with what is recorded so far, so a killed app loses little
async function recordVoice(tick, full, kept){
  const stream = await navigator.mediaDevices.getUserMedia({audio: {autoGainControl: true, noiseSuppression: true, echoCancellation: false}}); // lifts a weak phone microphone
  const type = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"].find(t => MediaRecorder.isTypeSupported(t));
  let rec;
  try { rec = new MediaRecorder(stream, {...(type ? {mimeType: type} : {}), audioBitsPerSecond: 24000}); } catch(e){ stream.getTracks().forEach(t => t.stop()); throw e; }
  const parts = [], t0 = Date.now(), sec = () => (Date.now() - t0) / 1000; let length = 0;
  rec.ondataavailable = e => { if (!e.data.size) return; parts.push(e.data); if (kept && parts.length % 4 === 0 && rec.state !== "inactive") kept({blob: new Blob(parts, {type: rec.mimeType || type || "audio/webm"}), sec: Math.round(sec())}); };
  const result = new Promise(res => rec.onstop = () => { clearInterval(timer); stream.getTracks().forEach(t => t.stop()); res({blob: new Blob(parts, {type: rec.mimeType || type || "audio/webm"}), sec: Math.round(length || sec())}); });
  const timer = setInterval(() => { tick(sec()); if (sec() >= VOICE_MAX) full(); }, 250);
  rec.start(1000);
  return () => { if (rec.state !== "inactive"){ length = sec(); rec.stop(); } return result; };
}
let player = null; // one recording plays at a time
function stopPlayer(){ if (!player) return; player.audio.pause(); URL.revokeObjectURL(player.audio.src); player.button.textContent = player.label; player = null; }
function playButton(n, x){
  const blob = meta[voiceKey(n.key, x.id)], label = "▶ " + clock(x.sec);
  const b = btn("btn", blob ? label : "التسجيل في جهازك الآخر", () => {
    if (player && player.button === b){ stopPlayer(); return; }
    stopPlayer(); const audio = new Audio(URL.createObjectURL(blob)); player = {audio, button: b, label}; b.textContent = "■ إيقاف";
    audio.onended = stopPlayer; audio.play().catch(() => { stopPlayer(); toast("تعذّر تشغيل التسجيل"); });
  }); b.disabled = !blob; return b;
}
// one note as it reads on a page; editable: with its own edit button
function noteView(n, x, editable, after){
  const w = el("article", "note"), top = el("div", "note-top");
  top.appendChild(el("span", "note-ch", (x.see === 1 ? "🔖 " : "") + noteWhere(x)));
  if (editable) top.appendChild(btn("link", "تعديل", () => noteSheet(n, x, after))); w.appendChild(top);
  if (x.text){ const p = el("p", "recall-text", x.text); p.dir = "auto"; w.appendChild(p); }
  const a = el("div", "acts"); if (x.sec) a.appendChild(playButton(n, x));
  if (x.see === 1){
    if (x.url){ const l = el("a", "btn", "افتح الفصل"); l.href = x.url; l.target = "_blank"; l.rel = "noopener"; a.appendChild(l); }
    a.appendChild(btn("btn", "✓ رجعت لها", async () => { await keepNote(n, {...x, see: 2}); if (after) after(); toast("خرجت من «أرجع لها»", "تراجع", async () => { const now = liveNotes(n).find(y => y.id === x.id); if (now) await keepNote(n, {...now, see: 1}); if (after) after(); }); }));
  }
  if (a.childNodes.length) w.appendChild(a); return w;
}

/* ---------- writing one ---------- */
function noteSheet(n, note, after){
  n = find(n.key) || n; const now = Number(n.chapter) || 0;
  const back0 = !note && meta.draft && meta.draft.key === n.key ? meta.draft.note : null; // left unfinished last time
  // the chapter's own link, when the last one you shared is that chapter
  const linkOf = ch => ch && n.lastChapterUrl && chapterNum(n.lastChapterUrl) === ch ? n.lastChapterUrl : "";
  const x = {id: Date.now(), u: 0, ch: now, text: "", sec: 0, see: 0, url: "", ...(back0 || {}), ...(note || {})};
  const f = sheet(note ? "تعديل الملاحظة" : "ملاحظة جديدة"); f.appendChild(el("p", "sub", iso(n.title)));
  let stop = null, mode = "", closed = false, gone = false;
  // what it is about
  const about = el("div", "seg note-about"), one = btn("", "", () => { x.ch = Math.floor(asNum(num.value)) || now || 1; look(); draft(); }), whole = btn("", "الرواية كلها", () => { x.ch = 0; look(); draft(); });
  one.textContent = "فصل"; about.append(one, whole);
  const num = document.createElement("input"); num.type = "number"; num.min = 1; num.inputMode = "numeric"; num.className = "note-num"; num.value = x.ch || now || ""; num.setAttribute("aria-label", "رقم الفصل"); num.onfocus = () => num.select();
  num.oninput = () => { x.ch = Math.floor(asNum(num.value)); draft(); };
  const see = btn("pill", "🔖 أرجع لها لاحقا", () => { x.see = x.see === 1 ? 0 : 1; look(); draft(); });
  const row = el("div", "note-row"); row.append(about, num, see);
  const ta = document.createElement("textarea"); ta.rows = 4; ta.dir = "auto"; ta.value = x.text; ta.placeholder = "ما حدث، أو صورة تريد أن تراها، أو لماذا توقفت"; ta.setAttribute("aria-label", "الملاحظة");
  const say = el("p", "small", back0 ? "رجعت ملاحظة لم تكملها." : ""); say.setAttribute("aria-live", "polite"); const clip = el("div", "acts");
  let timer = null; const draft = () => { if (note) return; clearTimeout(timer); timer = setTimeout(() => { if (!closed) setMeta("draft", {key: n.key, note: {...x, text: ta.value}}); }, 500); };
  ta.oninput = draft;
  const commit = async () => {
    clearTimeout(timer); if (gone) return; x.text = ta.value.trim(); if (x.ch){ const u = linkOf(x.ch); if (u) x.url = u; else if (note && note.ch !== x.ch) x.url = ""; } else x.url = "";
    const cur = liveNotes(n).find(y => y.id === x.id);
    if (!x.text && !x.sec){ if (cur) await dropNote(n, cur); }
    else if (!cur || ["ch", "text", "sec", "see", "url"].some(k => cur[k] !== x[k])) await keepNote(n, {...x, u: cur ? cur.u : 0});
    if (meta.draft && !note && meta.draft.key === n.key) await dropMeta("draft");
  };
  const look = () => {
    one.setAttribute("aria-pressed", !!x.ch); whole.setAttribute("aria-pressed", !x.ch); num.hidden = !x.ch; if (x.ch && asNum(num.value) !== x.ch) num.value = x.ch;
    see.classList.toggle("on", x.see === 1); see.setAttribute("aria-pressed", x.see === 1);
    talk.textContent = mode === "talk" ? "■ توقف" : "🎤 تكلّم وأنا أكتب"; tape.textContent = mode === "tape" ? "■ احفظ التسجيل" : x.sec ? "⏺ سجّل من جديد" : "⏺ سجّل صوتي"; talk.disabled = mode === "tape"; tape.disabled = mode === "talk";
    clip.innerHTML = ""; if (x.sec && mode !== "tape") clip.append(playButton(n, x));
  };
  const finishTape = async () => {
    const s = stop; if (!s) return; stop = null; const r = await s(); mode = "";
    if (r.blob.size){ await setMeta(voiceKey(n.key, x.id), r.blob); x.sec = Math.max(1, r.sec); await commit(); say.textContent = "حُفظ التسجيل."; }
    if (meta.draftVoice) await dropMeta("draftVoice"); look();
  };
  const talk = btn("btn primary", "", () => {
    if (mode === "talk"){ stop(); return; }
    if (!Recognition){ say.textContent = SPEECH_SAYS["service-not-allowed"]; return; }
    stopPlayer(); mode = "talk"; say.textContent = "تكلّم، وتوقف متى شئت."; look(); stop = dictate(ta, problem => { mode = ""; stop = null; look(); draft(); say.textContent = problem || (ta.value.trim() ? "عدّل النص إن شئت، ثم احفظ." : ""); });
  });
  const tape = btn("btn", "", async () => {
    if (mode === "tape"){ await finishTape(); return; }
    stopPlayer(); mode = "tape"; look();
    try { const s = await recordVoice(t => say.textContent = "يسجّل " + clock(t) + " من " + clock(VOICE_MAX), () => finishTape(), r => setMeta("draftVoice", {key: n.key, note: {...x, text: ta.value}, ...r}).catch(() => {})); if (closed){ await s(); return; } stop = s; }
    catch(e){ mode = ""; look(); say.textContent = e && e.name === "NotAllowedError" ? SPEECH_SAYS["not-allowed"] : "تعذّر التسجيل على هذا الجهاز."; }
  });
  // closing never loses what was said
  layers[layers.length - 1].onClose = async () => { stopPlayer(); if (mode === "tape") await finishTape(); else if (mode === "talk" && stop) await stop(); await commit(); closed = true; if (after) after(); };
  const acts = el("div", "acts"); acts.append(talk, tape); f.append(row, acts, say, ta, clip); look();
  const end = el("div", "acts"); end.appendChild(btn("btn primary", "حفظ", () => back()));
  if (note){ const del = btn("btn danger", "حذف", async () => { if (!del.dataset.sure){ del.dataset.sure = 1; del.textContent = "تأكيد الحذف"; return; } gone = true; await dropNote(n, x); back(); toast("حُذفت الملاحظة"); }); end.appendChild(del); }
  f.appendChild(end);
}
// a recording cut short by the phone closing the app
async function rescueVoice(){
  const d = await bigMeta("draftVoice"); if (!d || !d.blob) return; const n = find(d.key);
  if (n && !n.deleted){ await setMeta(voiceKey(n.key, d.note.id), d.blob); await keepNote(n, {...d.note, sec: Math.max(1, d.sec)}); toast("استرجعت تسجيلا لم يكتمل في «" + n.title + "»"); }
  await dropMeta("draftVoice");
}

/* ---------- on the novel's page ---------- */
let allNotes = null; // the novel whose notes are all shown
function notesPanel(n){
  const list = liveNotes(n), p = panel(list.length ? "ملاحظاتي (" + list.length + ")" : "ملاحظاتي", "+ ملاحظة", () => noteSheet(n));
  if (!list.length) p.appendChild(el("p", "small", "على فصل بعينه أو على الرواية كلها، كتابة أو صوتا."));
  const shown = allNotes === n.key ? list : list.slice(0, NOTES_SHOWN); shown.forEach(x => p.appendChild(noteView(n, x, true)));
  if (shown.length < list.length) p.appendChild(btn("link", "كل الملاحظات (" + list.length + ")", () => { allNotes = n.key; drawDetail(); }));
  const c = catFor(n);
  if (c && !c.full){
    const s = document.createElement("select");
    [[0, "بلا تنبيه"], [10, "10 فصول"], [30, "30 فصلًا"], [50, "50 فصلًا"], [100, "100 فصل"]].forEach(([v, l]) => { const o = el("option", "", l); o.value = v; s.appendChild(o); });
    s.value = n.alertEvery || 0; s.onchange = async () => { n.alertEvery = +s.value; await save(n, false); };
    const l = el("label", "sort"); l.append(el("span", "", "ذكّرني بها حين تتراكم"), s); p.appendChild(l);
  }
  return p;
}

/* ---------- «أرجع لها»: everything marked, across the library ---------- */
const toSee = () => visible().flatMap(n => liveNotes(n).filter(x => x.see === 1).map(x => [n, x])).sort((a, b) => b[1].id - a[1].id);
function seeSheet(){
  const f = sheet("أرجع لها"), box = el("div", "f-body"); f.appendChild(box); layers[layers.length - 1].onClose = stopPlayer;
  const paint = () => {
    box.innerHTML = ""; const list = toSee(); if (!list.length) box.appendChild(el("p", "sub", "لا شيء ينتظرك هنا. علّم أي ملاحظة بـ«🔖 أرجع لها لاحقا» فتظهر."));
    list.forEach(([n, x]) => { const w = el("section", "recall on"), t = btn("open", "", () => { back(); setTimeout(() => detail(n.key), 80); }), h = el("h3", "title", n.title); h.dir = "auto"; t.appendChild(h); w.append(t, noteView(n, x, true, paint)); box.appendChild(w); });
  };
  paint();
}

/* ---------- finding a novel by what you wrote ---------- */
// one spelling for searching: no vowel marks, one alef, ta marbuta as ha
const plainAr = t => String(t || "").toLowerCase().replace(/[\u064B-\u0652\u0670\u0640]/g, "").replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/ؤ/g, "و").replace(/ئ/g, "ي");
const wordsOf = q => plainAr(q).split(/\s+/).filter(Boolean);
const hasWords = (text, words) => { const t = plainAr(text); return words.every(w => t.includes(w)); };
// the note to show on a card: the one the search found, or the latest when you have been away two weeks
function cardNote(n){
  const list = liveNotes(n).filter(x => x.text); if (!list.length) return null;
  const words = wordsOf(view.q); if (words.length) return list.find(x => hasWords(x.text, words)) || null;
  return n.lastReadAt && Date.now() - n.lastReadAt > 14 * 86400000 ? list[0] : null;
}

/* ---------- the reminder ---------- */
function alertNotices(w){
  // counted from where you are, or from the last chapter you were told about, whichever is later
  const told = meta.alertSeen || {}, piled = n => { const c = catFor(n); return c ? c.latest - Math.max(Number(n.chapter) || 0, told[n.key] || 0) : 0; };
  const list = visible().filter(n => n.alertEvery > 0 && ["reading", "paused", "planned"].includes(n.status) && piled(n) >= n.alertEvery);
  if (!list.length) return;
  const first = list[0], seenNow = () => setMeta("alertSeen", {...told, ...Object.fromEntries(list.map(n => [n.key, catFor(n).latest]))});
  const box = notice(list.length === 1 ? "تراكمت " + leftChapters(first) + " فصلًا في «" + iso(first.title) + "»" : "تراكم ما طلبته من الفصول في " + list.length + " روايات، منها «" + iso(first.title) + "»",
    list.length === 1 ? "ارجع إليها" : "اعرضها", async () => { await seenNow(); render(); remindSheet(list); }, async () => { await seenNow(); render(); });
  const last = liveNotes(first).find(x => x.text);
  if (list.length === 1 && last){ const p = el("p", "recall-text short", last.text); p.dir = "auto"; box.insertBefore(p, box.lastChild); }
  w.appendChild(box);
}
function remindSheet(list){
  const f = sheet("حان وقت الرجوع");
  layers[layers.length - 1].onClose = stopPlayer;
  list.forEach(n => {
    const b = el("div", "recall on"); const t = el("p", "title", n.title); t.dir = "auto";
    b.append(t, el("p", "small", "وصلت إلى الفصل " + (Number(n.chapter) || 0) + "، وتراكم بعده " + leftChapters(n)), ...liveNotes(n).slice(0, 3).map(x => noteView(n, x)));
    const a = el("div", "acts"), url = readLink(n);
    if (url){ const l = el("a", "btn primary", "أكمل القراءة"); l.href = url; l.target = "_blank"; l.rel = "noopener"; a.appendChild(readingLink(l, n)); }
    a.appendChild(btn("btn", "صفحتها", () => { back(); setTimeout(() => detail(n.key), 80); })); b.appendChild(a); f.appendChild(b);
  });
}

/* ---------- recordings travel in the sync file and the backup ---------- */
async function exportVoices(){
  const out = {}; for (const n of lib()) for (const x of liveNotes(n)){ const k = voiceKey(n.key, x.id); if (x.sec && meta[k]) out[k] = await blobToDataURL(meta[k]); }
  return out;
}
async function importVoices(plan, voices){
  if (!voices || typeof voices !== "object") return;
  for (const e of plan.list) for (const x of liveNotes(e.rec)){
    const data = voices[voiceKey(e.incoming.key, x.id)], k = voiceKey(e.rec.key, x.id);
    const mine = e.before && liveNotes(e.before).find(y => y.id === x.id); // recorded again on the other device: the newer one wins
    if (!x.sec || meta[k] && !(mine && x.u > mine.u) || typeof data !== "string" || !/^data:audio\//.test(data)) continue;
    try { await setMeta(k, await (await fetch(data)).blob()); } catch(err) { /* that recording only */ }
  }
}
