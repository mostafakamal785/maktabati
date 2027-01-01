"use strict";
/* The catalog tab: filtering, «رائج الآن», «صاعدة», and «روايات مشابهة».
   tags.json and trending.json are built by GitHub Actions; the tab works without them. */

let TAGS = null, TREND = null, trendBy = new Map();
const FILTER_KEYS = ["genres","notGenres","anyGenre","tags","notTags","state","min","max","arOnly","sort","cat","lead","origin","minRate"];
["notGenres","tags","notTags"].forEach(k => { if (!Array.isArray(cview[k])) cview[k] = []; });
["cat","lead","origin"].forEach(k => { if (typeof cview[k] !== "string") cview[k] = ""; }); cview.minRate = +cview.minRate || 0;
cview.all = false; cview.onlyNew = ""; // the catalog opens on its front page
cview.min = +cview.min || 0; cview.max = +cview.max || 0;

async function loadExtra(name){
  try {
    const r = await fetch("catalog/" + name + ".json", {cache: "no-cache"});
    if (r.ok){ const d = await r.json(), old = await bigMeta(name); if (!old || !d.updatedAt || old.updatedAt !== d.updatedAt) await setMeta(name, d); return d; }
  } catch(e) { /* offline: keep the saved copy */ }
  return await bigMeta(name) || null;
}
let extraLoaded = 0, extraBusy = null;
// saved copies first, then the site's; true when there is something new to draw
function loadExtras(){ return extraBusy = extraBusy || readExtras().finally(() => extraBusy = null); }
async function readExtras(){
  let changed = false;
  if (!TAGS && await bigMeta("tags")){ TAGS = meta.tags; changed = true; }
  if (!TREND && await bigMeta("trending")){ setTrend(meta.trending); changed = true; }
  if (!CLASS && await bigMeta("class")){ CLASS = meta.class; changed = true; }
  if (!AVOID && await bigMeta("avoid")){ AVOID = meta.avoid; changed = true; }
  if (!LENGTHS && await bigMeta("length")) LENGTHS = meta.length;
  if (!PACE && await bigMeta("pace")) PACE = meta.pace;
  if (Date.now() - extraLoaded < 600000) return changed;
  extraLoaded = Date.now();
  const [tags, trend, cls, site, avoid, len, pace] = await Promise.all(["tags", "trending", "class", "site", "avoid", "length", "pace"].map(loadExtra));
  if (pace) PACE = pace;
  if (avoid) AVOID = avoid;
  if (len) LENGTHS = len;
  if (site) SITE = site;
  if (cls) CLASS = cls;
  if (tags) TAGS = tags;
  if (trend) setTrend(trend);
  return changed || !!(tags || trend || cls || avoid || len || pace);
}
function setTrend(d){ TREND = d; trendBy = new Map(); }
// catalog slug -> the sites it is hot on, its place in each, and the day it entered (from novelping when it is there)
function trendIndex(){
  if (trendBy.size || !TREND || !CAT) return trendBy;
  Object.entries(TREND.sources || {}).forEach(([site, rows]) => rows.forEach((r, pos) => {
    const it = catBy.slug.get(r.slug) || catBy.key.get(KEY(roman(r.title))); if (!it) return;
    const e = trendBy.get(it.slug) || {sites: [], at: {}, d: r.d || ""};
    if (!e.sites.includes(site)) e.sites.push(site);
    if (!(site in e.at)) e.at[site] = pos; trendBy.set(it.slug, e);
  }));
  return trendBy;
}
const tagName = slug => slug.split("-").map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
const tagsOf = slug => TAGS ? (TAGS.items[slug] || []).map(i => TAGS.tags[i]) : [];

function passes(it, q){
  if (!onShelf(it, q)) return false;
  const g = it.genres;
  if (cview.genres.length && !(cview.anyGenre ? cview.genres.some(x => g.includes(x)) : cview.genres.every(x => g.includes(x)))) return false;
  if (cview.notGenres.some(x => g.includes(x))) return false;
  if (TAGS && (cview.tags.length || cview.notTags.length)){
    const t = tagsOf(it.slug);
    if (!cview.tags.every(x => t.includes(x)) || cview.notTags.some(x => t.includes(x))) return false;
  }
  if (cview.state !== "all" && (cview.state === "full") !== it.full) return false;
  if (cview.min && !(it.latest >= cview.min)) return false;
  if (cview.max && !(it.latest && it.latest <= cview.max)) return false;
  if (cview.arOnly && !it.ar) return false;
  return !q || it.key.includes(q) || it.akey.includes(q) || (it.arKey && it.arKey.includes(q));
}
function reshow(){ cview.shown = 40; saveCview(); renderCatalog(); }
// a chip with three states: ignored, required, excluded
function triChip(label, value, inKey, outKey, after){
  const inc = cview[inKey].includes(value), exc = cview[outKey].includes(value);
  const b = btn("chip list" + (exc ? " exclude" : ""), (exc ? "بدون " : "") + label, () => {
    cview[inKey] = cview[inKey].filter(x => x !== value); cview[outKey] = cview[outKey].filter(x => x !== value);
    if (inc) cview[outKey].push(value); else if (!exc) cview[inKey].push(value);
    reshow(); if (after) after();
  });
  b.setAttribute("aria-pressed", inc); return b;
}
function activeCount(){ return cview.genres.length + cview.notGenres.length + cview.tags.length + cview.notTags.length + (cview.state !== "all") + !!cview.min + !!cview.max + !!cview.arOnly + !!cview.origin + !!cview.minRate; }
function clearFilters(){ Object.assign(cview, {genres: [], notGenres: [], anyGenre: false, tags: [], notTags: [], state: "all", min: 0, max: 0, arOnly: false, cat: "", lead: "", origin: "", minRate: 0, onlyNew: ""}); }

// how many novels the filter in force leaves, without drawing them
function resultCount(){ const hidden = hiddenSet(), keep = mineIdx; mineIdx = buildMine(); let n = 0; catBy.slug.forEach(it => { if (!hidden.has(it.slug) && passes(it, "") && !(cview.hideMine && inLibrary(it))) n++; }); mineIdx = keep; return n; }
function catFilterSheet(){
  const f = sheet("فلترة الفهرس"); const body = el("div", "f-body"); f.appendChild(body);
  let genresOpen = cview.genres.length + cview.notGenres.length > 0;
  const paint = () => {
    body.innerHTML = "";
    if ((meta.presets || []).length){
      body.appendChild(el("p", "section-title", "فلاتري المحفوظة")); const list = el("div", "list-opt");
      meta.presets.forEach(p => { const row = el("div", "h-row"); row.append(btn("h-info", p.name, () => { usePreset(p); back(); }), btn("btn danger", "حذف", async () => { await dropPreset(p); paint(); })); list.appendChild(row); });
      body.appendChild(list);
    }
    const select = (label, key, options) => { const s = document.createElement("select"); options.forEach(([v, t]) => { const o = el("option", "", t); o.value = v; s.appendChild(o); }); s.value = cview[key]; s.onchange = () => { cview[key] = key === "state" || key === "origin" ? s.value : +s.value; reshow(); paint(); }; const l = el("label", "f", label); l.appendChild(s); return l; };
    const sizes = [0, 50, 100, 300, 500, 1000, 2000];
    const two = el("div", "two"); two.append(select("أقل عدد فصول", "min", sizes.map(v => [v, v || "بلا حد"])), select("أكثر عدد فصول", "max", sizes.map(v => [v, v || "بلا حد"]))); body.appendChild(two);
    body.appendChild(select("الحالة", "state", [["all", "كل الحالات"], ["ongoing", "مستمرة"], ["full", "مكتملة"]]));
    if (CLASS){ const t2 = el("div", "two"); t2.append(select("الأصل", "origin", [["", "الكل"], ["t", "مترجمة"], ["c", "صينية"], ["k", "كورية"], ["j", "يابانية"], ["e", "مكتوبة بالإنجليزية"]]), select("أقل تقييم", "minRate", [[0, "بلا حد"], [3.5, "3.5"], [4, "4"], [4.3, "4.3"], [4.6, "4.6"]])); body.appendChild(t2); }
    const toggle = (label, key) => { const b = btn("shelf-toggle", label, () => { cview[key] = !cview[key]; reshow(); paint(); }); b.setAttribute("aria-pressed", !!cview[key]); return b; };
    const tg = el("div", "grid-opts"); tg.append(toggle("إخفاء ما في مكتبتي", "hideMine"), toggle("المترجمة للعربية فقط", "arOnly")); body.appendChild(tg);
    body.appendChild(el("p", "small", "في الأنواع والوسوم: ضغطة للاشتراط، وثانية للاستبعاد، وثالثة للإلغاء."));
    if (!TAGS) body.appendChild(el("p", "small", "لم تُجمع الوسوم بعد. تظهر هنا بعد أول تشغيل لجمعها."));
    else {
      const have = new Set(Object.values(TAGS.items).flat().map(i => TAGS.tags[i])), listed = new Set(TAG_GROUPS.flatMap(g => g[1]));
      [...TAG_GROUPS, ["وسوم أخرى", TAGS.tags.filter(t => !listed.has(t))]].forEach(([name, list]) => {
        const some = list.filter(t => have.has(t)); if (!some.length) return;
        body.appendChild(el("p", "section-title", name)); const box = el("div", "chips wrap-chips");
        some.forEach(t => box.appendChild(triChip(tagLabel(t), t, "tags", "notTags", paint))); body.appendChild(box);
      });
    }
    // the site's own genre names, for a finer cut than the shelves
    const more = el("details", "alt"); more.open = genresOpen; more.ontoggle = () => genresOpen = more.open; more.appendChild(el("summary", "", "كل الأنواع كما يسميها الموقع"));
    const gr = el("div", "chips wrap-chips"); CAT.genres.slice().sort().forEach(g => gr.appendChild(triChip(g, g, "genres", "notGenres", paint))); more.append(toggle("يكفي أيّ نوع منها", "anyGenre"), gr); body.appendChild(more);
    const name = document.createElement("input"); name.placeholder = "اسم للفلتر الحالي"; body.appendChild(name);
    const acts = el("div", "acts");
    acts.append(btn("btn", "احفظه", async () => { const v = name.value.trim(); if (!v){ name.focus(); return; }
        await keepPreset(v, filtersNow()); paint(); }));
    body.appendChild(acts);
    const foot = el("div", "sheet-foot"), n = resultCount();
    foot.append(btn("btn primary", "اعرض " + n.toLocaleString("ar") + " رواية", () => back()), btn("btn", "امسح", () => { clearFilters(); reshow(); paint(); })); body.appendChild(foot);
  };
  paint();
}

async function hideFromCatalog(it){
  await setMeta("discHide", [...new Set([...(meta.discHide || []), it.slug])]); renderCatalog();
  toast("لن تظهر لك «" + it.title + "»", "تراجع", async () => { await setMeta("discHide", (meta.discHide || []).filter(s => s !== it.slug)); renderCatalog(); });
}

function renderCatalog(){
  const list = $("#list"); list.innerHTML = "";
  const box = $("#catControls"); box.innerHTML = "";
  if (!CAT){ const e = el("div", "empty"); e.append(el("b", "", navigator.onLine ? "جارٍ تحميل الفهرس…" : "الفهرس يحتاج إنترنت أول مرة"), el("span", "", "بعدها يبقى محفوظًا في جهازك ويتحدّث حين تتصل.")); list.appendChild(e); return; }
  loadExtras().then(changed => { if (changed && tab === "cat") renderCatalog(); });
  const mode = ["trending","rising"].includes(cview.sort) ? cview.sort : "all", n = activeCount();
  // first row: filter, order, discover
  const row = el("div", "bar-row cat-row"), so = document.createElement("select"); so.setAttribute("aria-label", "الترتيب");
  [["rank", "الأكثر قراءة"], ["trending", "رائج الآن"], ["rising", "صاعدة"], ["rating", "الأعلى تقييمًا"], ["forYou", "مقترحة لك"], ["chapters", "الأكثر فصولًا"], ["name", "الاسم"]].forEach(([v, t]) => { const o = el("option", "", t); o.value = v; so.appendChild(o); });
  so.value = cview.sort; so.onchange = () => { cview.sort = so.value; reshow(); };
  const l = el("label", "sort"); l.appendChild(so);
  row.append(btn("pill" + (n ? " on" : ""), n ? "الفلترة (" + n + ")" : "الفلترة", catFilterSheet), l, btn("pill", "✨ اكتشف", discoverPage)); box.appendChild(row);
  // second row: hot now, the lead, the shelves
  const shelves = shelfBar(mode); box.appendChild(shelves); shelves.scrollLeft = shelfScroll;
  // the genres and tags in force, removable in one tap; no row when there are none
  if (cview.genres.length + cview.notGenres.length + cview.tags.length + cview.notTags.length){
    const chips = el("div", "chips");
    [["genres", x => x], ["notGenres", x => x], ["tags", tagLabel], ["notTags", tagLabel]].forEach(([k, label]) => cview[k].forEach(v => {
      const exc = k.startsWith("not");
      chips.appendChild(btn("chip list" + (exc ? " exclude" : ""), (exc ? "بدون " : "") + label(v) + " ✕", () => { cview[k] = cview[k].filter(x => x !== v); reshow(); }));
    }));
    chips.appendChild(btn("chip list add", "امسح", () => { clearFilters(); reshow(); })); box.appendChild(chips);
  }
  followBar(box);

  const q = KEY(cview.q); mineIdx = buildMine();
  if (isHome() || mode === "trending"){ if (mode === "trending") drawTrending(list); else drawHome(list); mineIdx = null; return; }
  const hidden = hiddenSet();
  let items = CAT.items.map(r => catBy.slug.get(r[0])).filter(it => !hidden.has(it.slug) && passes(it, q));
  if (cview.hideMine) items = items.filter(it => !inLibrary(it));
  if (cview.onlyNew){ const p = (meta.presets || []).find(x => x.name === cview.onlyNew), fresh = new Set(p ? presetNews(p) || [] : []); items = items.filter(it => fresh.has(it)); }
  const trend = trendIndex();
  let note = (CLASS && !cview.cat && !q && mode === "all" ? "الفانفيك في فئته وحده · " : "") + "الفهرس من novelping.com · فصوله تحدّثت " + ago(Date.parse(chaptersAsOf()));
  if (mode === "rising"){
    const place = new Map((CAT.rising || []).map((s, i) => [s, i]));
    items = items.filter(it => place.has(it.slug)).sort((a, b) => place.get(a.slug) - place.get(b.slug));
    note = CAT.rising ? "أكثر ما تقدّم في ترتيب القراءة منذ التحديث السابق." : "تظهر بعد تحديثين للفهرس.";
  }
  else if (cview.sort === "forYou"){ const sc = forYouScore(); items = items.filter(it => suits(it) && sc(it) > 0).sort((a, b) => sc(b) - sc(a)); }
  else if (cview.sort === "rating"){ const r = new Map(items.map(it => [it, fairRating(classOf(it.slug))])); items = items.filter(it => r.get(it)).sort((a, b) => r.get(b) - r.get(a)); }
  else if (cview.sort === "chapters") items.sort((a, b) => b.latest - a.latest);
  else if (cview.sort === "name") items.sort((a, b) => a.title.localeCompare(b.title));
  list.appendChild(el("p", "small cat-meta", items.length.toLocaleString("ar") + " رواية · " + note));
  if (!items.length){ const e = el("div", "empty"); e.append(el("b", "", "لا نتائج"), el("span", "", "خفّف الفلترة أو غيّر البحث.")); list.appendChild(e); mineIdx = null; return; }
  const frag = document.createDocumentFragment();
  items.slice(0, cview.shown).forEach(it => {
    const c = catCard(it); const t = trend.get(it.slug);
    if (t) c.querySelector(".body").insertBefore(el("p", "small hot", "رائجة في " + t.sites.map(s => TREND_NAMES[s] || s).join("، ")), c.querySelector(".acts"));
    swipeAway(c, "x", () => hideFromCatalog(it));
    frag.appendChild(c);
  });
  list.appendChild(frag);
  if (items.length > cview.shown) list.appendChild(btn("btn more", "عرض المزيد (" + (items.length - cview.shown) + ")", () => { cview.shown += 60; renderCatalog(); }));
  mineIdx = null;
}

/* ---------- «روايات مشابهة»: shared tags and genres (the rare ones count more) and the same author ---------- */
let weights = null;
function weighing(){
  if (weights && weights.cat === CAT && weights.tags === TAGS) return weights;
  const g = new Map(), t = new Map();
  catBy.slug.forEach(it => { it.genres.forEach(x => g.set(x, (g.get(x) || 0) + 1)); tagsOf(it.slug).forEach(x => t.set(x, (t.get(x) || 0) + 1)); });
  const idf = m => new Map([...m].map(([k, v]) => [k, Math.log(catBy.slug.size / v)]));
  return weights = {cat: CAT, tags: TAGS, g: idf(g), t: idf(t)};
}
// base: a catalog item, or {genres, author} for a library novel the catalog does not know
function similarTo(base, count = 8){
  if (!CAT) return [];
  const w = weighing(), genres = new Set(base.genres || []), tags = new Set(base.slug ? tagsOf(base.slug) : []);
  const author = KEY(base.author || ""), hidden = hiddenSet();
  const out = [], mine = classOf(base.slug);
  catBy.slug.forEach(it => {
    if (it.slug === base.slug || hidden.has(it.slug) || !suits(it) || (base.key && it.key === base.key)) return;
    let s = 0, shared = 0;
    it.genres.forEach(x => { if (genres.has(x)){ s += w.g.get(x) || 0; shared++; } });
    let st = 0; if (tags.size) tagsOf(it.slug).forEach(x => { if (tags.has(x)){ st += w.t.get(x) || 0; shared++; } });
    const sameAuthor = author.length > 2 && it.akey === author;
    if (!sameAuthor && shared < Math.min(2, genres.size + tags.size)) return;
    if (!s && !st && !sameAuthor) return;
    // divide by the size of its lists so a novel tagged with everything does not win
    s = (s + 1.5 * st) / Math.sqrt(it.genres.length + (tags.size ? tagsOf(it.slug).length : 0) + 1);
    const c = classOf(it.slug);
    if (mine.cat && mine.cat !== "x") s *= c.cat === mine.cat ? 1.5 : 0.8;
    if (mine.lead !== "u" && c.lead !== "u" && c.lead !== mine.lead) s *= 0.5;
    out.push([it, (s + (sameAuthor ? 6 : 0)) / (1 + it.rank / 20000)]);
  });
  return out.sort((a, b) => b[1] - a[1] || a[0].rank - b[0].rank).slice(0, count).map(x => x[0]);
}
let lastSimilar = {}; // a redraw of the same page fills at once, so the scroll position holds
function similarSection(base){
  const box = el("div", "similar");
  if (!base || !CAT) return box;
  const fill = () => {
    box.innerHTML = ""; mineIdx = buildMine();
    const id = base.slug || base.key, gone = hiddenSet();
    const items = lastSimilar.id === id && lastSimilar.cat === CAT && lastSimilar.tags === TAGS ? lastSimilar.items.filter(it => !gone.has(it.slug)) : similarTo(base);
    lastSimilar = {id, cat: CAT, tags: TAGS, items};
    if (items.length){
      const p = panel("روايات مشابهة"); items.forEach(it => p.appendChild(pickRow(it, () => fill()))); box.appendChild(p);
    }
    mineIdx = null;
  };
  // the first time, after the page is on screen: comparing 28k novels takes a moment on a phone
  if (lastSimilar.id === (base.slug || base.key)) fill(); else setTimeout(fill, 30);
  return box;
}
