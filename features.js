"use strict";
/* Daily-use additions: reading history, swipe to remove, app health, a note for coming back,
   chapter alerts, and the reader's extra buttons. */

// a novel is finished only when its last known chapter is read and the site says it has ended
function isFinished(n, ch){
  const c = catFor(n);
  return n.total > 0 && ch >= totalOf(n) && (!c || c.full);
}
// a yes / no question as a sheet; closing it any other way means no
function ask(text){
  return new Promise(res => {
    let yes = false;
    const f = sheet("تأكيد"); const t = el("p", "sub", text); t.dir = "auto"; f.appendChild(t);
    const L = layers[layers.length - 1]; L.onClose = () => res(yes);
    const acts = el("div", "acts"); acts.append(btn("btn primary", "نعم", () => { yes = true; back(); }), btn("btn", "لا", () => back())); f.appendChild(acts);
  });
}
const when = t => new Date(t).toLocaleTimeString("ar", {hour: "numeric", minute: "2-digit"});

/* ---------- swipe to remove ---------- */
// dir "down": pull an item out of a horizontal strip. dir "x": push a card sideways.
function swipeAway(node, dir, fn){
  node.style.touchAction = dir === "down" ? "pan-x pan-down" : "pan-y";
  node.addEventListener("dragstart", e => e.preventDefault());
  let x = 0, y = 0, on = false, dist = 0, moved = false;
  node.addEventListener("pointerdown", e => { x = e.clientX; y = e.clientY; on = true; dist = 0; moved = false; });
  node.addEventListener("pointermove", e => {
    if (!on) return;
    const dx = e.clientX - x, dy = e.clientY - y;
    const along = dir === "down" ? dy : Math.abs(dx), across = dir === "down" ? Math.abs(dx) : Math.abs(dy);
    if (!moved){ if (along < 12 || along < across * 1.5) return; moved = true; try { node.setPointerCapture(e.pointerId); } catch(err) {} }
    dist = Math.max(0, along);
    node.style.transform = dir === "down" ? "translateY(" + dist + "px)" : "translateX(" + dx + "px)";
    node.style.opacity = String(Math.max(0.25, 1 - dist / 180));
  });
  const end = () => { if (!on) return; on = false; node.style.transform = ""; node.style.opacity = ""; if (moved && dist > (dir === "down" ? 70 : 110)) fn(); };
  node.addEventListener("pointerup", end);
  node.addEventListener("pointercancel", () => { on = false; node.style.transform = ""; node.style.opacity = ""; });
  node.addEventListener("click", e => { if (moved){ moved = false; e.preventDefault(); e.stopPropagation(); } }, true);
}
async function hideFromRecent(n){
  const was = n.hideRecent || 0; n.hideRecent = Date.now(); await save(n, false);
  toast("خرجت من «أكمل من حيث توقفت»", "تراجع", async () => { n.hideRecent = was; await save(n, false); });
}
async function dropFromQueue(n){
  const was = n.queue; n.queue = null; await save(n, false);
  toast("خرجت من «التالي»", "تراجع", async () => { n.queue = was; await save(n, false); });
}

/* ---------- reading history ---------- */
let viewedTimer = null;
function logViewed(slug){
  const list = [{slug, t: Date.now()}, ...(meta.viewed || []).filter(v => v.slug !== slug)].slice(0, 100);
  meta.viewed = list; clearTimeout(viewedTimer); viewedTimer = setTimeout(() => setMeta("viewed", list), 300);
}
function eventText(e){
  if (e.f === "chapter") return "من " + e.from + " إلى " + e.to;
  if (e.f === "status") return (STATUS[e.from] || "") + " ← " + (STATUS[e.to] || "");
  if (e.f === "deleted") return e.to ? "حُذفت" : "استُرجعت";
  return "أُضيفت";
}
// puts one change back, keeping the chapter count of the day honest
async function revert(e){
  const n = find(e.k); if (!n){ toast("الرواية لم تعد محفوظة"); return; }
  if (e.f === "chapter"){ const d = (Number(e.from) || 0) - (Number(n.chapter) || 0); if (new Date(e.t).toDateString() === new Date().toDateString()) await logRead(d); n.chapter = Number(e.from) || 0; }
  else if (e.f === "status") n.status = e.from;
  else if (e.f === "deleted") n.deleted = !!e.from;
  await save(n); toast("تم الرجوع");
}
function historySheet(mode = "read"){
  const f = sheet("السجل"); let shown = 60;
  const seg = el("div", "seg"), box = el("div", "history"); f.append(seg, box);
  const paint = () => {
    seg.innerHTML = ""; [["read", "قراءتي"], ["viewed", "تصفّحتها"]].forEach(([v, t]) => { const b = btn("", t, () => { mode = v; shown = 60; paint(); }); b.setAttribute("aria-pressed", mode === v); seg.appendChild(b); });
    box.innerHTML = "";
    if (mode === "viewed"){
      const items = (meta.viewed || []).map(v => [v, CAT && catBy.slug.get(v.slug)]).filter(x => x[1]);
      if (!items.length) box.appendChild(el("p", "small", "الروايات التي تفتحها في «الفهرس» تظهر هنا."));
      items.forEach(([v, it]) => { const b = btn("opt", "", () => { back(); setTimeout(() => catDetail(it), 80); }); const t = el("span", "", it.title); t.dir = "auto"; b.append(t, el("span", "", inLibrary(it) ? "في مكتبتك" : ago(v.t))); box.appendChild(b); });
      return;
    }
    const list = (meta.history || []).slice().reverse();
    if (!list.length) box.appendChild(el("p", "small", "يبدأ السجل من أول تغيير تعمله بعد هذا التحديث."));
    let day = "";
    list.slice(0, shown).forEach(e => {
      const d = new Date(e.t).toDateString();
      if (d !== day){ day = d; box.appendChild(el("p", "section-title", new Date(e.t).toLocaleDateString("ar", {weekday: "long", day: "numeric", month: "long"}))); }
      const row = el("div", "h-row");
      const info = btn("h-info", "", () => { if (find(e.k) && !find(e.k).deleted){ back(); setTimeout(() => detail(e.k), 80); } });
      const t = el("span", "h-title", e.title || e.k); t.dir = "auto"; info.append(t, el("span", "small", eventText(e) + " · " + when(e.t))); row.appendChild(info);
      if (e.f !== "add") row.appendChild(btn("btn", e.f === "chapter" ? "ارجع إلى " + e.from : "تراجع", async () => { await revert(e); paint(); }));
      box.appendChild(row);
    });
    if (list.length > shown) box.appendChild(btn("btn", "المزيد", () => { shown += 100; paint(); }));
  };
  paint();
}

/* ---------- health: what is fresh, what takes room, what is hidden ---------- */
function healthSheet(){
  const f = sheet("حالة التطبيق");
  const line = (a, b) => { const r = el("div", "opt"); r.append(el("span", "", a), el("span", "", b)); box.appendChild(r); };
  const box = el("div", "list-opt"); f.appendChild(box);
  const day = d => d ? String(d).slice(0, 10) : "لم يصل بعد";
  line("الفهرس", day(CAT && CAT.updatedAt)); line("الرائج", day(TREND && TREND.updatedAt)); line("الوسوم", day(TAGS && TAGS.updatedAt)); line("التصنيف", day(CLASS && CLASS.updatedAt));
  line("آخر نسخة احتياطية", meta.lastExport ? ago(meta.lastExport) : "لا توجد");
  line("آخر استيراد", meta.lastImport ? ago(meta.lastImport) : "لا يوجد");
  line("الحماية من المسح التلقائي", meta.persisted ? "مفعّلة" : "غير مفعّلة");
  if (navigator.storage && navigator.storage.estimate) navigator.storage.estimate().then(e => line("المساحة المستعملة", (e.usage / 1048576).toFixed(1) + " م.ب"));
  const hidden = meta.discHide || [];
  if (hidden.length) f.appendChild(btn("btn", "أظهر الروايات المخفية من الفهرس (" + hidden.length + ")", async () => { await setMeta("discHide", []); back(); toast("عادت كلها"); if (tab === "cat") renderCatalog(); }));
  if (books.size){
    f.appendChild(el("p", "section-title", "الفصول المحفوظة للقراءة"));
    const list = el("div", "list-opt"); f.appendChild(list);
    books.forEach(b => {
      const n = find(b.key); const row = el("div", "h-row");
      const t = el("span", "h-title", n ? n.title : b.key); t.dir = "auto";
      const info = el("div", "h-info"); info.append(t, el("span", "small", b.toc.length + " فصل · " + sizeText(b) + (!n || n.deleted ? " · روايتها محذوفة" : "")));
      const del = btn("btn danger", "حذف", async () => { if (!del.dataset.sure){ del.dataset.sure = 1; del.textContent = "تأكيد"; return; } await removeBook(b.key); row.remove(); });
      row.append(info, del); list.appendChild(row);
    });
  }
}
// one of the novels you left waiting longest
function forgotten(){
  const list = lib().filter(n => n.status === "paused" || n.status === "planned").sort((a, b) => (a.lastReadAt || a.updatedAt || 0) - (b.lastReadAt || b.updatedAt || 0));
  if (!list.length){ toast("لا روايات متوقفة أو مؤجلة"); return; }
  const half = list.slice(0, Math.max(5, Math.ceil(list.length / 2)));
  detail(half[Math.floor(Math.random() * half.length)].key);
}
function menuExtras(box){
  box.append(btn("btn", "السجل", () => { back(); setTimeout(() => historySheet(), 50); }),
    btn("btn", "ماذا أقرأ بعدها؟", () => { back(); setTimeout(nextPage, 80); }), btn("btn", "ذكّرني برواية", () => { back(); setTimeout(forgotten, 80); }),
    btn("btn", "حالة التطبيق", () => { back(); setTimeout(healthSheet, 50); }));
  box.appendChild(siteSelect());
  if (meta.undoImport) box.appendChild(btn("btn", "تراجع عن آخر استيراد", async () => { back(); if (await ask("يرجع ما غيّره آخر استيراد إلى ما كان قبله. متابعة؟")) await undoImport(); }));
}

/* ---------- on a novel's page ---------- */
function detailExtras(w, n){
  const box = el("div", "extras");
  const left = leftChapters(n);
  if (n.status === "reading" && left){
    let sum = 0; for (let i = 0; i < 14; i++) sum += (meta.readLog || {})[new Date(Date.now() - i * 86400000).toLocaleDateString("en-CA")] || 0;
    const rate = sum / 14;
    if (rate >= 1) box.appendChild(el("p", "small", "بوتيرتك في آخر أسبوعين (نحو " + Math.round(rate) + " فصلًا يوميًا) تلحق آخر فصل بعد " + Math.ceil(left / rate) + " يومًا، إن قرأتها وحدها."));
  }
  // a note to yourself for coming back after a long break
  box.appendChild(el("p", "h3", "أين كنت؟"));
  const ta = document.createElement("textarea"); ta.rows = 2; ta.dir = "auto"; ta.value = n.recap || ""; ta.placeholder = "ما حدث، وأسماء الشخصيات، ولماذا توقفت";
  const keep = btn("btn", "احفظ التذكرة", async () => { n.recap = ta.value.trim(); await save(n, false); toast("حُفظت"); }); keep.hidden = true;
  ta.addEventListener("input", () => keep.hidden = ta.value.trim() === (n.recap || ""));
  box.append(ta, keep);
  if (catFor(n) && !catFor(n).full){
    const sel = document.createElement("select");
    [[0, "بلا تنبيه"], [10, "10 فصول"], [30, "30 فصلًا"], [50, "50 فصلًا"], [100, "100 فصل"]].forEach(([v, t]) => { const o = el("option", "", t); o.value = v; sel.appendChild(o); });
    sel.value = n.alertEvery || 0; sel.onchange = async () => { n.alertEvery = +sel.value; await save(n, false); };
    const l = el("label", "sort"); l.append(el("span", "", "نبّهني حين تتراكم"), sel); box.appendChild(l);
  }
  // when the reading site is down or gone
  const d = el("details", "alt"); d.appendChild(el("summary", "", "الرابط لا يفتح؟"));
  const acts = el("div", "acts");
  [["freewebnovel", "site:freewebnovel.com "], ["أي موقع", ""]].forEach(([label, site]) => {
    const a = el("a", "btn", "ابحث في " + label); a.target = "_blank"; a.rel = "noopener"; a.href = "https://www.google.com/search?q=" + encodeURIComponent(site + '"' + n.title + '" novel'); acts.appendChild(a); });
  d.appendChild(acts); box.appendChild(d);
  w.appendChild(box);
}
// novels that piled up the number of chapters you asked for
function alertNotices(w){
  const due = lib().filter(n => n.alertEvery > 0 && leftChapters(n) >= n.alertEvery);
  if (!due.length) return;
  const sig = due.map(n => n.key + ":" + Math.floor(leftChapters(n) / n.alertEvery)).sort().join("|");
  if (meta.alertSig === sig) return;
  const first = due[0];
  w.appendChild(notice(due.length === 1 ? "تراكمت " + leftChapters(first) + " فصلًا في «" + iso(first.title) + "»" : "تراكم ما طلبته من الفصول في " + due.length + " روايات، منها «" + iso(first.title) + "»", "افتحها",
    async () => { await setMeta("alertSig", sig); detail(first.key); }, async () => { await setMeta("alertSig", sig); render(); }));
}

/* ---------- keep the catalog fresh without opening its tab ---------- */
async function refreshIfStale(){
  if (!navigator.onLine || Date.now() - (meta.catChecked || 0) < 6 * 3600000) return;
  await setMeta("catChecked", Date.now());
  await loadCatalog(true);
  render();
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && db) refreshIfStale().catch(() => {}); });

/* ---------- the reader: listen, bookmarks, screen stays on ---------- */
let wakeLock = null, speaking = 0;
async function keepAwake(){ try { if (navigator.wakeLock && !wakeLock){ wakeLock = await navigator.wakeLock.request("screen"); wakeLock.addEventListener("release", () => wakeLock = null); } } catch(e) {} }
function stopSpeech(){ speaking++; if (window.speechSynthesis) speechSynthesis.cancel(); document.querySelectorAll(".r-say").forEach(b => b.textContent = "استمع"); }
function readAloud(text, scroll, button){
  if (button.textContent === "إيقاف"){ stopSpeech(); return; }
  stopSpeech(); const run = speaking;
  const parts = [...text.querySelectorAll("p,h1,h2,h3,li")].filter(p => p.textContent.trim());
  if (!parts.length) parts.push(text);
  // start from the first paragraph on screen
  let i = Math.max(0, parts.findIndex(p => p.getBoundingClientRect().bottom > scroll.getBoundingClientRect().top + 20));
  button.textContent = "إيقاف";
  const next = () => {
    if (run !== speaking) return;
    if (i >= parts.length){ stopSpeech(); return; }
    const p = parts[i++], u = new SpeechSynthesisUtterance(p.textContent);
    u.lang = text.dir === "rtl" ? "ar-SA" : "en-US";
    u.onend = next; u.onerror = () => { if (run === speaking){ stopSpeech(); toast("لا صوت متاحًا للقراءة على هذا الجهاز"); } };
    p.scrollIntoView({block: "center", behavior: "smooth"}); speechSynthesis.speak(u);
  };
  next();
}
function marksSheet(page, key){
  const book = books.get(key); const f = sheet("الإشارات");
  const scroll = page.querySelector(".r-scroll");
  f.appendChild(btn("btn primary", "أضف إشارة هنا", async () => {
    book.marks = [...(book.marks || []), {id: book.pos.id, y: scroll.scrollTop / Math.max(1, scroll.scrollHeight - scroll.clientHeight), t: Date.now()}].slice(-50);
    await saveBook(book); back(); toast("حُفظت الإشارة");
  }));
  const box = el("div", "list-opt"); f.appendChild(box);
  (book.marks || []).slice().reverse().forEach(m => {
    const i = book.toc.findIndex(c => c.id === m.id); if (i < 0) return;
    const b = btn("opt", "", () => { back(); page.readerGo(i, m.y); }); const t = el("span", "", book.toc[i].title); t.dir = "auto";
    b.append(t, el("span", "", Math.round(m.y * 100) + "%")); box.appendChild(b);
  });
}
function readerShown(page, text, scroll, key, go){
  page.readerGo = go; stopSpeech(); keepAwake();
  if (page.querySelector(".r-extra")) return;
  const bar = el("div", "r-nav r-extra");
  if (window.speechSynthesis){ const say = btn("btn r-say", "استمع", () => readAloud(text, scroll, say)); bar.appendChild(say); }
  bar.appendChild(btn("btn", "إشارة", () => marksSheet(page, key)));
  page.insertBefore(bar, page.querySelector(".r-scroll"));
}
function readerClosed(){ stopSpeech(); if (wakeLock) wakeLock.release().catch(() => {}); }
