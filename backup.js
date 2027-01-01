"use strict";
/* Automatic backup to a private GitHub repository of the reader's own.
   Only the reader can open it: the library is encrypted on this device (AES-GCM, key from a passphrase that is
   never stored or sent), and nothing is uploaded unless GitHub says the repository is private.
   Kept here: a token that can touch that one repository, and the key in a form the browser will not reveal.
   Neither goes into the sync file. Two files: backup.bin (the library) and covers.bin (only when covers change). */

const CLOUD_EVERY = 12 * 3600000, MAGIC = "MKT1";
const cloud = () => meta.cloud || null; // {repo, token, key, salt, shas, sig, coverSig, at, problem}

/* ---------- encryption ---------- */
async function deriveKey(pass, salt){
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pass.normalize("NFC")), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({name: "PBKDF2", hash: "SHA-256", salt, iterations: 600000}, base, {name: "AES-GCM", length: 256}, false, ["encrypt", "decrypt"]);
}
const through = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
// "MKT1" + salt (16) + iv (12) + the compressed, encrypted JSON
async function seal(data, key, salt){
  const iv = crypto.getRandomValues(new Uint8Array(12)), plain = await through(new TextEncoder().encode(JSON.stringify(data)), new CompressionStream("gzip"));
  const box = new Uint8Array(await crypto.subtle.encrypt({name: "AES-GCM", iv}, key, plain)), out = new Uint8Array(32 + box.length);
  out.set(new TextEncoder().encode(MAGIC)); out.set(salt, 4); out.set(iv, 20); out.set(box, 32); return out;
}
const saltOf = bytes => { if (new TextDecoder().decode(bytes.slice(0, 4)) !== MAGIC) throw new Error("not-backup"); return bytes.slice(4, 20); };
async function unseal(bytes, key){
  saltOf(bytes); let plain;
  try { plain = await crypto.subtle.decrypt({name: "AES-GCM", iv: bytes.slice(20, 32)}, key, bytes.slice(32)); } catch(e){ throw new Error("passphrase"); }
  return JSON.parse(new TextDecoder().decode(await through(plain, new DecompressionStream("gzip"))));
}

/* ---------- GitHub ---------- */
async function gh(c, path, options = {}){
  const r = await fetch("https://api.github.com/repos/" + c.repo + path, {cache: "no-store", ...options, headers: {Authorization: "Bearer " + c.token, Accept: options.raw ? "application/vnd.github.raw+json" : "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28"}});
  if (r.status === 401) throw new Error("token"); if (r.status === 403) throw new Error("rights"); if (r.status === 409 || r.status === 422) throw new Error("conflict");
  if (r.status === 404) return null; if (!r.ok) throw new Error("github"); return r;
}
async function checkPrivate(c){
  const r = await gh(c, ""); if (!r) throw new Error("repo");
  if ((await r.json()).private !== true) throw new Error("public");
}
// file name -> sha; a repository with nothing in it answers 404
async function remoteShas(c){
  const r = await gh(c, "/contents/"); const list = r ? await r.json() : [];
  return Object.fromEntries(list.filter(f => /^(backup|covers)\.bin$/.test(f.name)).map(f => [f.name, f.sha]));
}
const download = async (c, name) => { const r = await gh(c, "/contents/" + name, {raw: true}); return r ? new Uint8Array(await r.arrayBuffer()) : null; };
async function upload(c, name, bytes, sha){
  const content = (await blobToDataURL(new Blob([bytes]))).split(",")[1];
  const r = await gh(c, "/contents/" + name, {method: "PUT", body: JSON.stringify({message: "backup", content, ...(sha ? {sha} : {})})});
  if (!r) throw new Error("rights"); return (await r.json()).content.sha;
}

/* ---------- saving ---------- */
const librarySig = () => [lib().length, all.reduce((m, n) => Math.max(m, n.updatedAt || 0, (n.at && Math.max(...Object.values(n.at))) || 0), 0), (meta.history || []).length, ((meta.history || []).slice(-1)[0] || {}).t || 0].join(":");
let cloudBusy = false;
async function cloudSave(force){
  const c = cloud(); if (!c || cloudBusy || !navigator.onLine || !all.length) return false;
  if (!force && (c.problem === "token" || c.problem === "newer" || Date.now() - (c.at || 0) < CLOUD_EVERY || c.sig === librarySig())) return false;
  cloudBusy = true;
  try {
    await checkPrivate(c);
    const there = await remoteShas(c), known = c.shas || {};
    // another device saved since we last looked: never write over it
    if (there["backup.bin"] && there["backup.bin"] !== known["backup.bin"]) throw new Error("newer");
    const data = await buildExport(), covers = data.covers, sig = librarySig(); data.covers = {};
    const shas = {...there}; shas["backup.bin"] = await upload(c, "backup.bin", await seal(data, c.key, c.salt), there["backup.bin"]); await setMeta("cloud", {...cloud(), shas: {...shas}});
    const coverSig = Object.keys(covers).sort().map(k => k + covers[k].length).join("|");
    if (Object.keys(covers).length && coverSig !== c.coverSig) shas["covers.bin"] = await upload(c, "covers.bin", await seal(covers, c.key, c.salt), there["covers.bin"]);
    await setMeta("cloud", {...cloud(), shas, sig, coverSig, at: Date.now(), problem: ""}); await setMeta("lastExport", Date.now());
    return true;
  } catch(e){
    const why = e.message === "conflict" ? "newer" : e.message;
    // no network is not a problem to report; the next opening tries again
    if (["token","rights","repo","public","newer","github"].includes(why)) await setMeta("cloud", {...cloud(), problem: why});
    if (force) throw new Error(why); return false;
  } finally { cloudBusy = false; }
}
// brings the saved copy in through the ordinary import: field by field, with its preview and undo
async function cloudRestore(c){
  const there = await remoteShas(c); if (!there["backup.bin"]) throw new Error("empty");
  const data = await unseal(await download(c, "backup.bin"), c.key);
  if (there["covers.bin"]) data.covers = await unseal(await download(c, "covers.bin"), c.key);
  const plan = planImport(data); if (plan.error) throw new Error("not-backup");
  const seen = async () => { await setMeta("cloud", {...cloud(), shas: there, problem: "", at: 0}); };
  if (!lib().length || !plan.list.some(e => e.changed)){ await applyImport(plan); await seen(); return; }
  importSheet(plan, seen);
}

/* ---------- what the reader sees ---------- */
const CLOUD_SAYS = {token: "رمز GitHub انتهى أو أُلغي. أنشئ رمزًا جديدًا وأدخله.", rights: "الرمز لا يملك صلاحية الكتابة. اختر Contents: Read and write.", repo: "لم أجد المستودع. تأكد من اسمه ومن أن الرمز يشمله.",
  public: "المستودع عام ويراه الجميع، فلم أحفظ فيه شيئًا. اجعله خاصًا (Private).", newer: "في GitHub نسخة أحدث من جهاز آخر. ادمجها أولًا حتى لا يضيع منها شيء.", passphrase: "كلمة السر لا تفتح هذه النسخة.",
  empty: "لا نسخة محفوظة في المستودع بعد.", "not-backup": "الملف في المستودع ليس نسخة من مكتبتي.", github: "GitHub لا يرد الآن، حاول لاحقًا.", busy: "نسخة أخرى تُحفظ الآن، أو لا شيء يُحفظ بعد.", offline: "لا إنترنت الآن، ولم تُحفظ النسخة."};
const cloudSays = e => CLOUD_SAYS[e && e.message] || "تعذّر الاتصال، تأكد من الإنترنت.";
function cloudNotice(w){
  const c = cloud(); if (!c || !c.problem || c.problem === "github") return;
  w.appendChild(notice("النسخ التلقائي متوقف: " + CLOUD_SAYS[c.problem], c.problem === "newer" ? "ادمجها" : "أصلحه", c.problem === "newer" ? () => cloudRestore(cloud()).catch(e => toast(cloudSays(e))) : cloudSheet, async () => { await setMeta("cloud", {...c, problem: ""}); render(); }));
}
function cloudSheet(){
  const c = cloud(); if (c && !["token","rights","repo","public"].includes(c.problem)){ cloudStatus(c); return; }
  const f = sheet("نسخ احتياطي تلقائي");
  f.appendChild(el("p", "small", "تُحفظ مكتبتك مشفّرة في مستودع خاص بحسابك على GitHub. لا يفتحها أحد بلا كلمة السر، ولا GitHub نفسه."));
  const step = (n, text, label, href) => { f.appendChild(el("p", "sub", n + ". " + text)); if (href){ const a = el("a", "btn", label); a.href = href; a.target = "_blank"; a.rel = "noopener"; f.appendChild(a); } };
  step(1, "أنشئ مستودعًا جديدًا واختر Private.", "أنشئ المستودع", "https://github.com/new?name=maktabati-backup&visibility=private");
  step(2, "أنشئ رمزًا لهذا المستودع وحده: Only select repositories ثم اختره، ومن Permissions أضف Contents واجعله Read and write.", "أنشئ الرمز", "https://github.com/settings/personal-access-tokens/new");
  step(3, "الصق الرمز هنا، واختر كلمة سر لا تنساها.");
  const input = (label, type, value = "") => { const i = document.createElement("input"); i.type = type; i.value = value; i.dir = "ltr"; i.autocomplete = "off"; i.spellcheck = false; const l = el("label", "f", label); l.appendChild(i); f.appendChild(l); return i; };
  const owner = /\.github\.io$/.test(location.hostname) ? location.hostname.split(".")[0] + "/" : "";
  const repo = input("المستودع", "text", c ? c.repo : owner + "maktabati-backup"), token = input("الرمز", "password"), pass = input("كلمة السر (8 أحرف على الأقل)", "password"), again = input("كلمة السر مرة أخرى", "password");
  f.appendChild(el("p", "small", "إن نسيت كلمة السر فلن تُفتح النسخة أبدًا، ولا أستطيع أنا ولا GitHub استرجاعها. اكتبها في مكان آمن."));
  const say = el("p", "small why-not"); say.setAttribute("aria-live", "polite"); f.appendChild(say);
  const go = btn("btn primary", "شغّل النسخ", async () => {
    const r = repo.value.trim().replace(/^https:\/\/github\.com\//, "").replace(/\/$|\.git$/g, "");
    if (!/^[\w.-]+\/[\w.-]+$/.test(r)){ say.textContent = "اكتب المستودع هكذا: الاسم/maktabati-backup"; return; }
    if (!token.value.trim()){ say.textContent = "الصق الرمز."; return; }
    if (pass.value.length < 8 || pass.value !== again.value){ say.textContent = pass.value.length < 8 ? "كلمة السر قصيرة." : "الكلمتان غير متطابقتين."; return; }
    go.disabled = true; go.textContent = "جارٍ التحقق…"; say.textContent = "";
    try { const found = await cloudConnect(r, token.value.trim(), pass.value); back(); await new Promise(res => setTimeout(res, 100));
      if (found){ toast("وجدت نسخة سابقة"); await cloudRestore(cloud()); } else { await cloudSave(true); toast("حُفظت أول نسخة، والباقي تلقائي"); } render(); }
    catch(e){ say.textContent = cloudSays(e); go.disabled = false; go.textContent = "شغّل النسخ"; if (!say.isConnected) toast(cloudSays(e)); }
  });
  const acts = el("div", "acts"); acts.append(go, btn("btn", "إلغاء", () => back())); f.appendChild(acts);
}
// true when a copy is already there (it must open with this passphrase)
async function cloudConnect(repo, token, pass){
  const c = {repo, token}; await checkPrivate(c);
  const there = await remoteShas(c), old = there["backup.bin"] ? await download(c, "backup.bin") : null;
  c.salt = old ? saltOf(old) : crypto.getRandomValues(new Uint8Array(16)); c.key = await deriveKey(pass, c.salt);
  if (old) await unseal(old, c.key);
  await setMeta("cloud", {...c, shas: {}, at: 0, problem: ""}); return !!old;
}
function cloudStatus(c){
  const f = sheet("نسخ احتياطي تلقائي"), box = el("div", "list-opt"); f.appendChild(box);
  [["المستودع", c.repo], ["آخر حفظ", c.at ? ago(c.at) : "لم يُحفظ بعد"], ["الموعد", "مرتين يوميًا على الأكثر، حين تفتح التطبيق"]].forEach(([a, b]) => { const r = el("div", "opt"); r.append(el("span", "", a), el("span", "", b)); box.appendChild(r); });
  if (c.problem) f.appendChild(el("p", "small why-not", CLOUD_SAYS[c.problem]));
  const acts = el("div", "acts"), run = (label, busy, fn) => { const b = btn("btn", label, async () => { b.disabled = true; b.textContent = busy; try { await fn(); } catch(e){ toast(cloudSays(e)); b.disabled = false; b.textContent = label; } }); return b; };
  acts.append(run("احفظ الآن", "جارٍ الحفظ…", async () => { if (!await cloudSave(true)) throw new Error(navigator.onLine ? "busy" : "offline"); back(); toast("حُفظت نسخة مشفّرة"); }),
    run("استرجع منها", "جارٍ التنزيل…", async () => { const k = cloud(); back(); await new Promise(r => setTimeout(r, 100)); await cloudRestore(k); }));
  const off = btn("btn danger", "أوقفه", async () => { if (!off.dataset.sure){ off.dataset.sure = 1; off.textContent = "تأكيد الإيقاف"; return; } await setMeta("cloud", null); back(); render(); toast("توقف، والنسخة باقية في GitHub"); }); acts.appendChild(off);
  f.appendChild(acts);
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && db) cloudSave().catch(() => {}); });
