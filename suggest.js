"use strict";
/* «ماذا أقرأ بعدها؟»: orders the novels you already saved by what you kept reading and what you left.
   Everything is worked out on this device. Also: the header that steps aside while you scroll, and the
   warning when the reading site stops answering (catalog/site.json, checked daily by a GitHub Action). */

/* ---------- your taste ---------- */
// +1 kept, -1 left, null: says nothing yet
function verdict(n){
  const ch = Number(n.chapter) || 0;
  if (n.status === "done" || n.status === "reading") return 1;
  if (n.status === "dropped") return ch < 100 ? -1 : -0.2;
  return ch >= 100 ? 0.7 : ch >= 20 ? 0.2 : null;
}
// what a novel is made of; the label is what a reason shows
function traits(n){
  const out = new Map(), c = catFor(n);
  [...(n.genres || []), ...(c ? c.genres : [])].forEach(g => out.set("g:" + g.toLowerCase(), g));
  if (c){
    tagsOf(c.slug).forEach(t => out.set("t:" + t, tagLabel(t)));
    const k = classOf(c.slug);
    if (k.cat && k.cat !== "x") out.set("c:" + k.cat, SHELF[k.cat]);
    if (k.lead !== "u") out.set("l:" + k.lead, k.lead === "m" ? "بطل" : "بطلة");
  }
  return out;
}
function learnTaste(){
  const rows = lib().map(n => [traits(n), verdict(n)]).filter(r => r[1] !== null), taste = new Map();
  if (rows.length < 12) return null; // too little to learn from
  const mean = rows.reduce((s, r) => s + r[1], 0) / rows.length;
  rows.forEach(([t, v]) => t.forEach((label, k) => { const e = taste.get(k) || {sum: 0, n: 0, kept: 0}; e.sum += v - mean; e.n++; if (v > 0) e.kept++; taste.set(k, e); }));
  taste.forEach((e, k) => { if (e.n < 3) taste.delete(k); else e.w = e.sum / (e.n + 4); });
  return taste;
}
// {score, good, bad}: the traits that pull it up and down, strongest first
function fit(n, taste){
  const seen = new Set(), found = [];
  traits(n).forEach((label, k) => { const e = taste.get(k); if (e) found.push({label, ...e}); });
  const score = found.length ? found.reduce((s, e) => s + e.w, 0) / Math.sqrt(found.length + 1) : 0;
  const pick = (list) => list.filter(e => !seen.has(e.label) && seen.add(e.label));
  return {score, good: pick(found.filter(e => e.w > 0.12 && e.kept / e.n >= 0.5).sort((a, b) => b.w - a.w)).slice(0, 2), bad: pick(found.filter(e => e.w < -0.12 && e.kept / e.n < 0.5).sort((a, b) => a.w - b.w)).slice(0, 1)};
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
