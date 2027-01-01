"use strict";
/* «ماذا أقرأ بعدها؟»: orders the novels you already saved by what you kept reading and what you left.
   Everything is worked out on this device. Also: the header that steps aside while you scroll, and the
   warning when the reading site stops answering (catalog/site.json, checked daily by a GitHub Action). */

/* ---------- your taste ---------- */
// +1 kept, -1 left, null: says nothing yet
function verdict(n){
  const ch = Number(n.chapter) || 0, w = n.why;
  if (n.status === "ignored") return null; // put out of sight, neither liked nor disliked
  if (n.status === "dropped"){
    const kind = w && (w.bad.length || w.g.some(k => (REASON.get(k) || {}).bt || (REASON.get(k) || {}).whole)); // you named a kind of novel, not a fault of this one
    if (w && !kind && w.g.length) return w.g.every(x => NOT_TASTE.includes(x)) ? null : -0.3;
    return n.blocked || kind ? -1 : !ch ? -0.5 : ch < 100 ? -1 : -0.2; // never started: you only passed on it
  }
  if (n.rating > 0 && n.rating <= 2) return -0.7;
  const star = n.rating >= 4 ? 0.3 : 0;
  if (n.status === "done") return 1.6 + star; // read to the very end: the surest sign you loved it
  if (n.status === "reading") return 1 + star;
  if (n.status === "paused" && ch >= 20) return ch >= 100 ? 0.7 : 0.5; // put aside to come back to
  return star ? 1 : ch >= 100 ? 0.7 : ch >= 20 ? 0.2 : null;
}
// what a novel is made of; the label is what a reason shows
function itemTraits(c, genres = []){
  const out = new Map();
  genres.forEach(g => out.set("g:" + g.toLowerCase(), genreLabel(g))); if (!c) return out;
  c.genres.forEach(g => out.set("g:" + g.toLowerCase(), genreLabel(g)));
  tagsOf(c.slug).forEach(t => out.set("t:" + t, tagLabel(t)));
  const k = classOf(c.slug);
  if (k.cat && k.cat !== "x") out.set("c:" + k.cat, SHELF[k.cat]);
  if (k.lead !== "u") out.set("l:" + k.lead, k.lead === "m" ? "بطل" : "بطلة");
  return out;
}
const traits = n => itemTraits(catFor(n), n.genres || []);
function tasteFrom(list){
  const rows = list.map(n => { const t = traits(n), w = whyTraits(n.status === "dropped" ? n.why : null, t); [...w.bad, ...w.good].forEach(k => { if (!t.has(k)) t.set(k, traitLabel(k)); }); return {t, v: verdict(n), bad: w.bad, good: w.good}; }).filter(r => r.v !== null || r.good.size), taste = new Map();
  if (rows.length < 12) return null; // too little to learn from
  const judged = rows.filter(r => r.v !== null), mean = judged.length ? judged.reduce((s, r) => s + r.v, 0) / judged.length : 0;
  rows.forEach(({t, v, bad, good}) => t.forEach((label, k) => {
    // what you said you liked counts for it even in a novel you left; when you said what was wrong, only that counts against it
    const liked = good.has(k); if (!liked && (v === null || bad.size && !bad.has(k))) return;
    const x = liked ? 1.3 : bad.size ? -1.5 : v, e = taste.get(k) || {sum: 0, n: 0, kept: 0}; e.sum += x - mean; e.n++; if (x > 0) e.kept++; taste.set(k, e);
  }));
  taste.forEach((e, k) => { if (e.n < 3) taste.delete(k); else e.w = e.sum / (e.n + 4); });
  return taste;
}
// learnt once, and again only when the library or the catalog's tags change
let tasteMemo = {};
// raw: as learnt, before your corrections in «ذوقي» (1 liked, -1 disliked, 0 does not matter)
function learnTaste(raw){
  const fix = meta.tasteFix || {}, sig = librarySig() + ":" + JSON.stringify(fix) + lib().map(n => n.status[0] + (n.blocked ? "x" : "") + (n.rating || 0) + ((n.why || {}).t || "")).join("");
  if (tasteMemo.sig !== sig || tasteMemo.cat !== CAT || tasteMemo.tags !== TAGS || tasteMemo.cls !== CLASS || tasteMemo.pace !== PACE){
    const learnt = tasteFrom(lib()), taste = learnt && new Map(learnt);
    if (taste) Object.entries(fix).forEach(([k, v]) => { if (!v) taste.delete(k); else { const e = taste.get(k) || {sum: 0, n: 1, kept: v > 0 ? 1 : 0}; taste.set(k, {...e, w: v * 0.6, fixed: true}); } });
    tasteMemo = {sig, cat: CAT, tags: TAGS, cls: CLASS, pace: PACE, raw: learnt, taste, scores: new Map()};
  }
  return raw ? tasteMemo.raw : tasteMemo.taste;
}
// {score, good, bad}: the traits that pull it up and down, strongest first
function fitTraits(all, taste){
  const seen = new Set(), found = [];
  all.forEach((label, k) => { const e = taste.get(k); if (e) found.push({label, key: k, ...e}); });
  const score = found.length ? found.reduce((s, e) => s + e.w, 0) / Math.sqrt(found.length + 1) : 0;
  const pick = (list) => list.filter(e => !seen.has(e.label) && seen.add(e.label));
  return {score, good: pick(found.filter(e => e.w > 0.12 && (e.fixed || e.kept / e.n >= 0.5)).sort((a, b) => b.w - a.w)).slice(0, 2), bad: pick(found.filter(e => e.w < -0.12 && (e.fixed || e.kept / e.n < 0.5)).sort((a, b) => a.w - b.w)).slice(0, 1)};
}
const fit = (n, taste) => fitTraits(traits(n), taste);
// scores catalog novels against your taste, with a small push for the much-read; null while there is too little to go by
function tasteScorer(){
  const taste = learnTaste(); if (!taste) return null;
  const memo = tasteMemo.scores, size = Math.log(CAT.items.length + 1);
  return it => {
    let v = memo.get(it.slug); if (v !== undefined) return v;
    let s = 0, k = 0; itemTraits(it).forEach((l, key) => { const e = taste.get(key); if (e){ s += e.w; k++; } });
    v = (k ? s / Math.sqrt(k + 1) : -0.2) + 0.3 * (1 - Math.log(it.rank + 1) / size) - (stalled(it) ? 0.35 : 0); memo.set(it.slug, v); return v;
  };
}

/* ---------- the novels you left ---------- */
// what brings a half-forgotten novel back: how far you got and when, its length, its description, and your own notes
function remindBlock(n){
  const box = el("div", "f-body"), c = catFor(n), total = totalOf(n), kol = arFor(n), num = x => x.toLocaleString("ar");
  const line = parts => { const t = parts.filter(Boolean).join(" · "); if (t) box.appendChild(el("p", "sub", t)); };
  const left = (meta.history || []).filter(e => e.k === n.key && e.f === "status" && e.to === "dropped").pop();
  line([total ? num(total) + " فصل" : "عدد الفصول غير معروف", c ? (c.full ? "مكتملة" : "مستمرة") : "", n.chapter ? "وصلت إلى الفصل " + num(n.chapter) : ""]);
  line([left ? "تركتها " + ago(left.t) : n.lastReadAt ? "آخر قراءة " + ago(n.lastReadAt) : "", n.rating > 0 ? "تقييمك " + "★".repeat(n.rating) : "", n.author ? "المؤلف: " + n.author : ""]);
  const place = el("div", "f-body"); box.appendChild(place); let ar = true, open = false;
  const paint = () => {
    place.innerHTML = ""; const descAr = n.descAr || (kol ? kol[4] : "");
    if (!n.desc && !descAr){
      const none = b => { const t = c ? tagsOf(c.slug).map(tagLabel) : []; b.appendChild(el("p", "p-desc", t.length ? "تدور حول: " + t.join("، ") + "." : "لا يوجد وصف لهذه الرواية.")); };
      if (c) place.appendChild(descBlock(c.slug, none)); else none(place); return;
    }
    const inAr = descAr && (ar || !n.desc), p = el("p", "p-desc" + (open ? "" : " clamp tall"), inAr ? descAr : n.desc), row = el("div", "note-row"); p.dir = inAr ? "rtl" : "ltr"; place.append(p, row);
    if (!open && p.scrollHeight > p.clientHeight + 2) row.appendChild(btn("link", "اقرأ الوصف كاملا", () => { open = true; paint(); }));
    if (descAr && n.desc) row.appendChild(btn("link", inAr ? "الأصل الإنجليزي" : "بالعربية", () => { ar = !ar; paint(); }));
    if (!descAr){ const b = btn("btn", "ترجمة للعربية", async () => { b.disabled = true; b.textContent = "جارٍ الترجمة…"; await translate(n); ar = true; paint(); }); row.appendChild(b); }
  };
  const mine = [n.note, ...liveNotes(n).slice(0, 3).map(x => x.text && (x.ch ? "الفصل " + x.ch + ": " : "") + x.text)].filter(Boolean);
  if (mine.length){ box.appendChild(el("p", "section-title", "كتبت عنها")); mine.forEach(t => { const p = el("p", "recall-text", t); p.dir = "auto"; box.appendChild(p); }); }
  box.fill = paint; return box; // filled once it is on screen, so a long description can be measured
}
function whySheet(n){
  n = find(n.key) || n; const f = sheet(n.blocked ? "لماذا لم تعجبك؟" : "لماذا تركتها؟"); f.appendChild(el("p", "sub", iso(n.title))); whyChips(n, f); f.appendChild(btn("btn primary", "تم", () => back()));
}
const unexplained = () => lib().filter(n => n.status === "dropped" && vague(n.why));
// all the ones you left, one after another
function whyRound(){
  const queue = unexplained(), f = sheet("علّمني ذوقك"), body = el("div", "f-body"), total = queue.length; let i = 0; f.appendChild(body);
  const paint = () => {
    stopWhyMic(); body.innerHTML = ""; const n = queue[i];
    if (!n){ body.append(el("p", "sub", total ? "انتهت. تغيرت الاقتراحات بحسب ما اخترت." : "لا روايات متروكة بلا سبب."), btn("btn primary", "تم", () => back())); return; }
    const head = el("div", "why-head"), t = el("h3", "title", n.title), kol = arFor(n), titleAr = n.titleAr || (kol ? kol[1] : ""); t.dir = "auto";
    const big = catFor(n) ? npCoverBig(catFor(n).slug) : coverUrls.get(n.key) || n.coverUrl, cv = coverNode(n); if (big) cv.onclick = () => zoomCover(big);
    const txt = el("div", "rank-body"); txt.append(el("span", "small", (i + 1) + " من " + total), t); if (titleAr) txt.appendChild(el("p", "ar-name", titleAr)); head.append(cv, txt); body.appendChild(head);
    const about = remindBlock(n); body.appendChild(about); about.fill();
    // the box it belongs in, before asking why: one tap and on to the next
    const move = async k => { const was = n.status; if (k === was) return; n.status = k; await save(n); go(); toast("صارت «" + STATUS[k] + "»", "تراجع", async () => { n.status = was; await save(n); i = queue.indexOf(n); paint(); }); };
    const go = () => { if (n.why && !n.why.v){ n.why = {...n.why, v: 2}; save(n, false); } i++; paint(); f.parentNode.scrollTop = 0; }, place = el("div", "acts");
    place.append(btn("btn", "متوقفة، سأرجع لها", () => move("paused")), btn("btn", "متجاهلة", () => move("ignored")));
    body.append(el("p", "section-title", "هل تركتها فعلا؟ أو انقلها"), place);
    const next = btn("btn primary", "تخطّ", go); whyChips(n, body, () => next.textContent = n.why ? "التالية" : "تخطّ");
    const a = el("div", "acts");
    const hide = btn("btn", "", async () => { if (n.blocked) await unblock(n); else await block(n); mark(); }), mark = () => hide.textContent = n.blocked ? "محجوبة ✓" : "👎 لا تظهرها ثانية"; mark();
    a.append(next, hide, btn("btn", "يكفي الآن", () => back())); body.appendChild(a);
  };
  paint();
}

/* ---------- what is never suggested: novels too short for your pace, and themes you do not want ---------- */
let AVOID = null, LENGTHS = null; // avoid.json: slug -> letters; length.json: slug -> words in one of its chapters
const THEMES = [["b", "ياوي (BL)"], ["g", "يوري (GL)"], ["f", "فوتاناري"], ["t", "بطل يتحول إلى أنثى"]];
const wants = () => ({min: 300, avoid: "bgft", ...(meta.wants || {})});
const USUAL_WORDS = 1450; // the middle of the chapters measured
// the length in chapters of the usual size: 200 chapters of 2,900 words read like 400
function fullLength(slug, chapters){ const w = LENGTHS && LENGTHS.items[slug]; return w ? Math.round(chapters * Math.min(w, 5000) / USUAL_WORDS) : chapters; }
const longEnough = (slug, chapters) => Math.max(chapters, fullLength(slug, chapters)) >= wants().min;
const GENRE_MARK = {"yaoi": "b", "shounen ai": "b", "lgbt+": "b", "yuri": "g", "shoujo ai": "g", "gender bender": "t"};
function unwanted(slug){ const it = AVOID ? null : catBy.slug.get(slug), marks = AVOID ? AVOID.items[slug] || "" : it ? it.genres.map(g => GENRE_MARK[g.toLowerCase()] || "").join("") : "", no = wants().avoid; return [...marks].some(k => no.includes(k)); }
const suits = it => !unwanted(it.slug) && longEnough(it.slug, it.latest);
// a novel you saved: one the catalog does not know, or without a chapter count, is given the benefit of the doubt
function suitsNovel(n){ const c = catFor(n), total = totalOf(n); return !c || !unwanted(c.slug) && (!total || longEnough(c.slug, total)); }
function wantsLine(){ const w = wants(); return (w.min ? "من " + w.min + " فصل فأكثر" : "بأي طول") + (w.avoid ? "، وبلا " + w.avoid.length + (w.avoid.length > 2 ? " أنواع" : " نوع") + " لا تحبها" : "") + ". غيّر"; }
function wantsSheet(){
  const f = sheet("ما لا أقترحه عليك"), body = el("div", "f-body"); f.appendChild(body);
  const set = async change => { await setMeta("wants", {...wants(), ...change}); homePick = null; lastSimilar = {}; paint(); };
  const paint = () => {
    body.innerHTML = ""; const w = wants(), s = document.createElement("select"), l = el("label", "f", "أقل عدد فصول");
    [0, 100, 200, 300, 500, 800, 1000].forEach(v => { const o = el("option", "", v ? v + " فصل" : "بلا حد"); o.value = v; s.appendChild(o); }); s.value = w.min; s.onchange = () => set({min: +s.value}); l.appendChild(s);
    body.append(l, el("p", "small", "الرواية الأقصر تبقى في الاقتراحات إن كانت فصولها طويلة بما يعوض العدد، متى عرفنا طول فصولها."), el("p", "section-title", "أنواع لا تظهر"));
    const g = el("div", "grid-opts"); THEMES.forEach(([k, t]) => { const on = w.avoid.includes(k), b = btn("shelf-toggle", t, () => set({avoid: on ? w.avoid.replace(k, "") : w.avoid + k})); b.setAttribute("aria-pressed", on); g.appendChild(b); });
    body.append(g, el("p", "small", "يشمل هذا: قد تناسبك، واكتشف، ومقترحة لك، والمشابهة، وماذا أقرأ بعدها. وتجد الباقي في الفهرس بالبحث والتصفح."), btn("btn primary", "تم", () => { back(); setTimeout(() => { render(); const p = document.querySelector(".page.next"); if (p) drawNext(p); }, 60); }));
  };
  paint();
}

/* ---------- the page ---------- */
let nextMode = "planned", nextShort = false; const nextSkip = new Set();
function nextPage(){
  const page = el("div", "page next"); page.setAttribute("role", "dialog"); page.setAttribute("aria-modal", "true");
  pushLayer(page); drawNext(page);
}
function drawNext(page){
  const keep = page.scrollTop; page.innerHTML = ""; const w = el("div", "inner"); page.appendChild(w);
  const top = el("div", "p-top"); top.append(btn("btn", "رجوع", back), el("h2", "p-title", "ماذا أقرأ بعدها؟")); w.appendChild(top);
  const seg = el("div", "seg"); [["planned", "المؤجلة"], ["paused", "المتوقفة"]].forEach(([v, t]) => { const b = btn("", t + " " + lib().filter(n => n.status === v).length, () => { nextMode = v; drawNext(page); page.scrollTop = 0; }); b.setAttribute("aria-pressed", nextMode === v); seg.appendChild(b); });
  w.appendChild(seg);
  const taste = learnTaste();
  if (!taste){ w.appendChild(el("p", "sub", "أحتاج أن تكمل روايات وتترك أخرى أكثر حتى أعرف ذوقك.")); return; }
  w.appendChild(el("p", "small", "مرتبة بحسب ما تابعته وما تركته، والحساب كله في جهازك."));
  // the ones you put aside were chosen already; the limits are for what you have not started
  const waiting = lib().filter(n => n.status === nextMode && !nextSkip.has(n.key)), fits = waiting.filter(n => nextMode === "paused" || nextShort || suitsNovel(n)), out = waiting.length - fits.length;
  w.appendChild(btn("link", wantsLine(), wantsSheet));
  const tools = el("div", "acts"), wait = nextMode === "planned" ? triageList().length : 0; tools.appendChild(btn("btn", "ذوقي", tasteSheet)); if (wait >= 5) tools.appendChild(btn("btn", "راجع المؤجلة خمسا خمسا", triageSheet)); w.appendChild(tools);
  if (out || nextShort) w.appendChild(btn("btn", nextShort ? "أخفِ ما لا يناسب شروطي" : "أخفيت " + out + " من المؤجلة، أظهرها", () => { nextShort = !nextShort; drawNext(page); }));
  const list = fits.map(n => { const m = fit(n, taste); if (stalled(catFor(n))) m.score -= 0.35; return [n, m]; }).sort((a, b) => b[1].score - a[1].score).slice(0, 10);
  const left = unexplained().length; if (left >= 3) w.appendChild(btn("btn", "علّمني لماذا تركت " + left + " رواية", whyRound));
  if (!list.length){ w.appendChild(el("p", "sub", "لا روايات هنا.")); return; }
  list.forEach(([n, f]) => {
    const c = el("article", "card"), cv = btn("cover", "", () => detail(n.key), "تفاصيل " + n.title);
    cv.appendChild(coverNode(n).firstChild || document.createTextNode((n.title || "؟").charAt(0)));
    const body = el("div", "body"), open = btn("open", "", () => detail(n.key)), t = el("h3", "title", n.title); t.dir = "auto"; open.appendChild(t); body.appendChild(open);
    const cat = catFor(n), total = totalOf(n);
    body.appendChild(el("p", "small", [n.chapter ? "وصلت إلى " + n.chapter : "", total ? total + " فصل" : "", cat ? (cat.full ? "مكتملة" : "مستمرة") : ""].filter(Boolean).join(" · ")));
    const pt = paceText(cat); if (pt) body.appendChild(el("p", "small" + (stalled(cat) ? " why-not" : ""), pt));
    if (n.status === "paused" && leftChapters(n)) body.appendChild(el("p", "small piled", "تراكم بعدك " + chaptersText(leftChapters(n))));
    f.good.forEach(e => body.appendChild(el("p", "small why", "✓ " + e.label + (e.fixed ? "" : ": تابعت " + e.kept + " من " + e.n))));
    f.bad.forEach(e => body.appendChild(el("p", "small why-not", "لكن " + e.label + (e.fixed ? "" : ": تركت " + (e.n - e.kept) + " من " + e.n))));
    const a = el("div", "acts"), go = el("a", "btn primary", n.chapter ? "أكملها" : "ابدأها"); go.href = readLink(n); go.target = "_blank"; go.rel = "noopener";
    readingLink(go, n).addEventListener("click", async () => { const was = n.status; n.status = "reading"; await save(n); toast("صارت «" + STATUS.reading + "»", "تراجع", async () => { n.status = was; await save(n); drawNext(page); }); });
    a.append(go, n.queue ? Object.assign(btn("btn", "في التالي ✓"), {disabled: true}) : btn("btn", "التالي", async () => { await setQueue(n, "add"); drawNext(page); }), btn("btn", "ليست الآن", () => { nextSkip.add(n.key); drawNext(page); }), btn("btn thumb-down", "👎", () => dislike(n), "لم تعجبني، لا تظهرها ثانية: " + n.title));
    body.appendChild(a); c.append(cv, body); w.appendChild(c);
  });
  page.scrollTop = keep;
}

/* ---------- the header steps aside while you read down the list, and returns when you scroll up ---------- */
let lastTop = 0;
window.addEventListener("scroll", () => {
  const y = Math.max(0, window.scrollY), head = $("#top"), d = y - lastTop;
  if (Math.abs(d) < 8) return; lastTop = y;
  head.classList.toggle("tucked", d > 0 && y > head.offsetHeight && !head.contains(document.activeElement));
}, {passive: true});

/* ---------- the reading site stopped answering, or moved ---------- */
let SITE = null;
function siteNotice(w){
  if (!SITE || SITE.ok !== false || siteName() !== "novelping" || meta.siteHidden === SITE.since + (SITE.movedTo || "")) return;
  const hide = async () => { await setMeta("siteHidden", SITE.since + (SITE.movedTo || "")); render(); };
  if (SITE.movedTo && isHttp(SITE.movedTo.replace("{slug}", "x")))
    w.appendChild(notice("انتقل موقع القراءة من novelping إلى " + iso(new URL(SITE.movedTo.replace("{slug}", "x")).hostname), "انقل الروابط", async () => { await setMeta("siteTpl", SITE.movedTo); render(); toast("صارت القراءة على " + siteName()); }, hide));
  else w.appendChild(notice("موقع القراءة novelping لا يرد منذ " + SITE.since + ". إن عرفت عنوانه الجديد فانقل إليه كل الروابط.", "انقل العنوان", moveSheet, hide));
}
