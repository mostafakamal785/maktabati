"use strict";
/* Where to read a novel, and which shelf it sits on.
   Reading: an open Arabic translation first (while it is ahead of you), then novelbin. webnovel locks its
   chapters, so it is never offered as a place to read.
   Shelves: catalog/class.json gives each novel one main category, a lead and an origin (see classify.py). */

/* ---------- reading sites ---------- */
const binUrl = slug => "https://novelbin.com/b/" + slug;
const onSite = (u, name) => { try { return new RegExp("(^|\\.)" + name + "\\.[a-z]+$", "i").test(new URL(u).hostname); } catch(e){ return false; } };
const SITE_NAMES = {kol: "ملوك الروايات (عربي)", bin: "novelbin", ping: "novelping"};
// base: {slug, ar (its row in arabic.json), chapter, urls (links saved on the novel)}
function readSites(base){
  const out = [], urls = (base.urls || []).filter(isHttp);
  if (base.ar && base.ar[5] > (base.chapter || 0)) out.push({site: "kol", label: "بالعربية حتى الفصل " + base.ar[5], url: kolUrl(base.ar[0])});
  const bin = urls.find(u => onSite(u, "novelbin") && !isChapterLink(u));
  if (bin || base.slug) out.push({site: "bin", label: "novelbin", url: bin || binUrl(base.slug)});
  if (base.slug) out.push({site: "ping", label: "novelping", url: npUrl(base.slug)});
  // any other site you saved yourself, except the ones already listed and webnovel
  urls.forEach(u => { if (!isChapterLink(u) && !["novelbin","novelping","webnovel"].some(s => onSite(u, s)) && !out.some(s => s.url === u)) out.push({site: "own", label: new URL(u).hostname.replace(/^www\./, ""), url: u}); });
  const pick = out.findIndex(s => s.site === meta.readSite); if (pick > 0) out.unshift(out.splice(pick, 1)[0]);
  return out;
}
const sitesOf = n => { const c = catFor(n); return readSites({slug: c && c.slug, ar: arFor(n), chapter: Number(n.chapter) || 0, urls: [n.url]}); };
const searchUrl = title => "https://www.google.com/search?q=" + encodeURIComponent('site:novelbin.com "' + title + '"');
const mainUrl = n => { const s = sitesOf(n)[0]; return s ? s.url : n.title ? searchUrl(n.title) : ""; };
// where «أكمل» goes: the chapter you last opened, unless it is on a site you do not read on
function chapterLink(n){
  const u = n.lastChapterUrl; if (!u) return "";
  return onSite(u, "webnovel") || (onSite(u, "novelping") && meta.readSite !== "ping") ? mainUrl(n) : u;
}
function siteSelect(){
  const s = document.createElement("select");
  [["", "العربي ثم novelbin"], ["bin", SITE_NAMES.bin], ["ping", SITE_NAMES.ping]].forEach(([v, t]) => { const o = el("option", "", t); o.value = v; s.appendChild(o); });
  s.value = meta.readSite || ""; s.onchange = async () => { await setMeta("readSite", s.value); render(); toast("تغيّر موقع القراءة"); };
  const l = el("label", "sort"); l.append(el("span", "", "موقع القراءة"), s); return l;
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
  if (c.votes) parts.push("★ " + c.rating.toFixed(1) + " (" + c.votes.toLocaleString("ar") + ")");
  return parts.length ? el("p", "small shelf-line", parts.join(" · ")) : null;
}

/* ---------- tags, grouped by the question they answer ---------- */
const TAG_GROUPS = [
  ["كيف تبدأ؟", ["reincarnation", "transmigration", "time-regression", "time-travel", "time-loop", "world-hopping"]],
  ["مصدر القوة", ["system", "level-system", "game-elements", "cultivation", "magic", "sword-and-magic", "swordsmanship", "summoning-magic", "beast-taming", "alchemy", "crafting"]],
  ["البطل", ["overpowered-protagonist", "weak-to-strong", "hidden-abilities", "villain", "antihero", "revenge", "male-protagonist", "female-protagonist"]],
  ["العالم", ["apocalypse", "academy", "dungeons", "tower-climbing", "virtual-reality", "survival", "dragons", "kingdom-building", "territory-management", "sect-development", "farming"]],
  ["العلاقة والإيقاع", ["harem", "romantic-subplot", "fast-progression", "slow-growth-at-start"]],
];
const TAG_AR = {"reincarnation": "تناسخ", "transmigration": "انتقال لعالم آخر", "time-regression": "عودة بالزمن", "time-travel": "سفر عبر الزمن", "time-loop": "حلقة زمنية", "world-hopping": "تنقل بين العوالم",
  "system": "نظام", "level-system": "مستويات", "game-elements": "عناصر ألعاب", "cultivation": "زراعة", "magic": "سحر", "sword-and-magic": "سيف وسحر", "swordsmanship": "مبارزة", "summoning-magic": "استدعاء", "beast-taming": "ترويض وحوش", "alchemy": "خيمياء", "crafting": "صناعة",
  "overpowered-protagonist": "بطل خارق القوة", "weak-to-strong": "ضعيف يقوى", "hidden-abilities": "قدرات مخفية", "villain": "شرير", "antihero": "بطل رمادي", "revenge": "انتقام", "male-protagonist": "بطل", "female-protagonist": "بطلة",
  "apocalypse": "نهاية العالم", "academy": "أكاديمية", "dungeons": "زنزانات", "tower-climbing": "صعود البرج", "virtual-reality": "واقع افتراضي", "survival": "نجاة", "dragons": "تنانين", "kingdom-building": "بناء مملكة", "territory-management": "إدارة إقليم", "sect-development": "بناء طائفة", "farming": "زراعة أرض",
  "harem": "حريم", "romantic-subplot": "رومانسية جانبية", "fast-progression": "تقدم سريع", "slow-growth-at-start": "بداية بطيئة"};
const tagLabel = slug => TAG_AR[slug] || tagName(slug);
// what a card shows under the title: its tags (webnovel's # line), or its genres when it has none
function cardTags(it){
  const t = tagsOf(it.slug).filter(x => x !== "male-protagonist" && x !== "female-protagonist");
  return t.length ? t.slice(0, 4).map(x => "#" + tagLabel(x)) : it.genres.slice(0, 4);
}

/* ---------- the catalog's shelf bar ---------- */
function shelfBar(){
  const box = el("div", "shelf-bar"); if (!CLASS) return box;
  const lead = el("div", "seg"); [["", "الكل"], ["m", "بطل"], ["f", "بطلة"]].forEach(([v, t]) => { const b = btn("", t, () => { cview.lead = v; reshow(); }); b.setAttribute("aria-pressed", (cview.lead || "") === v); lead.appendChild(b); });
  const row = el("div", "chips");
  [["", "كل الفئات"], ...SHELVES].forEach(([v, t]) => { const b = btn("chip list", t, () => { cview.cat = cview.cat === v ? "" : v; reshow(); }); b.setAttribute("aria-pressed", (cview.cat || "") === v); row.appendChild(b); });
  box.append(lead, row); return box;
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
