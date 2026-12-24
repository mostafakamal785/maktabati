"use strict";
/* «ماذا أقرأ بعدها؟»: orders the novels you already saved by what you kept reading and what you left.
   Everything is worked out on this device. Also: the header that steps aside while you scroll, and the
   warning when the reading site stops answering (catalog/site.json, checked daily by a GitHub Action). */

/* ---------- your taste ---------- */
// why a novel was left: {bad: [trait keys], g: [general reasons], t}
const WHY = [["start", "البداية لم تشدني"], ["slow", "بطيئة أو مكررة"], ["translation", "ترجمة سيئة"], ["wait", "أنتظر فصولا أكثر"], ["later", "ليست الآن"]];
const NOT_TASTE = ["translation", "wait", "later"]; // these say nothing about what you like
const cleanWhy = w => w && typeof w === "object" ? {bad: asList(w.bad).slice(0, 30), g: asList(w.g).filter(x => WHY.some(y => y[0] === x)), t: asNum(w.t)} : null;
// +1 kept, -1 left, null: says nothing yet
function verdict(n){
  const ch = Number(n.chapter) || 0, w = n.why;
  if (n.status === "dropped"){
    if (w && !w.bad.length && w.g.length && w.g.every(x => NOT_TASTE.includes(x))) return null;
    return w && w.bad.length || ch < 100 ? -1 : -0.2;
  }
  if (n.rating > 0 && n.rating <= 2) return -0.7;
  const star = n.rating >= 4 ? 0.3 : 0;
  if (n.status === "done" || n.status === "reading") return 1 + star;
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
  const rows = list.map(n => [traits(n), verdict(n), n.why && n.status === "dropped" ? n.why.bad : []]).filter(r => r[1] !== null), taste = new Map();
  if (rows.length < 12) return null; // too little to learn from
  const mean = rows.reduce((s, r) => s + r[1], 0) / rows.length;
  rows.forEach(([t, v, bad]) => t.forEach((label, k) => {
    // when you said what was wrong, only that counts against it
    if (bad.length && !bad.includes(k)) return;
    const e = taste.get(k) || {sum: 0, n: 0, kept: 0}; e.sum += (bad.length ? -1.5 : v) - mean; e.n++; if (v > 0) e.kept++; taste.set(k, e);
  }));
  taste.forEach((e, k) => { if (e.n < 3) taste.delete(k); else e.w = e.sum / (e.n + 4); });
  return taste;
}
// learnt once, and again only when the library or the catalog's tags change
let tasteMemo = {};
function learnTaste(){
  const sig = librarySig() + ":" + lib().map(n => n.status[0] + (n.rating || 0) + ((n.why || {}).t || "")).join("");
  if (tasteMemo.sig !== sig || tasteMemo.cat !== CAT || tasteMemo.tags !== TAGS || tasteMemo.cls !== CLASS) tasteMemo = {sig, cat: CAT, tags: TAGS, cls: CLASS, taste: tasteFrom(lib()), scores: new Map()};
  return tasteMemo.taste;
}
// {score, good, bad}: the traits that pull it up and down, strongest first
function fitTraits(all, taste){
  const seen = new Set(), found = [];
  all.forEach((label, k) => { const e = taste.get(k); if (e) found.push({label, key: k, ...e}); });
  const score = found.length ? found.reduce((s, e) => s + e.w, 0) / Math.sqrt(found.length + 1) : 0;
  const pick = (list) => list.filter(e => !seen.has(e.label) && seen.add(e.label));
  return {score, good: pick(found.filter(e => e.w > 0.12 && e.kept / e.n >= 0.5).sort((a, b) => b.w - a.w)).slice(0, 2), bad: pick(found.filter(e => e.w < -0.12 && e.kept / e.n < 0.5).sort((a, b) => a.w - b.w)).slice(0, 1)};
}
const fit = (n, taste) => fitTraits(traits(n), taste);
// scores catalog novels against your taste, with a small push for the much-read; null while there is too little to go by
function tasteScorer(){
  const taste = learnTaste(); if (!taste) return null;
  const memo = tasteMemo.scores, size = Math.log(CAT.items.length + 1);
  return it => {
    let v = memo.get(it.slug); if (v !== undefined) return v;
    let s = 0, k = 0; itemTraits(it).forEach((l, key) => { const e = taste.get(key); if (e){ s += e.w; k++; } });
    v = (k ? s / Math.sqrt(k + 1) : -0.2) + 0.3 * (1 - Math.log(it.rank + 1) / size); memo.set(it.slug, v); return v;
  };
}

/* ---------- why you left it ---------- */
function whyChips(n, box, changed){
  const w = cleanWhy(n.why) || {bad: [], g: [], t: 0}, seen = new Set(), chips = el("div", "chips wrap-chips"), general = el("div", "chips wrap-chips");
  const put = (row, label, list, key) => { const b = btn("chip", label, async () => {
      const i = list.indexOf(key); if (i < 0) list.push(key); else list.splice(i, 1); b.setAttribute("aria-pressed", i < 0);
      n.why = w.bad.length || w.g.length ? {bad: [...w.bad], g: [...w.g], t: Date.now()} : null; await save(n, false); if (changed) changed(); });
    b.setAttribute("aria-pressed", list.includes(key)); row.appendChild(b); };
  WHY.forEach(([k, label]) => put(general, label, w.g, k));
  // the site's tags say more than its genres, so they come first
  [...traits(n)].sort((a, b) => (b[0][0] === "t") - (a[0][0] === "t")).forEach(([k, label]) => { if (seen.has(label) || seen.size >= 16) return; seen.add(label); put(chips, label, w.bad, k); });
  box.append(el("p", "section-title", "ما الذي لم يعجبك فيها؟"), chips, el("p", "section-title", "أو سبب آخر"), general);
}
function whySheet(n){
  n = find(n.key) || n; const f = sheet("لماذا تركتها؟"); f.appendChild(el("p", "sub", iso(n.title))); whyChips(n, f); f.appendChild(btn("btn primary", "تم", () => back()));
}
const unexplained = () => lib().filter(n => n.status === "dropped" && !n.why);
// all the ones you left, one after another
function whyRound(){
  const queue = unexplained(), f = sheet("علّمني ذوقك"), body = el("div", "f-body"), total = queue.length; let i = 0; f.appendChild(body);
  const paint = () => {
    body.innerHTML = ""; const n = queue[i];
    if (!n){ body.append(el("p", "sub", total ? "انتهت. تغيرت الاقتراحات بحسب ما اخترت." : "لا روايات متروكة بلا سبب."), btn("btn primary", "تم", () => back())); return; }
    const head = el("div", "why-head"), t = el("h3", "title", n.title); t.dir = "auto";
    const txt = el("div", "rank-body"); txt.append(t, el("span", "small", (i + 1) + " من " + total + (n.chapter ? " · تركتها عند الفصل " + n.chapter : ""))); head.append(coverNode(n), txt); body.appendChild(head);
    const next = btn("btn primary", "تخطّ", () => { i++; paint(); f.parentNode.scrollTop = 0; }); whyChips(n, body, () => next.textContent = n.why ? "التالية" : "تخطّ");
    const a = el("div", "acts"); a.append(next, btn("btn", "يكفي الآن", () => back())); body.appendChild(a);
  };
  paint();
}

/* ---------- the page ---------- */
let nextMode = "planned"; const nextSkip = new Set();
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
  const list = lib().filter(n => n.status === nextMode && !nextSkip.has(n.key)).map(n => [n, fit(n, taste)]).sort((a, b) => b[1].score - a[1].score).slice(0, 10);
  const left = unexplained().length; if (left >= 3) w.appendChild(btn("btn", "علّمني لماذا تركت " + left + " رواية", whyRound));
  if (!list.length){ w.appendChild(el("p", "sub", "لا روايات هنا.")); return; }
  list.forEach(([n, f]) => {
    const c = el("article", "card"), cv = btn("cover", "", () => detail(n.key), "تفاصيل " + n.title);
    cv.appendChild(coverNode(n).firstChild || document.createTextNode((n.title || "؟").charAt(0)));
    const body = el("div", "body"), open = btn("open", "", () => detail(n.key)), t = el("h3", "title", n.title); t.dir = "auto"; open.appendChild(t); body.appendChild(open);
    const cat = catFor(n), total = totalOf(n);
    body.appendChild(el("p", "small", [n.chapter ? "وصلت إلى " + n.chapter : "", total ? total + " فصل" : "", cat ? (cat.full ? "مكتملة" : "مستمرة") : ""].filter(Boolean).join(" · ")));
    f.good.forEach(e => body.appendChild(el("p", "small why", "✓ " + e.label + ": تابعت " + e.kept + " من " + e.n)));
    f.bad.forEach(e => body.appendChild(el("p", "small why-not", "لكن " + e.label + ": تركت " + (e.n - e.kept) + " من " + e.n)));
    const a = el("div", "acts"), go = el("a", "btn primary", n.chapter ? "أكملها" : "ابدأها"); go.href = readLink(n); go.target = "_blank"; go.rel = "noopener";
    readingLink(go, n).addEventListener("click", async () => { const was = n.status; n.status = "reading"; await save(n); toast("صارت «" + STATUS.reading + "»", "تراجع", async () => { n.status = was; await save(n); drawNext(page); }); });
    a.append(go, n.queue ? Object.assign(btn("btn", "في التالي ✓"), {disabled: true}) : btn("btn", "التالي", async () => { await setQueue(n, "add"); drawNext(page); }), btn("btn", "ليست الآن", () => { nextSkip.add(n.key); drawNext(page); }));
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
  if (!SITE || SITE.ok !== false || siteName() !== "novelping" || meta.siteHidden === SITE.since) return;
  const hide = async () => { await setMeta("siteHidden", SITE.since); render(); };
  if (SITE.movedTo && isHttp(SITE.movedTo.replace("{slug}", "x")))
    w.appendChild(notice("انتقل موقع القراءة من novelping إلى " + iso(new URL(SITE.movedTo.replace("{slug}", "x")).hostname), "انقل الروابط", async () => { await setMeta("siteTpl", SITE.movedTo); render(); toast("صارت القراءة على " + siteName()); }, hide));
  else w.appendChild(notice("موقع القراءة novelping لا يرد منذ " + SITE.since + ". إن عرفت عنوانه الجديد فانقل إليه كل الروابط.", "انقل العنوان", moveSheet, hide));
}
