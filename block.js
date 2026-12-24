"use strict";
/* «لم تعجبني»: a novel you never want to see again. It stays as a record in the library (status dropped, n.blocked set),
   hidden from every list, so your taste learns from it, it syncs to the other device, and nothing can add it back.
   n.blocked = {t, was: the status before, own: true when it was never in the library}
   Not to be confused with the status «متجاهلة» (ignored): kept in the library, shown only in its own box, and says
   nothing about your taste. */

const cleanBlocked = b => b && typeof b === "object" ? {t: asNum(b.t), was: own(STATUS, b.was) ? b.was : "dropped", own: !!b.own} : null;
const visible = () => lib().filter(n => !n.blocked);
const blockedList = () => lib().filter(n => n.blocked).sort((a, b) => b.blocked.t - a.blocked.t);
// catalog slugs never to show: the ones swiped away and the ones disliked or ignored
function hiddenSet(){
  const s = new Set(meta.discHide || []);
  lib().forEach(n => { if (n.blocked || n.status === "ignored") [catFor(n), catBy.key.get(n.key)].forEach(c => c && s.add(c.slug)); });
  return s;
}
// x: a library novel or a catalog one
async function block(x){
  const mine = x.slug ? inLibrary(x) : x, now = Date.now(), n = mine || catRecord(x, "dropped");
  if (n.blocked) return n;
  n.blocked = {t: now, was: n.status, own: !mine}; n.status = "dropped"; n.queue = null; n.updatedAt = now;
  if (mine) await save(n);
  else { await putNovels([n], {raw: true}); const i = all.findIndex(y => y.key === n.key); if (i >= 0) all[i] = n; else all.push(n); render(); }
  dropFromPages(); return n;
}
async function unblock(n){
  n = find(n.key) || n; if (!n.blocked) return; const b = n.blocked; n.blocked = null; n.status = b.was;
  if (b.own){ n.deleted = true; n.why = null; } // it was only a catalog novel: back to the catalog
  await save(n); const page = document.querySelector(".page.next"); if (page) drawNext(page);
}
// pages open underneath lose it too
function dropFromPages(){
  const h = hiddenSet(); document.querySelectorAll("[data-slug]").forEach(e => { if (h.has(e.dataset.slug)) e.remove(); });
  const page = document.querySelector(".page.next"); if (page) drawNext(page);
}
// hides it, then asks why. leave: the open page is this novel's own, so close it first
async function dislike(x, leave){
  const n = await block(x); if (leave){ back(); await new Promise(r => setTimeout(r, 90)); } dislikeSheet(n);
}
function dislikeSheet(n){
  const f = sheet("لماذا لم تعجبك؟"), t = el("p", "sub", iso(n.title)); f.append(t, el("p", "small", "حجبتها، ولن تظهر لك في المكتبة ولا الفهرس ولا الاقتراحات. اختر السبب حتى تقل الروايات التي تشبهها."));
  whyChips(n, f);
  const a = el("div", "acts"); a.append(btn("btn primary", "تم", () => back()), btn("btn", "تراجع", async () => { await unblock(n); back(); toast("رجعت إلى مكانها"); })); f.appendChild(a);
}
const dislikeBtn = (x, leave) => btn("btn", "👎 لم تعجبني", () => dislike(x, leave), "لم تعجبني، لا تظهرها ثانية");
// what you said about it, in one line
function whyLine(n){
  const w = cleanWhy(n.why); if (!w) return "بلا سبب بعد"; const t = traits(n), name = k => t.get(k);
  return [...w.bad.map(name), ...w.g.map(k => WHY.find(y => y[0] === k)[1])].filter(Boolean).join("، ") || "بلا سبب بعد";
}
function blockedSheet(){
  const f = sheet("روايات لم تعجبني"), box = el("div", "list-opt"); f.append(el("p", "small", "محجوبة عن كل القوائم. اضغط على الرواية لتغير السبب."), box);
  const paint = () => {
    box.innerHTML = ""; const list = blockedList(); if (!list.length) box.appendChild(el("p", "sub", "لا روايات محجوبة."));
    list.forEach(n => { const row = el("div", "h-row"), info = btn("h-info", "", () => { back(); setTimeout(() => whySheet(n), 80); }), t = el("span", "h-title", n.title); t.dir = "auto"; info.append(t, el("span", "small", whyLine(n)));
      row.append(info, btn("btn", "أرجعها", async () => { await unblock(n); paint(); })); box.appendChild(row); });
  };
  paint();
}
