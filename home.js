"use strict";
/* The catalog's front page, laid out like webnovel on a phone: panels of covers, a numbered hot list, and shelves
   shown as tiles. It opens when nothing is searched or filtered; «كل الفهرس» leads to the plain list. */

const isHome = () => !cview.all && !cview.onlyNew && cview.sort === "rank" && !cview.cat && !cview.q.trim() && !activeCount();
const TREND_NAMES = {novelping: "نوفل بينج", novelfull: "نوفل فل"};
const day0 = d => Date.parse((d || "") + "T00:00Z");
// entered the hot list within the last two days of collecting
const newlyHot = e => !!(e && e.d && TREND && day0(TREND.updatedAt.slice(0, 10)) - day0(e.d) < 2 * 86400000);
const hotSite = () => TREND && TREND.sources[cview.trendSite] ? cview.trendSite : "novelping";

// the site's own order, your novels included: hiding them would make its numbers wrong
function hotList(site){
  const hidden = hiddenSet(), t = trendIndex();
  return [...catBy.slug.values()].filter(it => t.has(it.slug) && site in t.get(it.slug).at && !hidden.has(it.slug)).sort((a, b) => t.get(a.slug).at[site] - t.get(b.slug).at[site]);
}
const leadOk = it => !cview.lead || classOf(it.slug).lead === cview.lead;

function thumb(it){
  const c = el("span", "thumb"), im = document.createElement("img"); im.src = npCover(it.slug); im.alt = ""; im.loading = "lazy";
  im.onerror = () => { im.remove(); c.textContent = it.title.charAt(0); }; c.appendChild(im); return c;
}
// one line of a ranking: number, cover, name, what it is
function rankRow(it, place, e){
  const b = btn("rank-row", "", () => catDetail(it)), k = classOf(it.slug), body = el("span", "rank-body");
  const t = el("span", "rank-title", it.title); t.dir = "auto"; body.appendChild(t);
  body.appendChild(el("span", "small", [k.cat && k.cat !== "x" ? SHELF[k.cat] : it.genres[0], it.latest ? it.latest.toLocaleString("ar") + " فصل" : "", it.full ? "مكتملة" : ""].filter(Boolean).join(" · ")));
  const side = el("span", "rank-side"); if (newlyHot(e)) side.appendChild(el("span", "tag shelf", "جديدة")); if (inLibrary(it)) side.appendChild(el("span", "small", "عندك ✓"));
  b.append(el("span", "rank-no" + (place <= 3 ? " top" : ""), String(place)), thumb(it), body, side); return b;
}
// a compact line with its own add button
function pickRow(it, after){
  const r = el("div", "pick-row"); r.dataset.slug = it.slug; const open = btn("pick-open", "", () => catDetail(it)), k = classOf(it.slug), body = el("span", "rank-body"), mine = inLibrary(it);
  const t = el("span", "rank-title", it.title); t.dir = "auto"; body.append(t, el("span", "small", [k.cat && k.cat !== "x" ? SHELF[k.cat] : it.genres[0], it.latest ? it.latest.toLocaleString("ar") + " فصل" : "", k.votes >= 5 ? "★ " + k.rating.toFixed(1) : ""].filter(Boolean).join(" · ")));
  open.append(thumb(it), body);
  r.append(open, mine ? btn("btn", "✓", () => detail(mine.key), "في مكتبتك، افتحها") : btn("btn", "+", () => addFromCatalog(it, after), "أضف " + it.title)); return r;
}
function coverTile(it, sub){
  const b = btn("tile", "", () => catDetail(it)), t = el("span", "tile-title", it.title); t.dir = "auto";
  b.append(thumb(it), t); if (sub) b.appendChild(el("span", "small", sub)); return b;
}
function panel(title, action, fn){
  const p = el("section", "panel"), h = el("div", "panel-head"); h.appendChild(el("h2", "", title));
  if (action) h.appendChild(btn("link", action, fn)); p.appendChild(h); return p;
}
function rail(items, sub){ const r = el("div", "rail"); items.forEach(it => r.appendChild(coverTile(it, sub && sub(it)))); return r; }

let homePick = null; // «قد تناسبك» stays put until you ask for others
function drawHome(list){
  const go = change => { Object.assign(cview, change); reshow(); window.scrollTo(0, 0); };
  const hidden = hiddenSet(), t = trendIndex();
  const hot = hotList("novelping"), shown = hot.filter(leadOk);
  if (shown.length){
    const p = panel("🔥 رائج الآن في نوفل بينج", "القائمة كلها", () => go({sort: "trending", trendSite: "novelping"}));
    shown.slice(0, 5).forEach(it => p.appendChild(rankRow(it, t.get(it.slug).at.novelping + 1, t.get(it.slug))));
    p.appendChild(el("p", "small", "تحدّثت " + ago(Date.parse(TREND.updatedAt)))); list.appendChild(p);
    const entered = shown.filter(it => newlyHot(t.get(it.slug)));
    if (entered.length >= 3){ const q = panel("دخلت الرائج حديثا"); q.appendChild(rail(entered.slice(0, 20), it => "رقم " + (t.get(it.slug).at.novelping + 1))); list.appendChild(q); }
  }
  followPanel(list);
  // picked once and kept: working out the pool goes through the whole catalog
  const sig = cview.lead + "|" + !!tasteMemo.taste + !!TAGS + !!CLASS;
  if (!homePick || homePick.sig !== sig || homePick.items.some(it => catBy.slug.get(it.slug) !== it || !suits(it) || hidden.has(it.slug) || inLibrary(it))){ const pool = discPoolFor(leadOk); homePick = {sig, items: pool.length >= 8 ? discPick(pool, 8) : []}; homePick.sig = cview.lead + "|" + !!tasteMemo.taste + !!TAGS + !!CLASS; }
  if (homePick.items.length){
    const p = panel(lib().length ? "قد تناسبك" : "من الأكثر قراءة", "بدّل ⟳", () => { homePick = null; const y = window.scrollY; renderCatalog(); window.scrollTo(0, y); });
    p.appendChild(btn("link", wantsLine(), wantsSheet));
    const g = el("div", "cover-grid"), taste = learnTaste(); homePick.items.forEach(it => { const why = taste && fitTraits(itemTraits(it), taste).good[0]; g.appendChild(coverTile(it, why ? why.label : "")); }); p.appendChild(g);
    const left = unexplained().length; if (left >= 3) p.appendChild(btn("link", "تركت " + left + " رواية. أخبرني لماذا فتتحسن الاقتراحات", whyRound)); list.appendChild(p);
  }
  const added = ((FRESH && FRESH.new) || []).map(r => catBy.slug.get(r[0])).filter(it => it && !hidden.has(it.slug) && !inLibrary(it));
  if (added.length >= 3){ const p = panel("أضيفت إلى الفهرس حديثا"); p.appendChild(rail(added.slice(-20).reverse(), it => it.latest ? it.latest + " فصل" : "")); list.appendChild(p); }
  if (CLASS){
    const p = panel("الفئات"), g = el("div", "shelf-grid"), two = new Map();
    for (const r of CAT.items){ const it = catBy.slug.get(r[0]), c = classOf(it.slug).cat; if (!c || !leadOk(it) || hidden.has(it.slug)) continue; const a = two.get(c) || []; if (a.length < 2){ a.push(it); two.set(c, a); } }
    SHELVES.filter(([v]) => v !== "x" && two.has(v)).forEach(([v, label]) => { const b = btn("shelf-tile", "", () => go({cat: v})), pics = el("span", "pair"); two.get(v).slice().reverse().forEach(it => pics.appendChild(thumb(it))); b.append(pics, el("span", "", label)); g.appendChild(b); });
    p.appendChild(g); list.appendChild(p);
  }
  list.appendChild(btn("btn more", "كل الفهرس (" + CAT.items.length.toLocaleString("ar") + ")", () => go({all: true})));
}
function drawTrending(list){
  const site = hotSite(), t = trendIndex(), items = hotList(site).filter(it => passes(it, KEY(cview.q)));
  const p = panel("رائج الآن"), seg = el("div", "seg");
  Object.keys((TREND && TREND.sources) || {}).filter(s => TREND_NAMES[s]).forEach(s => { const b = btn("", TREND_NAMES[s], () => { cview.trendSite = s; reshow(); }); b.setAttribute("aria-pressed", s === site); seg.appendChild(b); });
  p.querySelector(".panel-head").appendChild(seg);
  const entered = items.filter(it => newlyHot(t.get(it.slug))).length;
  p.appendChild(el("p", "small", TREND ? "بترتيب الموقع نفسه · تحدّثت " + ago(Date.parse(TREND.updatedAt)) + (entered ? " · دخلها حديثا " + entered : "") : "لم تُجمع قوائم الرائج بعد."));
  if (!items.length && TREND) p.appendChild(el("p", "sub", "لا نتائج. خفّف الفلترة أو غيّر البحث."));
  items.forEach(it => { const r = rankRow(it, t.get(it.slug).at[site] + 1, t.get(it.slug)); swipeAway(r, "x", () => hideFromCatalog(it)); p.appendChild(r); });
  list.appendChild(p);
}

/* ---------- saved filters you follow: what has come to match since you last looked ----------
   For each one we keep the novels that matched at the last look (as numbers, on this device only). A novel is new when it
   matches and was not among them: just listed, long enough by now, finished, or tagged since. */
const slugNo = slug => { let h = 5381; for (let i = 0; i < slug.length; i++) h = (Math.imul(h, 33) + slug.charCodeAt(i)) >>> 0; return h; };
const filtersNow = () => { const f = {}; FILTER_KEYS.forEach(k => f[k] = Array.isArray(cview[k]) ? [...cview[k]] : cview[k]); if (["trending", "rising"].includes(f.sort)) f.sort = "rank"; return f; };
function usePreset(p, onlyNew){ clearFilters(); FILTER_KEYS.forEach(k => { if (k in p.filters) cview[k] = Array.isArray(p.filters[k]) ? [...p.filters[k]] : p.filters[k]; }); cview.onlyNew = onlyNew ? p.name : ""; cview.all = true; reshow(); window.scrollTo(0, 0); }
// every catalog novel a saved filter lets through; the screen's own filter is put back after
function presetMatches(p){
  const now = {...cview}; clearFilters(); FILTER_KEYS.forEach(k => { if (k in p.filters) cview[k] = p.filters[k]; }); cview.sort = "rank";
  try { return CAT.items.map(r => catBy.slug.get(r[0])).filter(it => passes(it, "")); } finally { Object.assign(cview, now); }
}
const ready = () => CAT && TAGS && CLASS; // before the tags arrive everything would look new later
const newsMemo = new Map();
function presetNews(p){
  if (!ready()) return null; const seen = (meta.presetSeen || {})[p.name], m = newsMemo.get(p.name), stamp = chaptersAsOf() + TAGS.updatedAt + CLASS.updatedAt + lib().length + ":" + hiddenSet().size + ":" + wants().avoid + (AVOID ? AVOID.updatedAt : "");
  if (m && m.seen === seen && m.stamp === stamp && m.filters === p.filters) return m.items;
  const all = presetMatches(p); if (!seen){ markSeenPreset(p, all); return []; }
  const known = new Set(seen), hidden = hiddenSet(), keep = mineIdx; mineIdx = buildMine();
  const items = all.filter(it => !known.has(slugNo(it.slug)) && !hidden.has(it.slug) && !unwanted(it.slug) && !inLibrary(it)); mineIdx = keep;
  newsMemo.set(p.name, {seen, stamp, filters: p.filters, items}); return items;
}
const markSeenPreset = (p, all = presetMatches(p)) => setMeta("presetSeen", {...meta.presetSeen, [p.name]: Uint32Array.from(all, it => slugNo(it.slug))});
async function keepPreset(name, filters){
  const p = {name, filters}; await setMeta("presets", [...(meta.presets || []).filter(x => x.name !== name), p]); const rest = {...meta.presetSeen}; delete rest[name]; await setMeta("presetSeen", rest); if (ready()) await markSeenPreset(p); return p;
}
async function dropPreset(p){ await setMeta("presets", (meta.presets || []).filter(x => x !== p)); const rest = {...meta.presetSeen}; delete rest[p.name]; await setMeta("presetSeen", rest); }
const flat = v => Array.isArray(v) ? v.slice().sort().join("|") : v === "all" ? "" : v || "";
const sameFilter = (a, b) => FILTER_KEYS.every(k => k === "sort" || flat(a[k]) === flat(b[k]));
// a name from what the filter asks for
function nameFilter(f){
  const parts = [f.cat && SHELF[f.cat], ...(f.tags || []).map(tagLabel), ...(f.genres || []).map(genreLabel), f.lead && (f.lead === "m" ? "بطل" : "بطلة"), f.origin && ORIGIN[f.origin], f.state === "full" ? "مكتملة" : f.state === "ongoing" ? "مستمرة" : "", f.min ? "فوق " + f.min + " فصل" : "", f.minRate ? "★ " + f.minRate : ""].filter(Boolean).slice(0, 4);
  const not = [...(f.notTags || []).map(tagLabel), ...(f.notGenres || []).map(genreLabel)].slice(0, 2); return (parts.join("، ") + (not.length ? (parts.length ? " " : "") + "بلا " + not.join(" ولا ") : "")).trim() || "فلتري";
}
// under the filter in force: follow it, or say you have looked through what is new
function followBar(box){
  if (cview.onlyNew){
    const p = (meta.presets || []).find(x => x.name === cview.onlyNew); if (!p) return; const r = el("div", "chips");
    r.append(btn("chip list add", "✓ راجعتها كلها", async () => { await markSeenPreset(p); clearFilters(); cview.all = false; reshow(); toast("لن يظهر في «" + p.name + "» إلا ما يأتي بعد الآن"); }), btn("chip list", "كل نتائج الفلتر", () => usePreset(p))); box.appendChild(r); return;
  }
  if (!(activeCount() || cview.cat) || ["trending", "rising"].includes(cview.sort)) return;
  const f = filtersNow(); if ((meta.presets || []).some(p => sameFilter(p.filters, f))) return;
  const r = el("div", "chips"); r.appendChild(btn("chip list add", "+ تابع هذا الفلتر", async () => { let name = nameFilter(f), i = 2; while ((meta.presets || []).some(p => p.name === name)) name = nameFilter(f) + " " + i++; await keepPreset(name, f); renderCatalog(); toast("سيظهر الجديد فيه في رئيسية الفهرس", "تراجع", async () => { await dropPreset(meta.presets.find(p => p.name === name)); renderCatalog(); }); })); box.appendChild(r);
}
// three filters made from what you keep and what you leave
function readyFilters(){
  const taste = learnTaste(); if (!taste || !TAGS) return [];
  const tags = [...taste].filter(([k, e]) => k.startsWith("t:") && !/-protagonist$/.test(k) && e.n >= 4).map(([k, e]) => [k.slice(2), e]);
  // what you leave most, by the site's genres (seen in many of your novels)
  const names = new Map(CAT.genres.map(g => [g.toLowerCase(), g]));
  const bad = [...taste].filter(([k, e]) => k.startsWith("g:") && names.has(k.slice(2)) && e.n >= 10 && e.w < -0.2 && e.kept / e.n < 0.4).sort((a, b) => a[1].w - b[1].w).slice(0, 2).map(([k]) => names.get(k.slice(2)));
  const base = {genres: [], notGenres: bad, anyGenre: false, tags: [], notTags: [], state: "all", min: wants().min, max: 0, arOnly: false, sort: "rank", cat: "", lead: "", origin: "", minRate: 0};
  return tags.filter(([, e]) => e.w > 0.05).sort((a, b) => b[1].w * Math.sqrt(b[1].n) - a[1].w * Math.sqrt(a[1].n)).slice(0, 3).map(([k]) => ({...base, tags: [k]}));
}
function followPanel(list){
  if (!ready()) return; const presets = meta.presets || [];
  if (presets.length){
    const p = panel("جديد في فلاترك"), rows = presets.map(x => [x, presetNews(x) || []]).sort((a, b) => b[1].length - a[1].length);
    rows.forEach(([x, news]) => { const b = btn("opt", "", () => usePreset(x, news.length > 0)), t = el("span", "", x.name); b.append(t, Object.assign(el("span", news.length ? "new-ch" : "", news.length ? "+" + news.length : "لا جديد"), {dir: news.length ? "ltr" : "rtl"})); p.appendChild(b); });
    const top = rows.find(r => r[1].length); if (top) p.appendChild(rail(top[1].slice(0, 15), it => it.latest ? it.latest + " فصل" : "")); list.appendChild(p); return;
  }
  const some = readyFilters(); if (!some.length) return;
  const p = panel("تابع ما يهمك"); p.appendChild(el("p", "small", "فلاتر من ذوقك. تابع ما يعجبك منها، فيظهر هنا كل جديد يناسبه."));
  some.forEach(f => { const r = el("div", "pick-row"), open = btn("pick-open one", "", () => usePreset({name: "", filters: f})); open.appendChild(el("span", "rank-title", nameFilter(f))); r.append(open, btn("btn wide-add", "تابع", async () => { await keepPreset(nameFilter(f), f); renderCatalog(); })); p.appendChild(r); });
  list.appendChild(p);
}
