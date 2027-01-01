"use strict";
/* Why you left a novel, or what you liked in it: said in your own words (typed or spoken), or picked from plain reasons.
   Your words are read on this device: known reasons are picked out of them and shown, for you to correct.
   A reason says what it changes: some name a kind of novel the catalog knows (harem, system...), and the rest are faults of
   this one book, which must not count against others like it.
   n.why = {bad, good: trait keys, g, p: reasons disliked and liked, say: your own words, t} */

// key, how it reads when disliked and when liked, the traits each one stands for (the first when the novel has none of them),
// and what gives it away in a text: n and p carry their own verdict, c is only the subject
// asked first about a novel you never started: nobody can say what was wrong inside it
const UNREAD = "لم أبدأ بها";
const REASONS = [
  [UNREAD, [
    {k: "idea", bad: "فكرتها لا تجذبني", good: "فكرتها تجذبني", whole: true, n: /(لا|لم|ما|مو|مش) (تجذب|جذب|تشد|شدت|يجذب|يشد)/},
    {k: "same", bad: "تشبه ما قرأته من قبل", n: /تشبه|شبيه/},
    {k: "never", bad: "حفظتها ولم أبدأ بها، لا رأي لي", n: /(لم|ما) (ابدا|بدات|اقرا|قرات)/},
    {k: "forgot", bad: "لا أتذكرها", n: /(لا|ما|مو|مش) (اتذكر|اذكر|متذكر|فاكر)|نسيت/}]],
  ["القصة", [
    {k: "start", bad: "بدايتها مملة", good: "بدايتها قوية", c: /بدايه|بدايتها|الفصول الاولي|اول الفصول/},
    {k: "slow", bad: "بطيئة وفيها حشو", good: "أحداثها سريعة", n: /بطي|حشو|تطويل|^(?!.*(بطل|قتال|معارك|بداي|نهاي)).*(ممل(?!ك)|ملل|مليت|طفش)/, p: /سريعه|سرعه الاحداث/},
    {k: "repeat", bad: "تكرر نفسها", good: "فكرتها جديدة", n: /تكرر|تكرار|مكرر|تتكرر|نفس (الشي|القصه|الاحداث|الفكره)|كليشيه/, c: /فكرتها|الفكره/, p: /مبتكر/},
    {k: "plot", bad: "أحداثها غير منطقية", good: "حبكتها محكمة", n: /(غير|مو|مش|بلا) منطق|ثغر|تناقض|متناقض|عشواي/, c: /حبك|قصتها|القصه|الاحداث/},
    {k: "worse", bad: "بدأت جيدة ثم خربت", good: "تتحسن مع الفصول", n: /خرب|تدهور|ساءت|ضعفت/, p: /تتحسن|تحسنت/},
    {k: "end", bad: "نهايتها سيئة", good: "نهايتها ممتازة", c: /نهاي|خاتم/}]],
  ["البطل", [
    {k: "dumb", bad: "البطل غبي أو ساذج", good: "البطل ذكي", gt: ["t:clever-protagonist"], n: /غبي|غباء|ساذج|سذاج/, p: /ذكي|ذكاء|عبقري|داهيه|دهاء/},
    {k: "weak", bad: "البطل ضعيف", good: "البطل قوي", gt: ["t:overpowered-protagonist"], n: /بطل\S*( \S+)? ضعيف|ضعف البطل/, p: /بطل\S*( \S+)? قوي|قوه البطل/},
    {k: "op", bad: "البطل يفوز دائما بلا تحد", good: "فيها تحد حقيقي", bt: ["t:overpowered-protagonist"], n: /(بلا|بدون|مافي|مفيش|لا يوجد|ما في) (اي )?تحد|خارق|(يفوز|ينتصر|يغلب) (دايم|علي الكل|بسهوله)/, p: /تحد(ي|يات)? حقيقي|فيها تحد/},
    {k: "cruel", bad: "البطل شرير أو قاس", good: "البطل شرير أو قاس", bt: ["t:villain", "t:ruthless-protagonist", "t:antihero-protagonist"], gt: ["t:villain", "t:ruthless-protagonist", "t:antihero-protagonist"], c: /شرير|قاسي|بلا رحمه|مجرم/},
    {k: "dull", bad: "شخصية البطل مملة", good: "شخصية البطل ممتعة", n: /(بطل|شخصيته)\S*( \S+)? (ممل|سطحي|باهت|مستفز|مزعج)/, c: /شخصيه البطل|شخصيته/}]],
  ["العلاقات", [
    {k: "harem", bad: "فيها حريم", good: "الحريم فيها", bt: ["t:harem", "g:harem", "t:harem-seeking-protagonist"], gt: ["t:harem", "g:harem", "t:harem-seeking-protagonist"], c: /حريم|هاريم|زوجات/},
    {k: "romance", bad: "الرومانسية زائدة", good: "رومانسيتها جميلة", bt: ["g:romance", "t:romantic-subplot"], gt: ["g:romance", "t:romantic-subplot"], c: /رومانس|قص\S* الحب|غرام/},
    {k: "adult", bad: "مشاهد الكبار كثيرة", good: "مشاهد الكبار", bt: ["g:smut", "g:adult", "g:mature", "g:ecchi"], gt: ["g:smut", "g:adult", "g:mature", "g:ecchi"], c: /جنسي|الجنس|اباحي|للكبار|الكبار|\+ ?18|18 ?\+/},
    {k: "side", bad: "الشخصيات الجانبية ضعيفة", good: "الشخصيات الجانبية مميزة", c: /جانبي|الشخصيات/}]],
  ["العالم والأسلوب", [
    {k: "system", bad: "نظام وأرقام كثيرة", good: "نظام القوة ممتع", bt: ["t:system", "t:level-system", "t:game-elements", "g:litrpg", "g:system"], gt: ["t:system", "t:level-system", "t:game-elements", "g:litrpg", "g:system"], c: /نظام|احصاي|الارقام|ارقام كثير|مستويات|ليفل/},
    {k: "world", bad: "عالمها ضعيف", good: "عالمها غني", c: /عالمها|(بناء|وصف) العالم|^العالم| العالم/},
    {k: "fights", bad: "قتالاتها مملة", good: "قتالاتها حماسية", c: /قتال|معارك|معركه|اكشن/},
    {k: "dark", bad: "كئيبة أو عنيفة", good: "مظلمة وجادة", bt: ["g:tragedy", "g:horror", "g:psychological"], gt: ["g:tragedy", "g:horror", "g:psychological"], c: /كييب|حزين|ماساو|عنيف|عنف|دموي|مظلم|سوداوي/},
    {k: "fun", bad: "مزاحها سخيف", good: "مضحكة", gt: ["g:comedy"], n: /سخيف/, p: /مضحك|ضحك/, c: /كوميد|فكاه|مزاح/},
    {k: "style", bad: "أسلوب الكاتب ضعيف", good: "أسلوب الكاتب جميل", c: /اسلوب|السرد|الكاتب/},
    {k: "translation", bad: "ترجمتها سيئة", good: "ترجمتها جيدة", c: /ترجم/}]],
  ["ليس عيبا فيها", [
    {k: "wait", bad: "أنتظر فصولا أكثر", n: /فصول\S* قليل|قليله الفصول|انتظر|توقف\S* (عن )?(النشر|الترجمه)|لم تكتمل|غير مكتمل/},
    {k: "later", bad: "ليس وقتها الآن", n: /(ليس|مو|مش) (وقتها|الان)|مزاج|لاحقا|وقت اخر/}]],
];
const NOT_TASTE = ["translation", "wait", "later", "never", "forgot"]; // these say nothing about what you like
const REASON = new Map(REASONS.flatMap(g => g[1]).map(r => [r.k, r]));
// kinds of novel you may name outright
const NAMED = [["t:reincarnation", /تناسخ/], ["t:transmigration", /عالم اخر|ايسيكاي/], ["t:second-chance", /فرصه ثانيه|(رجوع|عوده|عاد|رجع) (الي|لل?)\s?ماضي/], ["t:time-travel", /عبر الزمن/], ["t:time-loop", /حلقه زمنيه/], ["t:virtual-reality", /افتراضي/], ["t:apocalypse", /نهايه العالم|زومبي/],
  ["t:academy", /اكاديمي/], ["t:kingdom-building", /مملك/], ["t:farming", /مزرع|زراعه (ال)?ارض/], ["t:cultivation", /زراعه(?! (ال)?ارض)|كالتفيشن/], ["t:revenge", /انتقام/], ["t:dungeons", /زنزان|دنجن/], ["t:survival", /النجاه|البقاء/], ["t:dragons", /تنين|تنانين/], ["t:beast-companions", /ترويض|الوحوش/],
  ["t:alchemy", /خيمياء/], ["t:magic", /السحر|سحريه/], ["g:mystery", /غموض/], ["g:fan fiction", /فانفيك/], ["l:f", /بطلتها|البطله|بطله /]];

const cleanWhy = w => w && typeof w === "object" ? {bad: asList(w.bad).slice(0, 30), good: asList(w.good).slice(0, 30), g: asList(w.g).filter(k => REASON.has(k)), p: asList(w.p).filter(k => REASON.has(k)), say: asText(w.say, 1000), v: asNum(w.v), t: asNum(w.t)} : null;
const traitLabel = k => { const v = k.slice(2); return k[0] === "g" ? genreLabel(v) : k[0] === "t" ? tagLabel(v) : k[0] === "c" ? SHELF[v] || v : v === "f" ? "بطلة" : "بطل"; };
// everything a reason stands for, in traits: {bad, good}; have: what the novel is known to be
function whyTraits(w, have){
  const out = {bad: new Set(w ? w.bad : []), good: new Set(w ? w.good : [])}; if (!w) return out;
  const put = (set, list) => { if (!list) return; const some = list.filter(k => have.has(k)); (some.length ? some : list.slice(0, 1)).forEach(k => set.add(k)); };
  (w.g || []).forEach(k => put(out.bad, (REASON.get(k) || {}).bt)); (w.p || []).forEach(k => put(out.good, (REASON.get(k) || {}).gt));
  return out;
}

/* ---------- reading your own words ---------- */
const NOT = "(?:^|\\s)(?:و|ف)?(?:ما|لم|لا|مو|مش|ليس|ليست|غير|ماهي|مهي|مب)\\s+(?:\\S+\\s+)?\\S*", LIKE = "(?:عجب|حلو|جميل|ممتع|رايع|ممتاز|احب|حبيت|يحمس|حماس|استمتع|مميز|مذهل|محكم|افضل|احسن)", HATE = "(?:ممل(?!ك)|ملل|سيي|سيء|سيىء|كره|زفت|زايد|كثير|مبالغ|مزعج|ازعج|ضعيف|سخيف|غبي|طفش|مستفز|مقرف|قرف|اسوا|مشكل|خرب|تكرر|مكرر|بطي|عيب|تافه)";
const SAID = {notLike: new RegExp(NOT + "(?:" + LIKE + "|ذكي|قوي|منطقي|مضحك|سريع|مبتكر)"), like: new RegExp(LIKE), notHate: new RegExp(NOT + HATE), hate: new RegExp(HATE), not: new RegExp(NOT)};
// Map of "r:<reason>" or a trait key -> "bad" | "good"; mode is what a bare mention means
function understand(text, mode = "bad"){
  const out = new Map(), other = s => s === "bad" ? "good" : "bad"; let last = "";
  // «أفضل ما فيها», «أكثر ما أعجبني»: this ما does not deny anything
  const t = plainAr(text).replace(/(افضل|احسن|اجمل|اكثر|اسوا|كل|مثل|بعد|اول) (ما|شي)(?=\s)/g, "$1").replace(/\s+/g, " ").trim();
  t.split(/\s*(?:[،,.؛;!؟?:]|\s(?=(?:و)?(?:لكن|بس|الا ان|رغم|مع ان))|\s(?=و(?:ال|كثر|كان|في|قص|ترجم|نهاي|بداي)))\s*/).filter(Boolean).forEach(part => {
    const turn = /^و?(لكن|بس|الا ان|رغم|مع ان)/.test(part), s = part;
    let side = SAID.notLike.test(s) ? "bad" : SAID.notHate.test(s) ? "good" : SAID.like.test(s) && !/^(?:.*\s)?(?:افضل|احسن) لو/.test(s) ? "good" : SAID.hate.test(s) ? "bad" : "";
    const denied = !side && SAID.not.test(s); // «لا يوجد حريم»: names it without judging it
    if (!side) side = last ? (turn ? other(last) : last) : mode; if (!denied) last = side;
    const world = s.replace(/نهايه العالم|عالم اخر/g, " ");
    REASON.forEach(r => {
      if (r.n && r.n.test(world)) out.set("r:" + r.k, r.good && SAID.notHate.test(s) ? "good" : "bad");
      else if (r.p && r.p.test(world)) out.set("r:" + r.k, SAID.notLike.test(s) ? "bad" : "good");
      else if (r.c && r.c.test(world) && !denied) out.set("r:" + r.k, side);
    });
    if (!denied) NAMED.forEach(([k, re]) => { if (re.test(s + " ")) out.set(k, side); });
  });
  return out;
}

// the first version offered little to choose from: an answer that says nothing there is asked again, once
const vague = w => !w || !w.v && !w.bad.length && !(w.good || []).length && !w.say && w.g.every(k => k === "wait" || k === "later");

/* ---------- the form ---------- */
let whyMic = null; // stops the microphone when the form goes away
function stopWhyMic(){ if (whyMic) whyMic(); whyMic = null; }
function whyChips(n, box, changed){
  stopWhyMic(); const w = cleanWhy(n.why) || {bad: [], good: [], g: [], p: [], say: "", t: 0}, have = traits(n), auto = new Map(), refused = new Set(), unread = !(Number(n.chapter) > 0); let moreOpen = false, mode = "bad", timer = null;
  const listOf = (key, side) => key.startsWith("r:") ? (side === "bad" ? w.g : w.p) : w[side], bare = key => key.startsWith("r:") ? key.slice(2) : key;
  const sideOf = key => ["bad", "good"].find(s => listOf(key, s).includes(bare(key))) || "";
  // one thing is either liked or disliked, never both
  const mark = (key, side) => { ["bad", "good"].forEach(s => { const l = listOf(key, s), i = l.indexOf(bare(key)); if (i >= 0) l.splice(i, 1); }); if (side) listOf(key, side).push(bare(key)); };
  const labelOf = (key, side) => key.startsWith("r:") ? REASON.get(bare(key))[side] : traitLabel(key);
  const store = async () => { n.why = w.bad.length || w.good.length || w.g.length || w.p.length || w.say ? {bad: [...w.bad], good: [...w.good], g: [...w.g], p: [...w.p], say: w.say, v: 2, t: Date.now()} : null; await save(n, false); if (changed) changed(); };
  const chip = (key, side) => { const m = sideOf(key), b = btn("chip" + (m ? " mark-" + m : ""), labelOf(key, m && labelOf(key, m) ? m : side), () => { const on = sideOf(key) === side; mark(key, on ? "" : side); if (on) refused.add(key); else refused.delete(key); auto.delete(key); paint(); return store(); }); b.setAttribute("aria-pressed", !!m); return b; };
  // in your own words
  const ta = document.createElement("textarea"); ta.rows = 3; ta.dir = "auto"; ta.value = w.say; ta.placeholder = "مثلا: البطل غبي والحريم كثير، لكن أعجبني النظام"; ta.setAttribute("aria-label", "السبب بكلامك");
  const say = el("p", "small"); say.setAttribute("aria-live", "polite");
  const read = () => {
    clearTimeout(timer); timer = null; w.say = ta.value.trim().slice(0, 1000); const found = understand(w.say);
    auto.forEach((side, key) => { if (!found.has(key) && sideOf(key) === side) mark(key, ""); }); // you took those words back
    auto.clear(); found.forEach((side, key) => { if (!refused.has(key) && labelOf(key, side)){ mark(key, side); auto.set(key, side); } }); paint(); return store();
  };
  ta.oninput = () => { clearTimeout(timer); timer = setTimeout(read, 600); }; ta.onblur = () => { if (timer) read(); };
  const mic = btn("btn", "🎤 قلها بصوتك", () => {
    if (whyMic){ stopWhyMic(); return; }
    if (!Recognition){ say.textContent = "الكتابة الصوتية غير متاحة في هذا المتصفح. استعمل مايك لوحة المفاتيح."; return; }
    say.textContent = "تكلم، وتوقف متى شئت."; mic.textContent = "■ توقف"; const stop = dictate(ta, problem => { whyMic = null; mic.textContent = "🎤 قلها بصوتك"; say.textContent = problem; read(); }); whyMic = stop;
  });
  // one sheet may pass through many novels: leaving it, or moving on, saves the words of the one on screen
  const layer = layers[layers.length - 1];
  if (layer){ if (layer.whyFlush) layer.whyFlush(); else { const then = layer.onClose; layer.onClose = () => { stopWhyMic(); layer.whyFlush(); if (then) then(); }; } layer.whyFlush = () => { if (timer) read(); }; }
  const got = el("div", "f-body"), modes = el("div", "seg modes"), groups = el("div", "f-body"), effect = el("p", "why-effect"); effect.setAttribute("aria-live", "polite");
  [["bad", "لم يعجبني"], ["good", "أعجبني"]].forEach(([m, label]) => { const b = btn("", label, () => { mode = m; paint(); }); b.dataset.mode = m; modes.appendChild(b); });
  const tags = el("details", "alt"); tags.appendChild(el("summary", "", "وسومها في الموقع")); const tagBox = el("div", "chips wrap-chips"); tags.appendChild(tagBox);
  const paint = () => {
    [...modes.children].forEach(b => b.setAttribute("aria-pressed", b.dataset.mode === mode));
    got.innerHTML = ""; const picked = [...auto.keys()].filter(sideOf);
    if (picked.length){ const r = el("div", "chips wrap-chips"); picked.forEach(key => r.appendChild(chip(key, sideOf(key)))); got.append(el("p", "small", "فهمت من كلامك، واضغط على ما ليس صحيحا لتلغيه:"), r); }
    groups.innerHTML = "";
    const more = el("details", "alt"); more.open = moreOpen; more.ontoggle = () => { if (more.isConnected) moreOpen = more.open; }; more.appendChild(el("summary", "", "بدأت بها فعلا؟ أسباب من داخل القصة"));
    REASONS.forEach(([name, list]) => {
      const some = list.filter(r => r[mode]); if (!some.length || name === UNREAD && !unread) return; const r = el("div", "chips wrap-chips"), into = unread && name !== UNREAD && name !== "ليس عيبا فيها" && name !== "العلاقات" ? more : groups;
      some.forEach(x => r.appendChild(chip("r:" + x.k, mode))); into.append(el("p", "small", name), r); });
    if (unread) groups.appendChild(more);
    tagBox.innerHTML = ""; const seen = new Set(); [...have].sort((a, b) => (b[0][0] === "t") - (a[0][0] === "t")).forEach(([k, label]) => { if (seen.has(label) || seen.size >= 16) return; seen.add(label); tagBox.appendChild(chip(k, mode)); });
    effect.textContent = whyEffect(w, have); effect.hidden = !effect.textContent;
  };
  const row = el("div", "note-row"); row.append(mic, say);
  box.append(el("p", "section-title", "قل السبب بكلامك"), ta, row, got, el("p", "section-title", "أو اختر"), modes, groups); if (have.size) box.appendChild(tags); box.appendChild(effect); paint();
}
// what your answer changes, in plain words
function whyEffect(w, have){
  const t = whyTraits(w, have), names = s => [...new Set([...s].map(traitLabel))].slice(0, 5).join("، "), out = [];
  if (t.bad.size) out.push("سأقلل من: " + names(t.bad) + ".");
  if (t.good.size) out.push("سأزيد من: " + names(t.good) + ".");
  if (!t.bad.size && w.g.length) out.push(w.g.every(k => NOT_TASTE.includes(k)) ? "لن يؤثر هذا في ذوقك." + (w.g.some(k => k === "wait" || k === "later") ? " وإن كنت سترجع لها فمكانها «متوقفة» لا «تركتها»." : "") : w.g.some(k => REASON.get(k).whole) ? "سأقلل مما يشبهها في النوع." : "العيب في هذه الرواية نفسها، فلن أبعد عنك كثيرا ما يشبهها.");
  if (!out.length && w.p.length) out.push("حفظتها، لكن الفهرس لا يذكر هذا عن الروايات حتى أبحث به.");
  if (!out.length && w.say) out.push("حفظت كلامك معها، ولم أجد فيه سببا أعرفه. اختر أقرب سبب إن وجدته.");
  return out.join(" ");
}
