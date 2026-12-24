"use strict";
/* The catalog's front page, laid out like webnovel on a phone: panels of covers, a numbered hot list, and shelves
   shown as tiles. It opens when nothing is searched or filtered; «كل الفهرس» leads to the plain list. */

const isHome = () => !cview.all && cview.sort === "rank" && !cview.cat && !cview.q.trim() && !activeCount();
const TREND_NAMES = {novelping: "نوفل بينج", novelfull: "نوفل فل"};
const day0 = d => Date.parse((d || "") + "T00:00Z");
// entered the hot list within the last two days of collecting
const newlyHot = e => !!(e && e.d && TREND && day0(TREND.updatedAt.slice(0, 10)) - day0(e.d) < 2 * 86400000);
const hotSite = () => TREND && TREND.sources[cview.trendSite] ? cview.trendSite : "novelping";

// the site's own order, your novels included: hiding them would make its numbers wrong
function hotList(site){
  const hidden = new Set(meta.discHide || []), t = trendIndex();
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
  const r = el("div", "pick-row"), open = btn("pick-open", "", () => catDetail(it)), k = classOf(it.slug), body = el("span", "rank-body"), mine = inLibrary(it);
  const t = el("span", "rank-title", it.title); t.dir = "auto"; body.append(t, el("span", "small", [k.cat && k.cat !== "x" ? SHELF[k.cat] : it.genres[0], it.latest ? it.latest.toLocaleString("ar") + " فصل" : "", k.votes >= 5 ? "★ " + k.rating : ""].filter(Boolean).join(" · ")));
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
  const hidden = new Set(meta.discHide || []), t = trendIndex();
  const hot = hotList("novelping"), shown = hot.filter(leadOk);
  if (shown.length){
    const p = panel("🔥 رائج الآن في نوفل بينج", "القائمة كلها", () => go({sort: "trending", trendSite: "novelping"}));
    shown.slice(0, 5).forEach(it => p.appendChild(rankRow(it, t.get(it.slug).at.novelping + 1, t.get(it.slug))));
    p.appendChild(el("p", "small", "تحدّثت " + ago(Date.parse(TREND.updatedAt)))); list.appendChild(p);
    const entered = shown.filter(it => newlyHot(t.get(it.slug)));
    if (entered.length >= 3){ const q = panel("دخلت الرائج حديثا"); q.appendChild(rail(entered.slice(0, 20), it => "رقم " + (t.get(it.slug).at.novelping + 1))); list.appendChild(q); }
  }
  const pool = discPoolFor(leadOk);
  if (pool.length >= 8){
    if (!homePick || homePick.lead !== cview.lead || homePick.items.some(it => catBy.slug.get(it.slug) !== it || hidden.has(it.slug))) homePick = {lead: cview.lead, items: discPick(pool, 8)};
    const p = panel(lib().length ? "قد تناسبك" : "من الأكثر قراءة", "بدّل ⟳", () => { homePick = null; const y = window.scrollY; renderCatalog(); window.scrollTo(0, y); });
    const g = el("div", "cover-grid"); homePick.items.forEach(it => g.appendChild(coverTile(it))); p.appendChild(g); list.appendChild(p);
  }
  const added = ((FRESH && FRESH.new) || []).map(r => catBy.slug.get(r[0])).filter(it => it && !hidden.has(it.slug) && !inLibrary(it));
  if (added.length >= 3){ const p = panel("أضيفت إلى الفهرس حديثا"); p.appendChild(rail(added.slice(-20).reverse(), it => it.latest ? it.latest + " فصل" : "")); list.appendChild(p); }
  if (CLASS){
    const p = panel("الفئات"), g = el("div", "shelf-grid"), two = new Map();
    for (const r of CAT.items){ const it = catBy.slug.get(r[0]), c = classOf(it.slug).cat; if (!c || !leadOk(it)) continue; const a = two.get(c) || []; if (a.length < 2){ a.push(it); two.set(c, a); } }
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
