"use strict";
/* Looking after the library: is a novel still being written, what piled up in the ones you put aside, going through the
   planned ones a few at a time, what the app has understood of your taste, and joining a novel saved twice. */

/* ---------- is it still being written? (catalog/pace.json) ---------- */
let PACE = null;
const IDLE = 45; // days without a chapter before we say so
// {idle: days since the last new chapter, month: chapters a month lately, least: nothing since we began counting}; null for finished novels and while unknown
function paceOf(it){
  if (!PACE || !it || it.full || !it.latest || it.unranked && !PACE.items[it.slug]) return null;
  const gone = Math.max(0, Math.floor(Date.now() / 86400000) - PACE.day), v = PACE.items[it.slug];
  if (!v) return {idle: PACE.day - PACE.since + gone, month: 0, least: true};
  const days = 28 + PACE.day % 7 + 1, sum = v.slice(1).reduce((a, b) => a + b, 0); return {idle: PACE.day - v[0] + gone, month: Math.round(sum * 30 / days), least: false};
}
// only while the record itself is fresh: an old copy on this phone must not call every novel abandoned
const paceFresh = () => PACE && Date.now() / 86400000 - PACE.day < 10;
const stalled = it => { const p = paceFresh() && paceOf(it); return !!p && p.idle >= IDLE; };
// 1 فصل، 2 فصلين، 3 فصول، 11 فصلا، 100 فصل
const chaptersText = n => n === 1 ? "فصل واحد" : n === 2 ? "فصلين" : n + (n % 100 >= 3 && n % 100 <= 10 ? " فصول" : n % 100 >= 11 ? " فصلا" : " فصل");
const daysText = d => d >= 60 ? (d >= 90 ? Math.floor(d / 30) + " أشهر" : "شهرين") : d + " يوما";
function paceText(it){
  const p = paceFresh() && paceOf(it); if (!p) return "";
  if (p.idle >= IDLE) return "⏸ لم ينزل فصل منذ " + (p.least ? "أكثر من " : "") + daysText(p.idle);
  return p.month ? "نشطة، نحو " + chaptersText(p.month) + " في الشهر" : "";
}

/* ---------- planned novels, five at a time ---------- */
const TRIAGE_SIZE = 5, TRIAGE_REST = 60 * 86400000;
// not looked at in the last two months; the ones that suit you least come first, they are the easiest to settle
function triageList(){
  const seen = meta.triaged || {}, taste = learnTaste();
  return visible().filter(n => n.status === "planned" && !n.queue && Date.now() - (seen[n.key] || 0) > TRIAGE_REST).map(n => [n, taste ? fit(n, taste).score : n.updatedAt || 0]).sort((a, b) => a[1] - b[1]).map(x => x[0]);
}
function triageSheet(){
  const f = sheet("راجع المؤجلة"), body = el("div", "f-body"); f.appendChild(body); let batch = triageList().slice(0, TRIAGE_SIZE), i = 0;
  const count = {reading: 0, keep: 0, ignored: 0, no: 0};
  const settled = async (n, k) => { count[k]++; await setMeta("triaged", {...meta.triaged, [n.key]: Date.now()}); i++; paint(); f.parentNode.scrollTop = 0; };
  const move = async (n, k) => { const was = n.status; n.status = k; await save(n); await settled(n, k); toast("صارت «" + STATUS[k] + "»", "تراجع", async () => { n.status = was; await save(n); const t = {...meta.triaged}; delete t[n.key]; await setMeta("triaged", t); }); };
  const paint = () => {
    body.innerHTML = ""; const n = batch[i], rest = triageList().length;
    if (!n){
      const done = [[count.reading, "بدأتها"], [count.keep, "أبقيتها"], [count.ignored, "تجاهلتها"], [count.no, "لم تعجبك"]].filter(x => x[0]).map(x => x[1] + " " + x[0]).join(" · ");
      body.append(el("p", "sub", !batch.length ? "راجعت كل مؤجلاتك. يعود ما أبقيته بعد شهرين." : "انتهت الخمس. " + done), el("p", "small", rest ? "بقي " + rest + " في المؤجلة." : ""));
      const a = el("div", "acts"); if (rest) a.appendChild(btn("btn primary", "خمس أخرى", () => { batch = triageList().slice(0, TRIAGE_SIZE); i = 0; Object.keys(count).forEach(k => count[k] = 0); paint(); })); a.appendChild(btn("btn", "يكفي الآن", () => back())); body.appendChild(a); return;
    }
    const head = el("div", "why-head"), t = el("h3", "title", n.title), kol = arFor(n), ar = n.titleAr || (kol ? kol[1] : ""), c = catFor(n); t.dir = "auto";
    const txt = el("div", "rank-body"); txt.append(el("span", "small", (i + 1) + " من " + batch.length), t); if (ar) txt.appendChild(el("p", "ar-name", ar));
    const taste = learnTaste(), m = taste && fit(n, taste); if (m){ m.good.forEach(e => txt.appendChild(el("p", "small why", "✓ " + e.label))); m.bad.forEach(e => txt.appendChild(el("p", "small why-not", "لكن " + e.label))); }
    const p = paceText(c); if (p) txt.appendChild(el("p", "small", p)); if (c && !suitsNovel(n)) txt.appendChild(el("p", "small why-not", "خارج شروطك: " + (unwanted(c.slug) ? "من الأنواع التي لا تحبها" : "أقصر من " + wants().min + " فصل")));
    const cv = coverNode(n), big = c ? npCoverBig(c.slug) : coverUrls.get(n.key) || n.coverUrl; if (big) cv.onclick = () => zoomCover(big); head.append(cv, txt);
    const about = remindBlock(n); body.append(head, about); about.fill();
    const g = el("div", "menu-grid"); g.append(btn("btn primary", "أبقها", () => settled(n, "keep")), btn("btn", "ابدأ قراءتها", () => move(n, "reading")), btn("btn", "تجاهلها", () => move(n, "ignored")), btn("btn", "👎 لا تعجبني", async () => { await block(n); await settled(n, "no"); }));
    const foot = el("div", "sheet-foot tri"); foot.appendChild(g); body.appendChild(foot);
  };
  paint();
}

/* ---------- what the app has understood of your taste, and putting it right ---------- */
function tasteSheet(){
  const f = sheet("ذوقي"), body = el("div", "f-body"); f.appendChild(body);
  const set = async (k, v) => { const fix = {...meta.tasteFix}; if (v === null) delete fix[k]; else fix[k] = v; await setMeta("tasteFix", fix); homePick = null; paint(); };
  const paint = () => {
    body.innerHTML = ""; const raw = learnTaste(true), fix = meta.tasteFix || {};
    if (!raw){ body.append(el("p", "sub", "أحتاج روايات أكثر أكملتها أو تركتها حتى أعرف ذوقك."), btn("btn primary", "تم", () => back())); return; }
    body.appendChild(el("p", "small", "استنتجته مما تابعته وما تركته، وعليه تُبنى الاقتراحات. اضغط على ما ليس صحيحا."));
    const label = k => { const t = k.slice(2); return k[0] === "g" ? genreLabel(CAT.genres.find(g => g.toLowerCase() === t) || t) : k[0] === "t" ? tagLabel(t) : k[0] === "c" ? SHELF[t] : t === "m" ? "بطل" : "بطلة"; };
    const seen = new Set(), all = [...raw].filter(([k]) => !(k in fix)).sort((a, b) => Math.abs(b[1].w) - Math.abs(a[1].w)).filter(([k]) => { const l = label(k); return !seen.has(l) && seen.add(l); });
    const part = (title, list, line) => { if (!list.length) return; body.appendChild(el("p", "section-title", title)); const box = el("div", "list-opt"); list.forEach(([k, e]) => { const r = el("div", "h-row"), i = el("div", "h-info"); i.append(el("span", "h-title", label(k)), el("span", "small", line(e))); r.append(i, btn("btn", "ليس صحيحا", () => fixSheet(k))); box.appendChild(r); }); body.appendChild(box); };
    part("يجذبك", all.filter(x => x[1].w > 0.12).slice(0, 8), e => "تابعت " + e.kept + " من " + e.n);
    part("يبعدك", all.filter(x => x[1].w < -0.12).slice(0, 8), e => "تركت " + (e.n - e.kept) + " من " + e.n);
    const mine = Object.keys(fix); if (mine.length){ body.appendChild(el("p", "section-title", "صححته أنت")); const box = el("div", "list-opt"); mine.forEach(k => { const r = el("div", "h-row"), i = el("div", "h-info"); i.append(el("span", "h-title", label(k)), el("span", "small", fix[k] > 0 ? "أحبه" : fix[k] < 0 ? "لا أحبه" : "لا يهمني")); r.append(i, btn("btn", "ألغِ", () => set(k, null))); box.appendChild(r); }); body.appendChild(box); }
    const a = el("div", "acts"); a.append(btn("btn primary", "تم", () => back()), btn("btn", "ما لا أقترحه عليك", () => { back(); setTimeout(wantsSheet, 80); })); body.appendChild(a);
  };
  const fixSheet = k => { const s = sheet("ما رأيك في هذا؟"), a = el("div", "acts"), pick = v => async () => { back(); await new Promise(r => setTimeout(r, 80)); await set(k, v); }; a.append(btn("btn", "أحبه", pick(1)), btn("btn", "لا أحبه", pick(-1)), btn("btn", "لا يهمني", pick(0))); s.append(el("p", "small", "يسري على كل الاقتراحات، وتستطيع إلغاءه."), a); };
  paint();
}

/* ---------- one novel saved twice ---------- */
const pairId = (a, b) => [a.key, b.key].sort().join("|");
function twins(){
  const L = lib().filter(n => !n.blocked), out = [], no = new Set(meta.notTwins || []), by = new Map(), names = n => [n.title, n.altTitle, n.titleAr].filter(Boolean).map(KEY).filter(k => k.length >= 5);
  const add = (a, b, why) => { if (a !== b && !no.has(pairId(a, b)) && !out.some(x => pairId(x[0], x[1]) === pairId(a, b))) out.push([a, b, why]); };
  L.forEach(n => { const c = catFor(n); [...(c ? ["@" + c.slug] : []), ...names(n)].forEach(k => { const was = by.get(k); if (was) add(was, n, k[0] === "@" ? "الرواية نفسها في الفهرس" : "الاسم نفسه"); else by.set(k, n); }); });
  // nearly the same name, when no two different catalog novels stand behind them
  const K = L.map(n => [n, KEY(n.title), titleNumbers(n.title), catFor(n)]).filter(x => x[1].length >= 10);
  for (let i = 0; i < K.length; i++) for (let j = i + 1; j < K.length; j++){ const a = K[i], b = K[j]; if (Math.abs(a[1].length - b[1].length) > 4 || a[2] !== b[2] || a[3] && b[3] && a[3] !== b[3]) continue; if (similar(a[1], b[1]) >= 0.9) add(a[0], b[0], "اسمان متقاربان"); }
  return out;
}
// everything of b goes into a: the further chapter, both sets of notes and lists, and what a was missing
async function joinNovels(a, b){
  const before = [copy(a), copy(b)], ahead = (Number(b.chapter) || 0) > (Number(a.chapter) || 0), now = Date.now();
  const fill = (k, v) => { if (emptyValue(a[k]) && !emptyValue(v)) a[k] = v; };
  if (ahead){ a.chapter = b.chapter; a.lastChapterUrl = b.lastChapterUrl || a.lastChapterUrl; a.lastReadAt = Math.max(a.lastReadAt || 0, b.lastReadAt || 0); if (a.status === "planned") a.status = b.status; }
  ["altTitle", "url", "total", "rating", "titleAr", "desc", "descAr", "author", "source", "coverUrl", "catSlug", "alertEvery", "why", "seenLatest"].forEach(k => fill(k, b[k]));
  if (b.note && b.note !== a.note) a.note = a.note ? a.note + "\n" + b.note : b.note; if (a.altTitle !== b.title && a.title !== b.title) fill("altTitle", b.title);
  a.genres = [...new Set([...(a.genres || []), ...(b.genres || [])])]; a.shelves = [...new Set([...(a.shelves || []), ...(b.shelves || [])])]; a.links = [...new Set([...(a.links || []), ...(b.links || [])])];
  if (b.notes || a.notes) a.notes = joinNotes(a.notes, b.notes);
  for (const x of liveNotes(b)){ const v = x.sec && meta[voiceKey(b.key, x.id)]; if (v && !meta[voiceKey(a.key, x.id)]) await setMeta(voiceKey(a.key, x.id), v); }
  const cover = !coverUrls.has(a.key) && await idb("covers", "readonly", s => s.get(b.key)); if (cover){ await putCover(a.key, cover); coverUrls.set(a.key, URL.createObjectURL(cover)); }
  a.updatedAt = b.updatedAt = now; b.deleted = true; await putNovels([a, b]); render();
  return async () => { const keep = (n, was) => { Object.keys(n).forEach(k => { if (!(k in was) && k !== "at") n[k] = null; }); Object.keys(was).forEach(k => { if (k !== "at") n[k] = was[k]; }); }; keep(a, before[0]); keep(b, before[1]); b.deleted = false; await putNovels([a, b]); render(); };
}
function twinsSheet(){
  const f = sheet("روايات قد تكون مكررة"), body = el("div", "f-body"); f.appendChild(body);
  const paint = () => {
    body.innerHTML = ""; const list = twins();
    if (!list.length){ body.append(el("p", "sub", "لا روايات مكررة في مكتبتك."), btn("btn primary", "تم", () => back())); return; }
    body.appendChild(el("p", "small", "عند الدمج يبقى الفصل الأعلى، وتُجمع الملاحظات والقوائم، وتختفي النسخة الثانية."));
    list.forEach(([x, y, why]) => {
      const [a, b] = (Number(y.chapter) || 0) > (Number(x.chapter) || 0) ? [y, x] : [x, y], p = el("section", "panel"); p.appendChild(el("p", "small", why));
      [a, b].forEach((n, i) => { const r = el("div", "pick-row"), o = el("div", "rank-body"), t = el("span", "rank-title", n.title); t.dir = "auto"; o.append(t, el("span", "small", [STATUS[n.status], "الفصل " + (n.chapter || 0), i ? "" : "تبقى"].filter(Boolean).join(" · "))); const cv = coverNode(n); cv.classList.add("mini"); r.append(cv, o); p.appendChild(r); });
      const acts = el("div", "acts"); acts.append(btn("btn primary", "ادمجهما", async () => { const undo = await joinNovels(a, b); paint(); toast("صارت رواية واحدة", "تراجع", async () => { await undo(); if (body.isConnected) paint(); }); }), btn("btn", "مختلفتان", async () => { await setMeta("notTwins", [...(meta.notTwins || []), pairId(a, b)]); paint(); }));
      p.appendChild(acts); body.appendChild(p);
    });
  };
  paint();
}
