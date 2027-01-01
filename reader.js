"use strict";
/* Offline reading: import an EPUB (made on this device with WebToEpub or Lightnovel Crawler, or any
   other) and read it with no internet. The app never downloads chapters itself.
   Books live in their own database, so the library database and the sync file are not affected. */

let bookDB = null, books = new Map(); // novel key -> {key, toc:[{id,title,num}], pos:{id,y}, size}

function openBooks(){
  if (bookDB) return Promise.resolve(bookDB);
  return new Promise((res, rej) => {
    const r = indexedDB.open("maktabati-books", 1);
    r.onupgradeneeded = () => { r.result.createObjectStore("books", {keyPath: "key"}); r.result.createObjectStore("chapters"); };
    r.onsuccess = () => res(bookDB = r.result);
    r.onerror = () => rej(r.error);
  });
}
function bookTx(stores, mode, op){
  return openBooks().then(d => new Promise((res, rej) => {
    const t = d.transaction(stores, mode); const r = op(t);
    t.oncomplete = () => res(r && "result" in r ? r.result : undefined);
    t.onerror = t.onabort = () => rej(t.error);
  }));
}
const chKey = (k, id) => k + "\n" + id;
const saveBook = b => bookTx("books", "readwrite", t => { t.objectStore("books").put(b); });
async function loadBooks(){
  try { const list = await bookTx("books", "readonly", t => t.objectStore("books").getAll()); books = new Map(list.map(b => [b.key, b])); }
  catch(e) { /* storage refused: the app still works, without offline reading */ }
}

/* ---------- reading the EPUB file (a zip) ---------- */
async function unzip(file){
  const buf = await file.arrayBuffer(); const v = new DataView(buf); const td = new TextDecoder();
  let end = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) if (v.getUint32(i, true) === 0x06054b50){ end = i; break; }
  if (end < 0) throw new Error("not-zip");
  const count = v.getUint16(end + 10, true); let p = v.getUint32(end + 16, true);
  if (count === 0xffff || p === 0xffffffff) throw new Error("too-big");
  const files = new Map();
  for (let i = 0; i < count; i++){
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error("not-zip");
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nameLen = v.getUint16(p + 28, true);
    const skip = v.getUint16(p + 30, true) + v.getUint16(p + 32, true), local = v.getUint32(p + 42, true);
    files.set(td.decode(new Uint8Array(buf, p + 46, nameLen)), {method, size, local});
    p += 46 + nameLen + skip;
  }
  const bytes = async name => {
    const f = files.get(name); if (!f) return null;
    const start = f.local + 30 + v.getUint16(f.local + 26, true) + v.getUint16(f.local + 28, true);
    const data = new Uint8Array(buf, start, f.size);
    if (f.method === 0) return data;
    if (f.method !== 8) throw new Error("not-zip");
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  };
  return {bytes, text: async name => { const b = await bytes(name); return b === null ? null : td.decode(b); }};
}
// a path inside the zip, resolved against the file that mentions it
function zipPath(base, href){
  const u = new URL(href.split("#")[0], "http://zip/" + base.split("/").map(encodeURIComponent).join("/"));
  try { return decodeURIComponent(u.pathname.slice(1)); } catch(e) { return u.pathname.slice(1); }
}
const xml = s => new DOMParser().parseFromString(s, "application/xml");
const tags = (node, name) => [...node.getElementsByTagNameNS("*", name)];
function xhtml(s){
  const d = new DOMParser().parseFromString(s, "application/xhtml+xml");
  return d.getElementsByTagName("parsererror").length ? new DOMParser().parseFromString(s, "text/html") : d;
}

/* The chapter is rebuilt from a short list of tags with no attributes, so nothing in a downloaded
   file (scripts, handlers, remote images, links) reaches the page. */
const KEEP = new Set(["p","div","h1","h2","h3","h4","h5","h6","br","hr","em","strong","i","b","u","s","blockquote","ul","ol","li","table","tbody","thead","tr","td","th","sup","sub","pre"]);
const DROP = new Set(["script","style","iframe","object","embed","svg","math","head","title","nav","form","input","button","select","textarea","video","audio"]);
const IMG = {png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp"};
async function clean(node, out, doc, zip, path){
  for (const c of node.childNodes){
    if (c.nodeType === 3){ out.appendChild(doc.createTextNode(c.nodeValue)); continue; }
    if (c.nodeType !== 1) continue;
    const tag = c.localName.toLowerCase();
    if (DROP.has(tag)) continue;
    if (tag === "img"){
      const src = c.getAttribute("src") || ""; const p = src && !/^[a-z]+:/i.test(src) ? zipPath(path, src) : "";
      const type = IMG[p.split(".").pop().toLowerCase()]; const data = type ? await zip.bytes(p) : null;
      if (data){ const im = doc.createElement("img"); im.setAttribute("src", await blobToDataURL(new Blob([data], {type}))); im.setAttribute("alt", ""); out.appendChild(im); }
      continue;
    }
    if (KEEP.has(tag)){ const e = doc.createElement(tag); out.appendChild(e); await clean(c, e, doc, zip, path); }
    else await clean(c, out, doc, zip, path);
  }
}

async function parseEpub(file){
  if (file.size > 150 * 1048576) throw new Error("too-big");
  const zip = await unzip(file);
  const box = await zip.text("META-INF/container.xml"); const root = box && tags(xml(box), "rootfile")[0];
  if (!root) throw new Error("not-epub");
  const opfPath = root.getAttribute("full-path"); const opfText = await zip.text(opfPath);
  if (opfText === null) throw new Error("not-epub");
  const opf = xml(opfText);
  const items = new Map(tags(opf, "item").map(i => [i.getAttribute("id"), {path: zipPath(opfPath, i.getAttribute("href") || ""), type: i.getAttribute("media-type") || "", props: i.getAttribute("properties") || ""}]));
  const meta1 = name => { const e = tags(opf, name)[0]; return e ? e.textContent.trim() : ""; };
  // chapter names: the EPUB 3 contents page, else the EPUB 2 one
  const names = new Map(); const all2 = [...items.values()];
  const add = (path, text) => { const t = (text || "").replace(/\s+/g, " ").trim(); if (t && !names.has(path)) names.set(path, t); };
  const navItem = all2.find(i => /\bnav\b/.test(i.props));
  if (navItem) tags(xhtml(await zip.text(navItem.path) || ""), "a").forEach(a => add(zipPath(navItem.path, a.getAttribute("href") || ""), a.textContent));
  const ncx = all2.find(i => i.type === "application/x-dtbncx+xml");
  if (ncx) tags(xml(await zip.text(ncx.path) || "<ncx/>"), "navPoint").forEach(p => {
    const c = tags(p, "content")[0], t = tags(p, "text")[0]; if (c && t) add(zipPath(ncx.path, c.getAttribute("src") || ""), t.textContent); });
  const doc = document.implementation.createHTMLDocument(""); // inert: nothing in it loads or runs
  const chapters = [];
  for (const ref of tags(opf, "itemref")){
    const it = items.get(ref.getAttribute("idref"));
    if (!it || !/html/.test(it.type) || /\bnav\b/.test(it.props)) continue;
    const src = await zip.text(it.path); if (src === null) continue;
    const page = xhtml(src); const body = tags(page, "body")[0]; if (!body) continue;
    const out = doc.createElement("div"); await clean(body, out, doc, zip, it.path);
    if (!out.textContent.trim() && !out.querySelector("img")) continue;
    const head = out.querySelector("h1,h2,h3");
    const title = names.get(it.path) || (head && head.textContent.replace(/\s+/g, " ").trim()) || "صفحة " + (chapters.length + 1);
    chapters.push({title, num: chapterNum(title), html: out.innerHTML});
  }
  if (!chapters.length) throw new Error("empty");
  return {title: meta1("title") || file.name.replace(/\.epub$/i, ""), author: meta1("creator"), chapters};
}

/* ---------- saving ---------- */
// adds a file's chapters to a novel. A chapter replaces a saved one only when both the name and the
// opening text match: two volumes that each have a "Chapter 1" are both kept.
const opening = html => html.replace(/<img[^>]*>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
async function storeBook(key, parsed){
  const old = books.get(key) || {key, toc: [], pos: null, size: 0, lengths: {}};
  const byName = new Map(); old.toc.forEach(c => { const k = c.title.toLowerCase(); byName.set(k, [...(byName.get(k) || []), c]); });
  let next = old.toc.reduce((m, c) => Math.max(m, c.id), 0);
  const fresh = [], puts = [], lengths = {...old.lengths}, used = new Set();
  for (const c of parsed.chapters){
    let had = null;
    for (const cand of byName.get(c.title.toLowerCase()) || []){
      if (used.has(cand.id)) continue;
      const saved = await bookTx("chapters", "readonly", t => t.objectStore("chapters").get(chKey(key, cand.id)));
      if (saved !== undefined && opening(saved) === opening(c.html)){ had = cand; break; }
    }
    const id = had ? had.id : ++next; used.add(id);
    if (!had) fresh.push({id, title: c.title, num: c.num});
    puts.push([c.html, chKey(key, id)]); lengths[id] = c.html.length;
  }
  const toc = orderChapters(old.toc, fresh);
  const book = {key, toc, pos: old.pos, marks: old.marks, lengths, size: Object.values(lengths).reduce((s, x) => s + x, 0)};
  await bookTx(["books", "chapters"], "readwrite", t => {
    const s = t.objectStore("chapters"); puts.forEach(([html, k]) => s.put(html, k)); t.objectStore("books").put(book); });
  books.set(key, book);
  return fresh.length;
}
async function removeBook(key){
  const b = books.get(key); if (!b) return;
  await bookTx(["books", "chapters"], "readwrite", t => {
    b.toc.forEach(c => t.objectStore("chapters").delete(chKey(key, c.id))); t.objectStore("books").delete(key); });
  books.delete(key); render();
}
// by number when every numbered chapter has its own; volumes that restart at 1 keep the file order
function orderChapters(oldToc, fresh){
  const all = [...oldToc, ...fresh], nums = all.map(c => c.num).filter(Boolean);
  if (new Set(nums).size === nums.length){
    let last = 0, step = 0;
    return all.map(c => { if (c.num){ last = c.num; step = 0; } else step += 0.0001; return [c, c.num || last + step]; }).sort((x, y) => x[1] - y[1]).map(x => x[0]);
  }
  const first = list => (list.find(c => c.num > 0) || {}).num || 0;
  return first(fresh) && first(oldToc) && first(fresh) < first(oldToc) && fresh.every(c => !oldToc.some(o => o.num === c.num)) ? [...fresh, ...oldToc] : all;
}
// the numbers in a title ("Book 2", "II") must agree before two titles count as the same novel
const titleNumbers = t => (roman(t || "").toLowerCase().match(/\d+|\b(?:i{1,3}|iv|vi{0,3}|ix|x)\b/g) || []).join(",");
// the library record a file belongs to, when it was not added from a novel's own page
async function novelFor(parsed){
  const k = KEY(parsed.title); let hit = find(k);
  if (!hit){
    const near = lib().find(n => similar(KEY(n.title), k) >= 0.9 && titleNumbers(n.title) === titleNumbers(parsed.title));
    if (near && await ask("هذا الملف «" + parsed.title + "». هل هو للرواية «" + near.title + "» في مكتبتك؟")) hit = near;
  }
  if (hit && !hit.deleted) return hit;
  const now = Date.now();
  const n = hit ? Object.assign(hit, {deleted: false}) : {key: k || "book" + now, aliases: [], title: parsed.title, altTitle: "", url: "", chapter: 0, total: 0, status: "planned", rating: 0, note: "", shelves: [], genres: [], author: parsed.author, desc: "", source: "", createdAt: now, updatedAt: now};
  await save(n);
  return n;
}
let importing = false;
async function importBooks(files, novel){
  if (importing) return;
  if (!("DecompressionStream" in window)){ toast("متصفحك قديم ولا يفتح ملفات EPUB، حدّثه"); return; }
  importing = true;
  let added = 0, failed = 0, target = novel;
  for (const [i, file] of files.entries()){
    toast("أقرأ الملف " + (i + 1) + " من " + files.length + "…");
    try {
      const parsed = await parseEpub(file);
      target = novel || await novelFor(parsed);
      added += await storeBook(target.key, parsed);
    } catch(e){
      failed++;
      if (e && e.name === "QuotaExceededError"){ toast("لا مساحة كافية في الجهاز"); importing = false; return; }
    }
  }
  importing = false; render();
  if (failed === files.length){ toast("تعذّر فتح الملف: ليس EPUB صالحًا"); return; }
  toast("حُفظ " + added + " فصل للقراءة بلا إنترنت" + (failed ? "، وتعذّر فتح " + failed + " ملف" : ""));
  if (!novel && files.length === 1 && target && detailKey !== target.key) detail(target.key);
}
function pickBooks(novel){
  const i = document.createElement("input"); i.type = "file"; i.accept = ".epub,application/epub+zip"; i.multiple = true;
  i.onchange = () => { const f = [...i.files]; if (f.length) importBooks(f, novel); };
  i.click();
}

/* ---------- the reader ---------- */
let readerSize = 18;
try { readerSize = +localStorage.getItem("readerSize") || 18; } catch(e) {}

async function openReader(key){
  const book = books.get(key), n = find(key); if (!book || !n) return;
  const page = el("div", "page reader"); page.setAttribute("role", "dialog"); page.setAttribute("aria-modal", "true");
  const top = el("div", "r-top"), scroll = el("div", "r-scroll"), text = el("article", "r-text"), nav = el("div", "r-nav");
  const name = el("span", "r-name"); name.dir = "auto";
  const resize = d => { readerSize = Math.min(30, Math.max(14, readerSize + d)); text.style.fontSize = readerSize + "px"; try { localStorage.setItem("readerSize", readerSize); } catch(e) {} };
  top.append(btn("btn", "رجوع", back), name, btn("btn", "أ−", () => resize(-2), "تصغير الخط"), btn("btn", "أ+", () => resize(2), "تكبير الخط"));
  const prev = btn("btn", "السابق", () => go(at - 1)), list = btn("btn", "", () => tocSheet(), "قائمة الفصول"), next = btn("btn primary", "التالي", () => finish());
  list.dir = "ltr"; nav.append(prev, list, next); scroll.appendChild(text); page.append(top, scroll, nav); resize(0);

  let at = Math.max(0, book.toc.findIndex(c => book.pos && c.id === book.pos.id)), timer = null, shown = false, wanted = 0, busy = false;
  const remember = () => { if (!shown) return; book.pos = {id: book.toc[at].id, y: scroll.scrollTop / Math.max(1, scroll.scrollHeight - scroll.clientHeight)}; saveBook(book); };
  let lastY = 0;
  scroll.addEventListener("scroll", () => { if (shown) lastY = scroll.scrollTop / Math.max(1, scroll.scrollHeight - scroll.clientHeight); clearTimeout(timer); timer = setTimeout(remember, 250); });

  async function go(i, y = 0){
    if (i < 0 || i >= book.toc.length) return;
    shown = false; clearTimeout(timer); at = i; const c = book.toc[i], mine = ++wanted;
    const html = await bookTx("chapters", "readonly", t => t.objectStore("chapters").get(chKey(key, c.id)));
    if (mine !== wanted) return;
    text.innerHTML = html || ""; // safe: built by clean() at import
    const sample = text.textContent.slice(0, 600);
    text.dir = (sample.match(/[؀-ۿ]/g) || []).length > sample.length / 4 ? "rtl" : "ltr";
    if (!text.querySelector("h1,h2,h3")) text.prepend(el("h2", "", c.title));
    name.textContent = c.title; list.textContent = (i + 1) + " / " + book.toc.length;
    prev.disabled = i === 0; next.textContent = i === book.toc.length - 1 ? "أنهيته" : "التالي";
    scroll.scrollTop = y * Math.max(0, scroll.scrollHeight - scroll.clientHeight);
    shown = true; lastY = y; remember(); readerShown(page, text, scroll, key, go);
  }
  // moving on counts the chapter as read; the library number only ever goes up
  async function finish(){
    if (busy || !shown) return; busy = true;
    try { await finishOne(); } finally { busy = false; }
  }
  async function finishOne(){
    const c = book.toc[at], was = Number(n.chapter) || 0, last = at === book.toc.length - 1;
    if (!last) await go(at + 1);
    if (c.num > was){
      n.chapter = c.num; if (isFinished(n, c.num)) n.status = "done"; else if (n.status !== "done") n.status = "reading";
      n.lastReadAt = Date.now(); markSeen(n); n.queue = null; logRead(!was && c.num > 20 ? 0 : c.num - was); await save(n);
    }
    if (last){ toast("وصلت إلى آخر فصل محفوظ"); back(); }
  }
  function tocSheet(){
    const f = sheet("الفصول"); const box = el("div", "list-opt"); f.appendChild(box);
    let current = null;
    book.toc.forEach((c, i) => { const b = btn("opt", "", () => { go(i); back(); }); const t = el("span", "", c.title); t.dir = "auto"; b.append(t, el("span", "", i === at ? "هنا" : "")); b.setAttribute("aria-pressed", i === at); box.appendChild(b); if (i === at) current = b; });
    if (current) current.scrollIntoView({block: "center"});
  }
  const leave = () => { if (shown){ clearTimeout(timer); book.pos = {id: book.toc[at].id, y: lastY}; saveBook(book); } };
  const onHide = () => { if (document.visibilityState === "hidden") leave(); };
  document.addEventListener("visibilitychange", onHide);
  pushLayer(page, () => { leave(); shown = false; document.removeEventListener("visibilitychange", onHide); readerClosed(); });
  page.addEventListener("click", e => { if (e.target.closest(".r-top .btn")) remember(); }, true);
  await go(at, book.pos ? book.pos.y : 0);
}

/* ---------- what the rest of the app shows ---------- */
const sizeText = b => b.size > 1048576 ? (b.size / 1048576).toFixed(1) + " م.ب" : Math.max(1, Math.round(b.size / 1024)) + " ك.ب";
// the block on a novel's page
function offlineSection(n){
  const w = el("div", "offline"); w.appendChild(el("p", "h3", "القراءة بلا إنترنت"));
  const b = books.get(n.key); const a = el("div", "acts");
  if (b){
    w.appendChild(el("p", "small", b.toc.length + " فصل محفوظ في هذا الجهاز · " + sizeText(b)));
    const del = btn("btn danger", "حذف النسخة", () => { if (!del.dataset.sure){ del.dataset.sure = 1; del.textContent = "اضغط مرة أخرى للحذف"; return; } removeBook(n.key); toast("حُذفت الفصول المحفوظة"); });
    a.append(btn("btn primary", b.pos ? "تابع القراءة هنا" : "اقرأ", () => openReader(n.key)), btn("btn", "أضف فصولًا", () => pickBooks(n)), del);
  } else {
    a.append(btn("btn", "أضف ملف EPUB", () => pickBooks(n)), btn("btn", "كيف أحصل عليه؟", helpSheet));
  }
  w.appendChild(a); return w;
}
function helpSheet(){
  const f = sheet("كيف أحصل على ملف EPUB؟");
  f.appendChild(el("p", "sub", "تصنع الملف على جهازك بإحدى الأداتين، ثم تضيفه هنا. مكتبتي لا تنزّل الفصول بنفسها."));
  const tool = (title, text, href, cmd) => {
    f.appendChild(el("p", "h3", title)); f.appendChild(el("p", "small", text));
    if (cmd){ const c = el("p", "small cmd", cmd); c.dir = "ltr"; f.appendChild(c); }
    const l = el("a", "btn", "صفحة الأداة"); l.href = href; l.target = "_blank"; l.rel = "noopener"; f.appendChild(l);
  };
  tool("WebToEpub", "إضافة للمتصفح. تفتح صفحة فهرس الرواية، تضغط أيقونتها، تختار الفصول، فتحفظ ملف EPUB. متوفرة في إضافات Firefox، وأزيلت من متجر Chrome فتُثبّت فيه يدويًا.", "https://github.com/dteviot/WebToEpub#installation");
  tool("Lightnovel Crawler", "برنامج مجاني للكمبيوتر يحتاج Python. يأخذ رابط الرواية ويحفظها EPUB.", "https://github.com/lncrawl/lightnovel-crawler", "pip install -U lightnovel-crawler\nlncrawl crawl \"<novel url>\" -f epub --all");
  f.appendChild(el("p", "small", "للقراءة الشخصية فقط: التزم بشروط الموقع ولا تنشر الملفات."));
}
