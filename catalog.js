"use strict";
/* «الفهرس»: browse novels from novelping (catalog/catalog.json, rebuilt weekly by a GitHub Action).
   Nothing from here enters «مكتبتي» unless you press «أضف». Also feeds the «فصول جديدة» badge in the library. */

let CAT = null, catBy = {slug: new Map(), key: new Map()}, tab = "lib";
let cview = {q: "", genres: [], sort: "rank", state: "all", hideMine: true, shown: 40};
try { Object.assign(cview, JSON.parse(localStorage.getItem("cview") || "{}"), {q: "", shown: 40}); } catch(e) {}
const saveCview = () => { try { localStorage.setItem("cview", JSON.stringify({...cview, q: ""})); } catch(e) {} };
const npCover = slug => "https://images.novelping.com/novel_200_89/" + slug + ".jpg";
const npUrl = slug => "https://novelping.com/book/" + slug;
const npCoverBig = slug => "https://images.novelping.com/novel/" + slug + ".jpg";

// novelping writes "Super Gene Ⅱ" with one Roman-numeral character; your library has "Super Gene II"
const ROMAN = ["", "i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii"];
const roman = t => (t || "").replace(/[\u2160-\u216B]/g, c => " " + ROMAN[c.charCodeAt(0) - 0x215F] + " ").replace(/[\u2170-\u217B]/g, c => " " + ROMAN[c.charCodeAt(0) - 0x216F] + " ");
function indexCatalog(d){
  CAT = d; catBy = {slug: new Map(), key: new Map()};
  d.items.forEach((r, i) => { const it = {slug: r[0], title: r[1], author: r[2], latest: r[3], full: !!r[4], genres: r[5].map(g => d.genres[g]), rank: i, key: KEY(roman(r[1])), akey: KEY(r[2])};
    catBy.slug.set(it.slug, it); if (!catBy.key.has(it.key)) catBy.key.set(it.key, it); });
}
// a library novel's catalog entry: by its saved links, its slug, or its name
function catFor(n){
  if (!CAT) return null;
  // a link chosen by hand wins; "-" means "not in the catalog" (a wrong automatic match was undone)
  if (n.catSlug) return n.catSlug === "-" ? null : catBy.slug.get(n.catSlug) || null;
  for (const id of idsOf(n)){ const [site, slug] = id.split(":"); if (!/^\d+$/.test(slug) && catBy.slug.has(slug)) return catBy.slug.get(slug); }
  return catBy.key.get(n.key) || (n.aliases||[]).map(a => catBy.key.get(a)).find(Boolean) || (n.altTitle && catBy.key.get(KEY(n.altTitle))) || null;
}
// the full catalog has ~27k novels, so look them up in a map of the library built once per render
let mineIdx = null;
function buildMine(){
  const m = new Map();
  lib().forEach(n => { m.set(n.key, n); if (n.catSlug && n.catSlug !== "-") m.set("np:" + n.catSlug, n); (n.aliases||[]).forEach(a => m.set(a, n)); idsOf(n).forEach(id => { if (id.indexOf("novelping:") === 0) m.set("np:" + id.slice(10), n); }); });
  return m;
}
function inLibrary(it){ const m = mineIdx || buildMine(); return m.get(it.key) || m.get("np:" + it.slug) || null; }
// what to show as the novel's length: the saved total, or the site's newest chapter when that is higher
function totalOf(n){ const c = catFor(n); return Math.max(Number(n.total) || 0, c ? c.latest : 0); }
// released since you last moved this novel: seenLatest is the site's last chapter at that moment
// a 0 means the site row showed no chapter number, so it is no baseline and no news
const newChapters = n => { const c = catFor(n); return c && n.status === "reading" && n.seenLatest > 0 && c.latest > n.seenLatest ? c.latest - n.seenLatest : 0; };
const leftChapters = n => { const c = catFor(n); return c && c.latest > (n.chapter||0) ? c.latest - (n.chapter||0) : 0; };
function markSeen(n){ const c = catFor(n); if (c && c.latest > 0) n.seenLatest = c.latest; }

async function loadCatalog(refresh){
  if (!CAT && meta.catalog) indexCatalog(meta.catalog);
  if (refresh || !CAT) try {
    const r = await fetch("catalog/catalog.json", {cache: "no-cache"});
    if (r.ok){ const d = await r.json(); if (!CAT || d.updatedAt !== CAT.updatedAt){ indexCatalog(d); await setMeta("catalog", d); } }
  } catch(e) { /* offline: keep the saved copy */ }
  if (!CAT) return;
  await loadArabic(refresh);
  // first sight of a novel in the catalog sets the baseline, so only later releases count as new
  const fresh = lib().filter(n => (!(n.seenLatest > 0) || n.seenFull == null) && catFor(n));
  fresh.forEach(n => { if (!(n.seenLatest > 0)) markSeen(n); if (n.seenFull == null) n.seenFull = catFor(n).full; });
  if (fresh.length) await putNovels(fresh);
}

/* ---------- «ملوك الروايات»: the Arabic translations (catalog/arabic.json), matched by English title ---------- */
// rows: [slug, Arabic title, English title, author, Arabic description, newest translated chapter, Arabic genres]
let AR = null, arBy = new Map();
const kolUrl = slug => "https://kolnovel.com/series/" + slug + "/";
function indexArabic(d){
  AR = d; arBy = new Map();
  // the English field may hold several names: "Solo Leveling , 나 혼자만 레벨업", "Reverend Insanity | Master of GU"
  d.items.forEach(r => { [r[2], ...String(r[2]).split(/[,|،/]|\s-\s/), r[1]].forEach(t => { const k = KEY(roman(t)); if (k.length > 3 && !arBy.has(k)) arBy.set(k, r); }); });
  // catalog novels learn their Arabic name, so the catalog search finds them in Arabic too
  if (CAT) catBy.slug.forEach(it => { const r = arBy.get(it.key); it.ar = r || null; it.arKey = r ? KEY(r[1]) : ""; });
}
async function loadArabic(refresh){
  if (!AR && meta.arabic) indexArabic(meta.arabic);
  if (refresh || !AR) try {
    const r = await fetch("catalog/arabic.json", {cache: "no-cache"});
    if (r.ok){ const d = await r.json(); if (!AR || d.updatedAt !== AR.updatedAt){ indexArabic(d); await setMeta("arabic", d); } }
  } catch(e) { /* offline: keep the saved copy */ }
  if (AR && CAT && !catBy.slug.values().next().value.hasOwnProperty("ar")) indexArabic(AR);
}
function arFor(n){
  if (!AR) return null; const c = catFor(n);
  return (c && c.ar) || arBy.get(n.key) || (n.aliases||[]).map(a => arBy.get(a)).find(Boolean) || (n.altTitle && arBy.get(KEY(roman(n.altTitle)))) || (n.titleAr && arBy.get(KEY(n.titleAr))) || null;
}
// "translated into Arabic up to chapter N", with the link; the chapter counts elsewhere stay the English ones
function arLine(r){
  const p = el("p", "small ar-line", "مترجمة للعربية حتى الفصل " + (r[5] || "؟") + " على ملوك الروايات ");
  const l = el("a", "", "افتحها"); l.href = kolUrl(r[0]); l.target = "_blank"; l.rel = "noopener"; p.appendChild(l); return p;
}

/* ---------- English descriptions from freewebnovel: catalog/desc/<xx>.json, one small file per lookup ---------- */
const descFiles = new Map();
// the same djb2 hash catalog/descs.py uses to place a slug in one of 256 files
function descShard(slug){ let h = 5381; for (let i = 0; i < slug.length; i++) h = (Math.imul(h, 33) + slug.charCodeAt(i)) >>> 0; return (h & 255).toString(16).padStart(2, "0"); }
async function catDesc(slug){
  const k = descShard(slug);
  if (!descFiles.has(k)) descFiles.set(k, fetch("catalog/desc/" + k + ".json").then(r => r.ok ? r.json() : {}).catch(() => { descFiles.delete(k); return {}; }));
  return (await descFiles.get(k))[slug] || "";
}
// the English description with a button that translates it once and keeps the Arabic on this device
function descBlock(slug, onEmpty){
  const box = el("div", "desc-box"); box.appendChild(el("p", "small", "جارٍ تحميل الوصف…"));
  catDesc(slug).then(async d => {
    box.innerHTML = ""; if (!d){ if (onEmpty) onEmpty(box); return; }
    const saved = meta["tr:" + slug];
    const p = el("p", "p-desc", saved || d); p.dir = saved ? "rtl" : "ltr";
    box.append(el("p", "h3", "الوصف"), p);
    const row = el("div", "acts"); box.appendChild(row);
    const src = el("p", "small", "الوصف من freewebnovel."); box.appendChild(src);
    if (saved){ row.appendChild(btn("btn", "الأصل الإنجليزي", () => { const ar = p.dir === "rtl"; p.textContent = ar ? d : saved; p.dir = ar ? "ltr" : "rtl"; })); return; }
    const b = btn("btn", "ترجمة للعربية", async () => {
      if (!navigator.onLine){ toast("الترجمة تحتاج إنترنت"); return; }
      b.disabled = true; b.textContent = "جارٍ الترجمة…";
      try { const ar = await mt(d); await setMeta("tr:" + slug, ar); p.textContent = ar; p.dir = "rtl"; b.remove(); }
      catch(e){ b.disabled = false; b.textContent = "ترجمة للعربية"; toast(e.message === "quota" ? "انتهت الترجمات المجانية لليوم، استخدم ترجمة Google" : "تعذّرت الترجمة، حاول لاحقًا"); }
    });
    const g = el("a", "btn", "ترجمة Google"); g.target = "_blank"; g.rel = "noopener"; g.href = "https://translate.google.com/?sl=en&tl=ar&op=translate&text=" + encodeURIComponent(d.slice(0, 4500));
    row.append(b, g);
  });
  return box;
}

/* ---------- «مقترحة لك»: catalog novels that share the genres you read most ---------- */
// each library novel votes for its genres: more for what you read, finished or rated well, less for what you dropped
function forYouScore(){
  const w = new Map();
  lib().forEach(n => {
    const c = catFor(n); const gs = new Set([...(n.genres||[]), ...(c ? c.genres : [])].map(g => g.toLowerCase()));
    const v = n.status === "dropped" ? -0.5 : (n.status === "reading" || n.status === "done" ? 2 : 1) + (n.rating >= 4 ? 1 : 0);
    gs.forEach(g => w.set(g, (w.get(g) || 0) + v));
  });
  const memo = new Map();
  return it => {
    if (memo.has(it.slug)) return memo.get(it.slug);
    let s = 0; it.genres.forEach(g => s += Math.max(0, w.get(g.toLowerCase()) || 0));
    // favour well-known novels a little, and do not let a long genre list win on its own
    s = it.genres.length ? s / Math.sqrt(it.genres.length) / (1 + it.rank / 3000) : 0;
    memo.set(it.slug, s); return s;
  };
}

/* ---------- link a library novel to its catalog entry by hand ---------- */
// shown on the novel page: which catalog novel feeds its chapter count, or a button to choose one
function catSection(n){
  const box = el("div", "cat-link"); if (!CAT) return box;
  const c = catFor(n);
  const p = el("p", "small", c ? "في الفهرس: " + c.title + " · آخر فصل " + (c.latest || "؟") + " · " + (c.full ? "مكتملة" : "مستمرة")
    : "غير مربوطة بالفهرس، فلا يظهر لها عدد الفصول ولا الفصول الجديدة."); p.dir = "auto";
  box.append(p, btn("btn", c ? "تغيير الربط" : "اربطها بالفهرس", () => linkCatSheet(n)));
  const a = arFor(n); if (a){ const wrap = el("div"); wrap.append(box, arLine(a)); return wrap; }
  return box;
}
// the catalog novel a link names, by its slug (novelping, novelbin and freewebnovel share them)
function catByLink(u){
  const id = linkId(u); if (!id || !CAT) return null; const slug = id.split(":")[1];
  return /^\d+$/.test(slug) ? null : catBy.slug.get(slug) || catBy.key.get(KEY(slug)) || null;
}
function catMatches(q, limit){
  const k = KEY(q); if (k.length < 2) return [];
  const hits = [];
  for (const it of catBy.slug.values()){
    if (it.key === k) hits.push([it, 2]);
    else if (it.key.includes(k) || (it.key.length > 5 && k.includes(it.key))) hits.push([it, 1]);
  }
  // nothing contains the words: fall back to the closest spellings among names of similar length
  if (hits.length < limit && k.length > 5)
    for (const it of catBy.slug.values()) if (Math.abs(it.key.length - k.length) < 6 && !hits.some(h => h[0] === it)){ const s = similar(it.key, k); if (s > 0.7) hits.push([it, s]); }
  return hits.sort((a, b) => b[1] - a[1] || a[0].rank - b[0].rank).slice(0, limit).map(h => h[0]);
}
function linkCatSheet(n){
  const f = sheet("ربط «" + n.title + "» بالفهرس"); f.querySelector("h2").dir = "auto";
  if (!CAT){ f.appendChild(el("p", "sub", "الفهرس لم يُحمَّل بعد. افتح تبويب «الفهرس» وأنت متصل، ثم عد.")); return; }
  f.appendChild(el("p", "small", "اختر الرواية نفسها من الفهرس حتى يظهر لها عدد الفصول والفصول الجديدة. ابحث بالاسم الإنجليزي."));
  const q = document.createElement("input"); q.type = "search"; q.dir = "auto"; q.value = n.altTitle && !/[a-z]/i.test(n.title) ? n.altTitle : n.title;
  const l = el("label", "f", "ابحث في الفهرس"); l.appendChild(q); f.appendChild(l);
  const box = el("div", "list-opt"); f.appendChild(box);
  const choose = async slug => { n.catSlug = slug; n.seenLatest = null; markSeen(n); back(); await save(n); drawDetail(); toast(slug === "-" ? "أُلغي الربط" : "رُبطت بالفهرس"); };
  const draw = () => {
    box.innerHTML = ""; const cur = catFor(n);
    const list = catMatches(q.value, 8);
    if (!list.length) box.appendChild(el("p", "small", q.value.trim() ? "لا نتائج. جرّب جزءًا من الاسم." : ""));
    list.forEach(it => { const b = btn("opt", ""); const t = el("span", "", it.title); t.dir = "auto"; b.append(t, el("span", "", (it.latest ? it.latest + " فصل" : "") + (it.full ? " · مكتملة" : "")));
      b.setAttribute("aria-pressed", !!cur && cur.slug === it.slug); b.onclick = () => choose(it.slug); box.appendChild(b); });
    if (cur) box.appendChild(btn("btn", "ليست في الفهرس (إلغاء الربط)", () => choose("-")));
  };
  let tm; q.addEventListener("input", () => { clearTimeout(tm); tm = setTimeout(draw, 250); }); draw();
}
// the menu's list of library novels the catalog does not know yet
function unlinkedSheet(){
  const f = sheet("روايات غير مربوطة بالفهرس");
  const list = lib().filter(n => !catFor(n) && n.catSlug !== "-").sort((a, b) => (b.lastReadAt||0) - (a.lastReadAt||0));
  f.appendChild(el("p", "small", list.length ? "اضغط على رواية لتختارها من الفهرس. بعضها قد لا يكون في novelping أصلًا." : "كل رواياتك مربوطة بالفهرس."));
  const box = el("div", "list-opt"); f.appendChild(box);
  list.forEach(n => { const b = btn("opt", ""); const t = el("span", "", n.title); t.dir = "auto"; b.append(t, el("span", "", STATUS[n.status] || "")); b.onclick = () => { back(); setTimeout(() => { detail(n.key); setTimeout(() => linkCatSheet(n), 80); }, 80); }; box.appendChild(b); });
}

/* ---------- tabs ---------- */
function setTab(t){
  tab = t; document.body.dataset.tab = t;
  $("#tabLib").setAttribute("aria-pressed", t === "lib"); $("#tabCat").setAttribute("aria-pressed", t === "cat");
  $("#q").value = t === "lib" ? view.q : cview.q;
  $("#q").placeholder = t === "lib" ? "ابحث بالاسم أو الوصف أو النوع أو المؤلف" : "ابحث في الفهرس بالاسم أو المؤلف";
  window.scrollTo(0, 0);
  if (t === "cat"){ renderCatalog(); loadCatalog(true).then(() => tab === "cat" && renderCatalog()); }
  else render();
}

function renderCatalog(){
  const list = $("#list"); list.innerHTML = "";
  const box = $("#catControls"); box.innerHTML = "";
  if (!CAT){ const e = el("div", "empty"); e.append(el("b", "", navigator.onLine ? "جارٍ تحميل الفهرس…" : "الفهرس يحتاج إنترنت أول مرة"), el("span", "", "بعدها يبقى محفوظًا في جهازك ويتحدّث حين تتصل.")); list.appendChild(e); return; }
  // controls: genres, state, sort, hide mine
  const gl = el("div", "chips");
  const counts = new Map(); CAT.items.forEach(r => r[5].forEach(g => counts.set(g, (counts.get(g)||0) + 1)));
  const allG = btn("chip list", "كل الأنواع", () => { cview.genres = []; cview.shown = 40; saveCview(); renderCatalog(); }); allG.setAttribute("aria-pressed", !cview.genres.length); gl.appendChild(allG);
  CAT.genres.map((g, i) => [g, counts.get(i) || 0]).filter(x => x[1]).sort((a, b) => b[1] - a[1]).forEach(([g, c]) => {
    const on = cview.genres.includes(g);
    const b = btn("chip list", g + " " + c, () => { cview.genres = on ? cview.genres.filter(x => x !== g) : [...cview.genres, g]; cview.shown = 40; saveCview(); renderCatalog(); });
    b.setAttribute("aria-pressed", on); gl.appendChild(b);
  });
  box.appendChild(gl);
  const row = el("div", "bar-row");
  const st = document.createElement("select"); [["all", "كل الحالات"], ["ongoing", "مستمرة"], ["full", "مكتملة"]].forEach(([v, t]) => { const o = el("option", "", t); o.value = v; st.appendChild(o); }); st.value = cview.state;
  st.onchange = () => { cview.state = st.value; cview.shown = 40; saveCview(); renderCatalog(); };
  const so = document.createElement("select"); [["rank", "الأكثر قراءة"], ["forYou", "مقترحة لك"], ["chapters", "الأكثر فصولًا"], ["name", "الاسم"]].forEach(([v, t]) => { const o = el("option", "", t); o.value = v; so.appendChild(o); }); so.value = cview.sort;
  so.onchange = () => { cview.sort = so.value; cview.shown = 40; saveCview(); renderCatalog(); };
  const hm = btn("pill" + (cview.hideMine ? " on" : ""), cview.hideMine ? "إخفاء ما في مكتبتي ✓" : "إخفاء ما في مكتبتي", () => { cview.hideMine = !cview.hideMine; saveCview(); renderCatalog(); });
  const l1 = el("label", "sort"); l1.appendChild(st); const l2 = el("label", "sort"); l2.appendChild(so);
  row.append(hm, l1, l2); box.appendChild(row);
  box.appendChild(btn("btn primary discover-btn", "✨ اكتشف رواية جديدة", discoverPage));

  const q = KEY(cview.q); mineIdx = buildMine();
  let items = CAT.items.map(r => catBy.slug.get(r[0])).filter(it =>
    (!cview.genres.length || cview.genres.every(g => it.genres.includes(g))) &&
    (cview.state === "all" || (cview.state === "full") === it.full) &&
    (!q || it.key.includes(q) || it.akey.includes(q) || (it.arKey && it.arKey.includes(q))));
  if (cview.hideMine) items = items.filter(it => !inLibrary(it));
  if (cview.sort === "forYou"){ const sc = forYouScore(); items = items.filter(it => sc(it) > 0).sort((a, b) => sc(b) - sc(a)); }
  else if (cview.sort === "chapters") items.sort((a, b) => b.latest - a.latest); else if (cview.sort === "name") items.sort((a, b) => a.title.localeCompare(b.title));
  list.appendChild(el("p", "small cat-meta", items.length.toLocaleString("ar") + " رواية · الفهرس من novelping.com · آخر تحديث " + CAT.updatedAt.slice(0, 10)));
  if (!items.length){ const e = el("div", "empty"); e.append(el("b", "", "لا نتائج"), el("span", "", "غيّر البحث أو الأنواع.")); list.appendChild(e); mineIdx = null; return; }
  const frag = document.createDocumentFragment(); items.slice(0, cview.shown).forEach(it => frag.appendChild(catCard(it))); list.appendChild(frag);
  if (items.length > cview.shown) list.appendChild(btn("btn more", "عرض المزيد (" + (items.length - cview.shown) + ")", () => { cview.shown += 60; renderCatalog(); }));
  mineIdx = null;
}
function catCard(it, after){
  const c = el("article", "card cat-card");
  const cv = btn("cover", "", () => catDetail(it), "تفاصيل " + it.title); const im = document.createElement("img"); im.src = npCover(it.slug); im.alt = ""; im.loading = "lazy"; im.onerror = () => { cv.textContent = it.title.charAt(0); }; cv.appendChild(im);
  const body = el("div", "body");
  const open = btn("open", "", () => catDetail(it)); const t = el("h3", "title", it.title); t.dir = "auto"; open.appendChild(t); body.appendChild(open);
  if (it.ar) body.appendChild(el("p", "sub ar-name", it.ar[1]));
  if (it.author) body.appendChild(el("p", "sub", it.author));
  body.appendChild(el("p", "sub", (it.latest ? "آخر فصل " + it.latest.toLocaleString("ar") + " · " : "") + (it.full ? "مكتملة" : "مستمرة")));
  if (it.genres.length){ const tg = el("div", "tags"); it.genres.slice(0, 4).forEach(g => tg.appendChild(el("span", "tag", g))); body.appendChild(tg); }
  const a = el("div", "acts"); const mine = inLibrary(it);
  if (mine) a.appendChild(btn("btn", "في مكتبتك ✓", () => { if (after){ detail(mine.key); return; } setTab("lib"); setTimeout(() => detail(mine.key), 50); }));
  else a.appendChild(btn("btn primary", "+ أضف", () => addFromCatalog(it, after)));
  const l = el("a", "btn", "صفحتها"); l.href = npUrl(it.slug); l.target = "_blank"; l.rel = "noopener"; a.appendChild(l);
  body.appendChild(a); c.append(cv, body); return c;
}
/* ---------- «اكتشف»: a handful of novels that suit your taste, and one picked at random ---------- */
let disc = {genre: "", min: 0, state: "all"}, discSeen = new Set(), discShown = [];
try { Object.assign(disc, JSON.parse(localStorage.getItem("disc") || "{}")); } catch(e) {}
// novels not in your library that pass the filters; the 300 that fit your taste best (most read when unknown)
function discPool(){
  mineIdx = buildMine(); const sc = forYouScore();
  const hide = new Set(meta.discHide || []);
  const items = [...catBy.slug.values()].filter(it => !inLibrary(it) && !hide.has(it.slug) && (!disc.genre || it.genres.includes(disc.genre)) && it.latest >= disc.min && (disc.state === "all" || (disc.state === "full") === it.full));
  mineIdx = null;
  return items.sort((a, b) => sc(b) - sc(a) || a.rank - b.rank).slice(0, 300);
}
// random picks that do not repeat until the whole pool has been shown
function discPick(pool, count){
  let fresh = pool.filter(it => !discSeen.has(it.slug));
  if (fresh.length < count){ discSeen.clear(); fresh = pool.slice(); }
  const out = []; while (out.length < count && fresh.length){ const it = fresh.splice(Math.floor(Math.random() * fresh.length), 1)[0]; discSeen.add(it.slug); out.push(it); }
  return out;
}
function discoverPage(){
  if (!CAT){ toast("الفهرس لم يُحمَّل بعد"); return; }
  const page = el("div", "page discover"); page.setAttribute("role", "dialog"); page.setAttribute("aria-modal", "true");
  pushLayer(page); discShown = discPick(discPool(), 12); drawDiscover(page);
}
function drawDiscover(page){
  const keep = page.scrollTop; page.innerHTML = ""; const w = el("div", "inner"); page.appendChild(w);
  const top = el("div", "p-top"); top.append(btn("btn", "رجوع", back), el("h2", "p-title", "اكتشف")); w.appendChild(top);
  const again = () => { discShown = discPick(discPool(), 12); drawDiscover(page); page.scrollTop = 0; };
  const save_ = () => { try { localStorage.setItem("disc", JSON.stringify(disc)); } catch(e) {} discSeen.clear(); again(); };
  const row = el("div", "disc-filters");
  const g = document.createElement("select"); g.setAttribute("aria-label", "النوع");
  [["", "حسب ذوقي"], ...CAT.genres.slice().sort().map(x => [x, x])].forEach(([v, t]) => { const o = el("option", "", t); o.value = v; g.appendChild(o); }); g.value = disc.genre;
  g.onchange = () => { disc.genre = g.value; save_(); };
  const m = document.createElement("select"); m.setAttribute("aria-label", "أقل عدد فصول");
  [[0, "أي عدد فصول"], [100, "100 فصل فأكثر"], [300, "300 فصل فأكثر"], [500, "500 فصل فأكثر"], [1000, "1000 فصل فأكثر"]].forEach(([v, t]) => { const o = el("option", "", t); o.value = v; m.appendChild(o); }); m.value = disc.min;
  m.onchange = () => { disc.min = +m.value; save_(); };
  const s = document.createElement("select"); s.setAttribute("aria-label", "الحالة");
  [["all", "كل الحالات"], ["ongoing", "مستمرة"], ["full", "مكتملة"]].forEach(([v, t]) => { const o = el("option", "", t); o.value = v; s.appendChild(o); }); s.value = disc.state;
  s.onchange = () => { disc.state = s.value; save_(); };
  row.append(g, m, s); w.appendChild(row);
  const acts = el("div", "acts");
  acts.append(btn("btn primary", "🎲 اختر لي عشوائيًا", () => { const p = discPick(discPool(), 1); if (p[0]) catDetail(p[0], {random: () => drawDiscover(page)}); else toast("لا روايات بهذه الشروط"); }), btn("btn", "غيّرها", again));
  w.appendChild(acts);
  w.appendChild(el("p", "small", "روايات ليست في مكتبتك، " + (disc.genre ? "من النوع الذي اخترته." : "من الأنواع التي تقرؤها أكثر.")));
  if (!discShown.length){ w.appendChild(el("p", "sub", "لا روايات بهذه الشروط. خفّف عدد الفصول أو غيّر النوع.")); return; }
  const list = el("div", "disc-list"); mineIdx = buildMine();
  discShown.forEach(it => list.appendChild(catCard(it, () => drawDiscover(page)))); mineIdx = null; w.appendChild(list);
  page.scrollTop = keep;
}

/* ---------- a catalog novel's own page: what the browse pages tell, no description ---------- */
function catDetail(it, opts){
  const page = el("div", "page"); page.setAttribute("role", "dialog"); page.setAttribute("aria-modal", "true"); page.opts = opts || {};
  pushLayer(page); drawCatDetail(page, it);
}
function drawCatDetail(page, it){
  page.innerHTML = ""; const w = el("div", "inner"); page.appendChild(w);
  const top = el("div", "p-top"); top.appendChild(btn("btn", "رجوع", back)); w.appendChild(top);
  const head = el("div", "p-head");
  const cv = el("div", "cover"); const im = document.createElement("img"); im.alt = ""; im.src = npCoverBig(it.slug);
  im.onerror = () => { if (!im.dataset.small){ im.dataset.small = 1; im.src = npCover(it.slug); } else cv.textContent = it.title.charAt(0); }; cv.appendChild(im);
  cv.style.cursor = "zoom-in"; cv.onclick = () => { if (im.isConnected) zoomCover(im.src); };
  const ht = el("div", "body");
  const t = el("h2", "p-title", it.title); t.dir = "auto"; ht.appendChild(t);
  if (it.ar) ht.appendChild(el("p", "p-title-ar", it.ar[1]));
  if (it.author) ht.appendChild(el("p", "sub", "المؤلف: " + it.author));
  if (it.genres.length){ const tg = el("div", "tags"); it.genres.forEach(g => tg.appendChild(el("span", "tag", g))); ht.appendChild(tg); }
  ht.appendChild(el("p", "sub", (it.latest ? "آخر فصل " + it.latest.toLocaleString("ar") + " · " : "") + (it.full ? "مكتملة" : "مستمرة")));
  ht.appendChild(el("p", "small", "رقم " + (it.rank + 1).toLocaleString("ar") + " في الأكثر قراءة على novelping"));
  head.append(cv, ht); w.appendChild(head);
  const a = el("div", "acts"); const mine = inLibrary(it);
  if (mine) a.appendChild(btn("btn", "في مكتبتك ✓ افتحها", () => { back(); setTimeout(() => { setTab("lib"); detail(mine.key); }, 80); }));
  else a.appendChild(btn("btn primary", "+ أضف إلى مكتبتي", () => addFromCatalog(it, () => { drawCatDetail(page, it); if (page.opts.random) page.opts.random(); }, page.opts.shared)));
  const sh = page.opts.shared; if (sh && sh.ch && !mine) w.appendChild(el("p", "small", "الرابط الذي شاركته على الفصل " + sh.ch + "، ويُسجَّل عند الإضافة."));
  const l = el("a", "btn", "صفحتها في الموقع"); l.href = npUrl(it.slug); l.target = "_blank"; l.rel = "noopener";
  const g = el("a", "btn", "ابحث عنها في Google"); g.href = "https://www.google.com/search?q=" + encodeURIComponent(it.title + " novel"); g.target = "_blank"; g.rel = "noopener";
  a.append(l, g); w.appendChild(a);
  if (it.ar && it.ar[4]){ w.append(el("p", "h3", "الوصف"), el("p", "p-desc", it.ar[4]), el("p", "small", "الوصف من ترجمتها العربية على ملوك الروايات."), arLine(it.ar)); }
  else {
    w.appendChild(descBlock(it.slug, box => box.appendChild(el("p", "small", "لا يوجد وصف لهذه الرواية بعد. تجده في «صفحتها في الموقع»."))));
    if (it.ar) w.appendChild(arLine(it.ar));
  }
  if (page.opts.random) w.appendChild(randomActs(page, it));
}
// under a randomly picked novel: another one, or never offer this one again
function randomActs(page, it){
  const next = () => { const p = discPick(discPool().filter(x => x.slug !== it.slug), 1); if (!p[0]){ toast("لا روايات أخرى بهذه الشروط"); return; } drawCatDetail(page, p[0]); page.scrollTop = 0; };
  const redraw = () => { discShown = discShown.filter(x => !(meta.discHide || []).includes(x.slug)); page.opts.random(); };
  const a = el("div", "acts");
  a.append(btn("btn primary", "🎲 غيرها", next), btn("btn", "لا تقترحها ثانية", async () => {
    await setMeta("discHide", [...new Set([...(meta.discHide || []), it.slug])]); redraw(); next();
    toast("لن أقترحها ثانية", "تراجع", async () => { await setMeta("discHide", (meta.discHide || []).filter(s => s !== it.slug)); });
  }));
  return a;
}
function addFromCatalog(it, done, shared){
  const f = sheet(it.title); f.querySelector("h2").dir = "auto";
  f.appendChild(el("p", "section-title", "أضفها بحالة"));
  let lists = []; const sg = el("div", "status-grid");
  ORDER.forEach(k => sg.appendChild(btn("status-opt s-" + k, STATUS[k], async () => {
    const now = Date.now(); const key = KEY(it.title);
    const n = {key, aliases: [], title: it.title, altTitle: "", url: npUrl(it.slug), chapter: 0, total: it.full ? it.latest : 0, status: k, rating: 0, note: "",
      shelves: lists, genres: it.genres, author: it.author, desc: "", source: "novelping", coverUrl: npCover(it.slug), links: ["novelping:" + it.slug], createdAt: now, updatedAt: now};
    back(); await save(n); if (shared && shared.ch) await applyChapter(n, shared.ch, shared.url); else toast("أُضيفت إلى مكتبتك: " + it.title); if (tab === "cat") renderCatalog(); if (done) done();
  })));
  f.appendChild(sg);
  if (allShelves().length){
    f.appendChild(el("p", "section-title", "وفي القوائم (اختياري)"));
    const lg = el("div", "grid-opts");
    allShelves().forEach(s => { const b = btn("shelf-toggle", s, () => { lists = lists.includes(s) ? lists.filter(x => x !== s) : [...lists, s]; b.setAttribute("aria-pressed", lists.includes(s)); }); b.setAttribute("aria-pressed", false); lg.appendChild(b); });
    f.appendChild(lg);
  }
}
