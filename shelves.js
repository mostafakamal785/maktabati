"use strict";
/* Where to read a novel, and which shelf it sits on.
   Reading: novelping, the site that used to be novelbin.com (closed in 2026, then novelarrow, then novelping),
   with the open Arabic translation beside it while it is ahead of you. webnovel locks its chapters, so it is
   never offered as a place to read.
   Shelves: catalog/class.json gives each novel one main category, a lead and an origin (see classify.py). */

/* ---------- reading sites ---------- */
const onSite = (u, name) => { try { return new RegExp("(^|\\.)" + name + "\\.[a-z]+$", "i").test(new URL(u).hostname); } catch(e){ return false; } };
const CLOSED = ["novelbin", "novelarrow", "webnovel"]; // gone, or locked
// the site renames itself now and then: meta.siteTpl holds its new address, learnt from one pasted link
const SITE_TPL = "https://novelping.com/book/{slug}";
const siteTpl = () => meta.siteTpl || SITE_TPL;
const siteName = () => new URL(siteTpl()).hostname.replace(/^www\./, "").split(".")[0];
const npUrl = slug => siteTpl().replace("{slug}", slug);
// a novel the catalog does not know is not on the site, so look for it everywhere
const searchUrl = title => "https://www.google.com/search?q=" + encodeURIComponent(title.replace(/\([^)]*\)/g, "").trim() + " novel read online");
// base: {slug, ar (its row in arabic.json), chapter, urls (links saved on the novel)}
function readSites(base){
  const out = [], urls = (base.urls || []).filter(u => isHttp(u) && !isChapterLink(u) && !CLOSED.some(s => onSite(u, s)));
  if (base.slug) out.push({site: "main", label: siteName(), url: npUrl(base.slug)});
  if (base.ar && base.ar[5] > (base.chapter || 0)) out.push({site: "kol", label: "بالعربية حتى الفصل " + base.ar[5], url: kolUrl(base.ar[0])});
  // a site you saved yourself; a novelping link counts only when the catalog does not know the novel
  urls.forEach(u => { if (!(base.slug && onSite(u, "novelping")) && !out.some(s => s.url === u)) out.push({site: "own", label: new URL(u).hostname.replace(/^www\./, ""), url: u}); });
  if (meta.readSite === "kol"){ const i = out.findIndex(s => s.site === "kol"); if (i > 0) out.unshift(out.splice(i, 1)[0]); }
  return out;
}
const sitesOf = n => { const c = catFor(n); return readSites({slug: c && c.slug, ar: arFor(n), chapter: Number(n.chapter) || 0, urls: [n.url]}); };
// the main site's page, else a link you saved, else a web search; never the Arabic one unless you chose it
const mainUrl = n => { const s = sitesOf(n), m = meta.readSite === "kol" ? s[0] : s.find(x => x.site !== "kol"); return m ? m.url : searchUrl(n.title); };
// where «أكمل» goes: the exact chapter you last opened, unless its site is gone
function chapterLink(n){
  const u = n.lastChapterUrl; if (!u) return "";
  const moved = onSite(u, "novelping") && siteName() !== "novelping";
  return moved || !isChapterLink(u) || CLOSED.some(s => onSite(u, s)) ? mainUrl(n) : u;
}
function siteSelect(){
  const box = el("div", "acts"), s = document.createElement("select");
  [["", siteName()], ["kol", "العربي أولًا حين يوجد"]].forEach(([v, t]) => { const o = el("option", "", t); o.value = v; s.appendChild(o); });
  s.value = meta.readSite === "kol" ? "kol" : ""; s.onchange = async () => { await setMeta("readSite", s.value); render(); toast("تغيّر موقع القراءة"); };
  const l = el("label", "sort"); l.append(el("span", "", "موقع القراءة"), s);
  box.append(l, btn("btn", "تغيّر عنوان الموقع؟", () => { back(); setTimeout(moveSheet, 60); })); return box;
}
// "https://new.site/novel/shadow-slave" -> "https://new.site/novel/{slug}"; "" when no catalog novel is in it
function tplFrom(u){
  try {
    const x = new URL(u.trim()); if (!/^https?:$/.test(x.protocol)) return "";
    const parts = x.pathname.split("/"), i = parts.findIndex(p => p && catBy.slug.has(decodeURIComponent(p)));
    return i < 0 ? "" : x.origin + parts.slice(0, i).join("/") + "/{slug}";
  } catch(e){ return ""; }
}
function moveSheet(){
  const f = sheet("انتقل موقع القراءة؟");
  f.appendChild(el("p", "small", "افتح أي رواية في العنوان الجديد، والصق رابط صفحتها هنا، فتنتقل إليه كل روابط القراءة."));
  const i = document.createElement("input"); i.type = "url"; i.dir = "ltr"; i.placeholder = "https://…"; const l = el("label", "f", "الرابط"); l.appendChild(i); f.appendChild(l);
  const acts = el("div", "acts");
  acts.appendChild(btn("btn primary", "انقل الروابط", async () => {
    const t = tplFrom(i.value); if (!t){ toast("لم أجد في الرابط رواية يعرفها الفهرس، جرّب رواية أخرى"); return; }
    await setMeta("siteTpl", t); back(); render(); toast("صارت القراءة على " + siteName()); }));
  if (meta.siteTpl) acts.appendChild(btn("btn", "رجوع إلى novelping", async () => { await setMeta("siteTpl", ""); back(); render(); toast("عادت الروابط إلى novelping"); }));
  f.appendChild(acts);
}

/* ---------- shelves ---------- */
let CLASS = null;
const SHELVES = [["f", "فانتازيا"], ["e", "شرقي وزراعة"], ["u", "معاصر"], ["r", "رومانسي"], ["g", "ألعاب"], ["s", "خيال علمي"], ["i", "تاريخي"], ["h", "رعب"], ["p", "رياضة وحرب"], ["n", "فانفيك"], ["x", "غير مصنفة"]];
const SHELF = Object.fromEntries(SHELVES);
const ORIGIN = {e: "مكتوبة بالإنجليزية", c: "صينية", k: "كورية", j: "يابانية", t: "مترجمة"};
// {cat, lead, origin, est, rating, votes}; empty strings while class.json is not there yet
function classOf(slug){
  const v = CLASS && slug ? CLASS.items[slug] : null; if (!v) return {cat: "", lead: "u", origin: "u", est: false, rating: 0, votes: 0};
  const code = typeof v === "string" ? v : v[0];
  return {cat: code[0], lead: code[1], origin: code[2], est: code[3] === "~", rating: typeof v === "string" ? 0 : v[1] / 10, votes: typeof v === "string" ? 0 : v[2]};
}
const classOfNovel = n => classOf((catFor(n) || {}).slug);
// a rating from a handful of votes is pulled towards the average, so 5.0 from two readers does not lead
const fairRating = c => c.votes ? (c.rating * c.votes + 4 * 60) / (c.votes + 60) : 0;
function shelfLine(slug){
  const c = classOf(slug); if (!c.cat) return null;
  const parts = [];
  if (c.cat !== "x") parts.push((c.est ? "≈ " : "") + SHELF[c.cat]);
  if (c.lead !== "u") parts.push(c.lead === "m" ? "بطل" : "بطلة");
  if (ORIGIN[c.origin]) parts.push(ORIGIN[c.origin]);
  const it = catBy.slug.get(slug); if (it && it.latest && it.latest < wants().min && longEnough(slug, it.latest)) parts.push("فصول طويلة");
  if (stalled(it)) parts.push("⏸ متوقفة عن النشر");
  if (c.votes) parts.push("★ " + c.rating.toFixed(1) + " (" + c.votes.toLocaleString("ar") + ")");
  return parts.length ? el("p", "small shelf-line", parts.join(" · ")) : null;
}

/* ---------- tags, grouped by the question they answer ---------- */
const TAG_GROUPS = [
  ["كيف تبدأ؟", ["reincarnation", "transmigration", "second-chance", "time-travel", "time-loop", "world-hopping"]],
  ["مصدر القوة", ["system", "level-system", "game-elements", "cultivation", "magic", "sword-and-magic", "sword-wielder", "summoning-magic", "beast-companions", "alchemy", "crafting"]],
  ["البطل", ["overpowered-protagonist", "weak-to-strong", "hidden-abilities", "clever-protagonist", "ruthless-protagonist", "villain", "antihero-protagonist", "revenge", "male-protagonist", "female-protagonist"]],
  ["العالم", ["apocalypse", "academy", "dungeons", "evolution", "virtual-reality", "survival", "dragons", "kingdom-building", "territory-management", "army-building", "sect-development", "farming"]],
  ["العلاقة والإيقاع", ["harem", "harem-seeking-protagonist", "romantic-subplot", "accelerated-growth", "slow-growth-at-start"]],
];
const TAG_AR = {"reincarnation": "تناسخ", "transmigration": "انتقال لعالم آخر", "second-chance": "فرصة ثانية", "time-travel": "سفر عبر الزمن", "time-loop": "حلقة زمنية", "world-hopping": "تنقل بين العوالم",
  "system": "نظام", "level-system": "مستويات", "game-elements": "عناصر ألعاب", "cultivation": "زراعة", "magic": "سحر", "sword-and-magic": "سيف وسحر", "sword-wielder": "حامل سيف", "summoning-magic": "استدعاء", "beast-companions": "رفقاء وحوش", "alchemy": "خيمياء", "crafting": "صناعة",
  "overpowered-protagonist": "بطل خارق القوة", "weak-to-strong": "ضعيف يقوى", "hidden-abilities": "قدرات مخفية", "villain": "شرير", "antihero-protagonist": "بطل رمادي", "revenge": "انتقام", "male-protagonist": "بطل", "female-protagonist": "بطلة",
  "apocalypse": "نهاية العالم", "academy": "أكاديمية", "dungeons": "زنزانات", "evolution": "تطور", "virtual-reality": "واقع افتراضي", "survival": "نجاة", "dragons": "تنانين", "kingdom-building": "بناء مملكة", "territory-management": "إدارة إقليم", "sect-development": "بناء طائفة", "farming": "زراعة أرض",
  "harem-seeking-protagonist": "بطل يسعى للحريم", "clever-protagonist": "بطل ذكي", "ruthless-protagonist": "بطل بلا رحمة", "army-building": "بناء جيش",
  "harem": "حريم", "romantic-subplot": "رومانسية جانبية", "accelerated-growth": "نمو سريع", "slow-growth-at-start": "بداية بطيئة"};
// the site's own genre names, where a reader needs them in Arabic
const GENRE_AR = {"action": "أكشن", "adventure": "مغامرات", "adult": "محتوى للكبار", "smut": "إباحية", "mature": "محتوى ناضج", "ecchi": "إيحاءات", "harem": "حريم", "reverse harem": "حريم معكوس", "comedy": "كوميديا", "drama": "دراما", "fantasy": "فانتازيا", "romance": "رومانسية", "supernatural": "خوارق", "psychological": "نفسية", "tragedy": "مأساة", "mystery": "غموض", "horror": "رعب", "martial arts": "فنون قتالية", "xianxia": "شيانشيا", "xuanhuan": "شوانهوان", "wuxia": "ووشيا", "sci fi": "خيال علمي", "slice of life": "حياة يومية", "school life": "حياة مدرسية", "historical": "تاريخية", "game": "ألعاب", "video games": "ألعاب", "litrpg": "مستويات وإحصاءات", "reincarnation": "تناسخ", "mecha": "آليات", "sports": "رياضة", "military": "عسكرية", "war": "حرب", "urban": "مدينة حديثة", "eastern": "شرقية", "magic": "سحر", "isekai": "انتقال لعالم آخر", "fan fiction": "فانفيك", "josei": "للشابات", "seinen": "للشباب", "shounen": "للفتيان", "shoujo": "للفتيات", "yaoi": "ياوي", "yuri": "يوري"};
const genreLabel = g => GENRE_AR[g.toLowerCase()] || g;
const tagLabel = slug => TAG_AR[slug] || tagName(slug);
// what a card shows under the title: its tags (webnovel's # line), or its genres when it has none
function cardTags(it){
  const t = tagsOf(it.slug).filter(x => x !== "male-protagonist" && x !== "female-protagonist");
  return t.length ? t.slice(0, 4).map(x => "#" + tagLabel(x)) : it.genres.slice(0, 4);
}

/* ---------- the catalog's shelf bar ---------- */
let shelfScroll = 0; // the row is drawn again after every tap; keep it where the finger left it
function shelfBar(mode){
  const row = el("div", "chips"); row.addEventListener("scroll", () => shelfScroll = row.scrollLeft, {passive: true});
  const chip = (label, on, fn) => { const b = btn("chip list", label, () => { fn(); reshow(); }); b.setAttribute("aria-pressed", on); row.appendChild(b); };
  chip("الرئيسية", isHome(), () => { clearFilters(); Object.assign(cview, {sort: "rank", all: false, q: ""}); $("#q").value = ""; });
  chip("🔥 رائج", mode === "trending", () => cview.sort = mode === "trending" ? "rank" : "trending");
  if (!CLASS) return row;
  [["m", "بطل"], ["f", "بطلة"]].forEach(([v, t]) => chip(t, cview.lead === v, () => cview.lead = cview.lead === v ? "" : v));
  SHELVES.forEach(([v, t]) => chip(t, cview.cat === v, () => cview.cat = cview.cat === v ? "" : v));
  return row;
}
// fan fiction has its own shelf: it is left out of the general list, but never out of a search
function onShelf(it, q){
  if (!CLASS) return true;
  const c = classOf(it.slug);
  if (cview.cat ? c.cat !== cview.cat : c.cat === "n" && !q && !["trending","rising"].includes(cview.sort) && !cview.genres.some(g => g.startsWith("Fan Fic"))) return false;
  if (cview.lead && c.lead !== cview.lead) return false;
  if (cview.origin && !(cview.origin === "t" ? "ckjt".includes(c.origin) : c.origin === cview.origin)) return false;
  return !cview.minRate || (c.votes >= 5 && c.rating >= cview.minRate);
}
