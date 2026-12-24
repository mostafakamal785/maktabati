"use strict";
/* A note to yourself for coming back to a novel after its chapters pile up: speak and it is typed, or keep the
   recording itself. Text sits on the novel (recap, recapAt); recordings are blobs in meta under voice:<key>:<time>,
   listed on the novel as voices [{t, sec, ch}]. Everything is saved the moment you stop or close the sheet. */

const VOICE_MAX = 180, VOICES_MAX = 8; // seconds in one recording, recordings per novel
const voiceKey = (k, t) => "voice:" + k + ":" + t;
const hasRecall = n => !!(n.recap || (n.voices || []).length);
const clock = s => Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
const recallWhen = (ch, t) => "عند الفصل " + ch + " · " + ago(t);

/* ---------- speech to text ---------- */
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const SPEECH_SAYS = {"not-allowed": "اسمح للموقع باستعمال الميكروفون ثم أعد المحاولة.", "service-not-allowed": "الكتابة الصوتية غير متاحة في هذا المتصفح. استعمل التسجيل.",
  "network": "الكتابة الصوتية تحتاج إنترنت. استعمل التسجيل، فهو يعمل بلا إنترنت.", "audio-capture": "لم أجد ميكروفونًا.", "language-not-supported": "العربية غير متاحة للكتابة الصوتية هنا. استعمل التسجيل."};
// types into ta until stopped; short sessions one after another, because long ones repeat words on Android
function dictate(ta, ended, Engine = Recognition){
  let on = true, base = ta.value.trim(), quiet = 0, rec = null, problem = "", done, finished = new Promise(r => done = r);
  const over = () => { ta.readOnly = false; done(); ended(problem); };
  const start = () => {
    let heard = ""; rec = new Engine();
    rec.lang = /^ar/i.test(navigator.language) ? navigator.language : "ar-EG"; rec.interimResults = true; rec.continuous = false;
    rec.onresult = e => { heard = [...e.results].map(r => r[0].transcript.trim()).join(" ").trim(); ta.value = [base, heard].filter(Boolean).join(" "); ta.scrollTop = ta.scrollHeight; };
    rec.onerror = e => { if (e.error !== "no-speech" && e.error !== "aborted"){ on = false; problem = SPEECH_SAYS[e.error] || "توقفت الكتابة الصوتية، حاول مرة أخرى."; } };
    rec.onend = () => { if (heard){ base = ta.value.trim(); quiet = 0; } else quiet++; if (on && quiet < 3) try { start(); return; } catch(e) {} over(); };
    rec.start();
  };
  ta.readOnly = true;
  try { start(); } catch(e){ problem = "تعذّر تشغيل الكتابة الصوتية."; over(); }
  return () => { on = false; try { rec.stop(); } catch(e) {} return Promise.race([finished, new Promise(r => setTimeout(r, 1500))]); };
}

/* ---------- recording ---------- */
async function recordVoice(tick, full){
  const stream = await navigator.mediaDevices.getUserMedia({audio: true});
  const type = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"].find(t => MediaRecorder.isTypeSupported(t));
  let rec;
  try { rec = new MediaRecorder(stream, {...(type ? {mimeType: type} : {}), audioBitsPerSecond: 24000}); } catch(e){ stream.getTracks().forEach(t => t.stop()); throw e; }
  const parts = [], t0 = Date.now(), sec = () => (Date.now() - t0) / 1000; let length = 0;
  rec.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
  const result = new Promise(res => rec.onstop = () => { clearInterval(timer); stream.getTracks().forEach(t => t.stop()); res({blob: new Blob(parts, {type: rec.mimeType || type || "audio/webm"}), sec: Math.round(length || sec())}); });
  const timer = setInterval(() => { tick(sec()); if (sec() >= VOICE_MAX) full(); }, 250);
  rec.start(1000);
  return () => { if (rec.state !== "inactive"){ length = sec(); rec.stop(); } return result; };
}
async function addVoice(n, {blob, sec}){
  if (!blob.size) return;
  const t = Date.now(); await setMeta(voiceKey(n.key, t), blob);
  const list = [...(n.voices || []), {t, sec, ch: Number(n.chapter) || 0}], extra = list.splice(0, Math.max(0, list.length - VOICES_MAX));
  n.voices = list; await save(n, false);
  for (const v of extra) await dropBlob(n.key, v.t);
}
async function dropBlob(k, t){ delete meta[voiceKey(k, t)]; await idb("meta", "readwrite", s => s.delete(voiceKey(k, t))); }
async function removeVoice(n, v){ n.voices = (n.voices || []).filter(x => x.t !== v.t); await save(n, false); await dropBlob(n.key, v.t); }

let player = null; // one recording plays at a time
function stopPlayer(){ if (!player) return; player.audio.pause(); URL.revokeObjectURL(player.audio.src); player.button.textContent = player.label; player = null; }
function voiceRow(n, v, removed){
  const row = el("div", "voice"), blob = meta[voiceKey(n.key, v.t)], label = "▶ " + clock(v.sec);
  const play = btn("btn", label, () => {
    if (player && player.button === play){ stopPlayer(); return; }
    stopPlayer(); const audio = new Audio(URL.createObjectURL(blob)); player = {audio, button: play, label}; play.textContent = "■ إيقاف";
    audio.onended = stopPlayer; audio.play().catch(() => { stopPlayer(); toast("تعذّر تشغيل التسجيل"); });
  }, "استمع إلى التسجيل"); play.disabled = !blob;
  row.append(play, el("span", "small", blob ? recallWhen(v.ch, v.t) : "التسجيل في جهازك الآخر"));
  if (removed){ const x = btn("btn danger", "حذف", async () => { if (!x.dataset.sure){ x.dataset.sure = 1; x.textContent = "تأكيد"; return; } stopPlayer(); await removeVoice(n, v); removed(); }); row.appendChild(x); }
  return row;
}
// the note as you left it: text, when, and the recordings
function recallView(n, removed){
  const w = el("div", "recall-view");
  if (n.recap){ const p = el("p", "recall-text", n.recap); p.dir = "auto"; w.appendChild(p); if (n.recapAt) w.appendChild(el("p", "small", recallWhen(n.recapAt.ch, n.recapAt.t))); }
  (n.voices || []).slice().reverse().forEach(v => w.appendChild(voiceRow(n, v, removed)));
  return w;
}

/* ---------- the sheet ---------- */
function recallSheet(n){
  n = find(n.key) || n;
  const f = sheet("أين وصلت؟"); f.appendChild(el("p", "sub", iso(n.title) + " · الفصل " + (Number(n.chapter) || 0)));
  let stop = null, mode = "";
  const ta = document.createElement("textarea"); ta.rows = 4; ta.dir = "auto"; ta.value = n.recap || ""; ta.placeholder = "ما حدث، وأسماء الشخصيات، ولماذا توقفت"; ta.setAttribute("aria-label", "التذكرة");
  const say = el("p", "small"); say.setAttribute("aria-live", "polite");
  const clips = el("div", "recall-view");
  const paint = () => { clips.innerHTML = ""; (n.voices || []).slice().reverse().forEach(v => clips.appendChild(voiceRow(n, v, paint))); };
  const keepText = async () => { const v = ta.value.trim(); if (v === (n.recap || "")) return false; n.recap = v; n.recapAt = v ? {ch: Number(n.chapter) || 0, t: Date.now()} : null; await save(n, false); return true; };
  const look = () => { talk.textContent = mode === "talk" ? "■ توقف" : "🎤 تكلّم وأنا أكتب"; tape.textContent = mode === "tape" ? "■ احفظ التسجيل" : "⏺ سجّل صوتي"; talk.disabled = mode === "tape"; tape.disabled = mode === "talk"; };
  const finishTalk = async problem => { mode = ""; stop = null; look(); say.textContent = problem || ""; if (await keepText()) say.textContent = "حُفظت التذكرة."; };
  const finishTape = async () => { const s = stop; if (!s) return; stop = null; const r = await s(); mode = ""; look(); await addVoice(n, r); say.textContent = "حُفظ التسجيل."; paint(); };
  const talk = btn("btn primary", "", () => {
    if (mode === "talk"){ stop(); return; }
    if (!Recognition){ say.textContent = SPEECH_SAYS["service-not-allowed"]; return; }
    stopPlayer(); mode = "talk"; say.textContent = "تكلّم، وتوقف متى شئت."; look(); stop = dictate(ta, finishTalk);
  });
  const tape = btn("btn", "", async () => {
    if (mode === "tape"){ await finishTape(); return; }
    stopPlayer(); mode = "tape"; look();
    try { const s = await recordVoice(x => say.textContent = "يسجّل " + clock(x) + " من " + clock(VOICE_MAX), () => finishTape()); if (closed){ await s(); return; } stop = s; }
    catch(e){ mode = ""; look(); say.textContent = e && e.name === "NotAllowedError" ? SPEECH_SAYS["not-allowed"] : "تعذّر التسجيل على هذا الجهاز."; }
  });
  let closed = false;
  // closing never loses what was said
  layers[layers.length - 1].onClose = async () => { closed = true; stopPlayer(); if (mode === "tape") await finishTape(); else { if (mode === "talk" && stop) await stop(); await keepText(); } };
  const acts = el("div", "acts"); acts.append(talk, tape); f.append(acts, say, ta, clips); look(); paint();
  const c = catFor(n);
  if (c && !c.full){
    const s = document.createElement("select");
    [[0, "بلا تنبيه"], [10, "10 فصول"], [30, "30 فصلًا"], [50, "50 فصلًا"], [100, "100 فصل"]].forEach(([v, l]) => { const o = el("option", "", l); o.value = v; s.appendChild(o); });
    s.value = n.alertEvery || 0; s.onchange = async () => { n.alertEvery = +s.value; await save(n, false); };
    const l = el("label", "sort"); l.append(el("span", "", "ذكّرني بها حين تتراكم"), s); f.appendChild(l);
  }
  f.appendChild(btn("btn", "تم", () => back()));
}
// on the novel's page
function recallBox(n){
  const w = el("div", "recall" + (hasRecall(n) ? " on" : ""));
  if (hasRecall(n)) w.append(el("p", "h3", "تذكرتي"), recallView(n));
  w.appendChild(btn("btn", hasRecall(n) ? "🎤 أضف أو عدّل" : "🎤 احك أين وصلت", () => recallSheet(n)));
  if (n.alertEvery > 0) w.appendChild(el("p", "small", "أذكّرك حين تتراكم " + n.alertEvery + (n.alertEvery <= 10 ? " فصول." : " فصلًا.")));
  return w;
}

/* ---------- the reminder ---------- */
function alertNotices(w){
  const due = lib().filter(n => n.alertEvery > 0 && leftChapters(n) >= n.alertEvery);
  if (!due.length) return;
  const sig = due.map(n => n.key + ":" + Math.floor(leftChapters(n) / n.alertEvery)).sort().join("|");
  if (meta.alertSig === sig) return;
  // the ones that reached a new mark since you last looked come first
  const seen = new Set((meta.alertSig || "").split("|")), isNew = n => !seen.has(n.key + ":" + Math.floor(leftChapters(n) / n.alertEvery));
  const list = due.filter(isNew); if (!list.length) return;
  const first = list[0], seenNow = () => setMeta("alertSig", sig);
  const box = notice(list.length === 1 ? "تراكمت " + leftChapters(first) + " فصلًا في «" + iso(first.title) + "»" : "تراكم ما طلبته من الفصول في " + list.length + " روايات، منها «" + iso(first.title) + "»",
    list.length === 1 ? "ارجع إليها" : "اعرضها", async () => { await seenNow(); render(); remindSheet(list); }, async () => { await seenNow(); render(); });
  if (list.length === 1 && first.recap){ const p = el("p", "recall-text short", first.recap); p.dir = "auto"; box.insertBefore(p, box.lastChild); }
  w.appendChild(box);
}
function remindSheet(list){
  const f = sheet("حان وقت الرجوع");
  layers[layers.length - 1].onClose = stopPlayer;
  list.forEach(n => {
    const b = el("div", "recall on"); const t = el("p", "title", n.title); t.dir = "auto";
    b.append(t, el("p", "small", "وصلت إلى الفصل " + (Number(n.chapter) || 0) + "، وتراكم بعده " + leftChapters(n)), recallView(n));
    const a = el("div", "acts"), url = readLink(n);
    if (url){ const l = el("a", "btn primary", "أكمل القراءة"); l.href = url; l.target = "_blank"; l.rel = "noopener"; a.appendChild(readingLink(l, n)); }
    a.appendChild(btn("btn", "صفحتها", () => { back(); setTimeout(() => detail(n.key), 80); })); b.appendChild(a); f.appendChild(b);
  });
}

/* ---------- recordings travel in the sync file and the backup ---------- */
async function exportVoices(){
  const out = {}; for (const n of lib()) for (const v of n.voices || []){ const k = voiceKey(n.key, v.t); if (meta[k]) out[k] = await blobToDataURL(meta[k]); }
  return out;
}
async function importVoices(plan, voices){
  if (!voices || typeof voices !== "object") return;
  for (const e of plan.list) for (const v of e.rec.voices || []){
    const data = voices[voiceKey(e.incoming.key, v.t)], k = voiceKey(e.rec.key, v.t);
    if (meta[k] || typeof data !== "string" || !/^data:audio\//.test(data)) continue;
    try { await setMeta(k, await (await fetch(data)).blob()); } catch(err) { /* that recording only */ }
  }
}
