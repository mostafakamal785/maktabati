"""Give every catalog novel one main category, a lead (male / female) and an origin, the way webnovel sorts its shelves.
Reads only files in catalog/ (no network): catalog.json, details.json, tags.json, desc/, and class_read.json, the
novels that had nothing but a title and were classified by reading it. What the genres say is certain; the rest is an
estimate learned from the novels whose genres are clear, and is marked as one.
Output catalog/class.json: {"items": {slug: code} or {slug: [code, rating x10, votes]}}
  code = category letter + lead (m f u) + origin (e written in English, c k j translated from Chinese Korean Japanese, t translated, u) + "~" when estimated
Usage: python catalog/classify.py [--test]"""
import collections, datetime, glob, json, math, os, random, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
def load(name, default=None):
    try: return json.load(open(os.path.join(HERE, name), encoding="utf-8"))
    except FileNotFoundError: return default

# letter -> name used by class_read.json and by the readers
CATS = {"n": "fanfic", "e": "eastern", "g": "games", "s": "scifi", "h": "horror", "i": "history", "p": "sportswar", "f": "fantasy", "u": "urban", "r": "romance"}
# the first row that matches decides
RULES = [("n", {"Fan Fiction", "Fan Fic"}), ("e", {"Xianxia", "Xuanhuan", "Wuxia", "Eastern", "Martial Arts"}), ("g", {"Game", "Video Games", "Litrpg"}),
         ("s", {"Sci Fi", "Sci-Fi", "Sci-fi", "Mecha"}), ("h", {"Horror", "Thriller"}), ("p", {"Sports", "War", "Military"}), ("i", {"Historical", "History"}),
         ("f", {"Fantasy", "Magic", "Supernatural", "Isekai", "Urban Fantasy", "Magical Realism"}),
         ("u", {"Urban", "Modern Life", "School Life", "Realistic"}), ("r", {"Romance", "Josei", "Shoujo"})]
LOVE = {"Romance", "Josei", "Shoujo"}
TAG_CAT = {"cultivation": "e", "sect-development": "e", "virtual-reality": "g", "game-elements": "g"}
LANG = {"English": "e", "Chinese": "c", "Korean": "k", "Japanese": "j"}

def by_genre(genres, lead):
    cat = next((c for c, names in RULES if genres & names), "")
    return "r" if cat == "u" and lead == "f" and genres & LOVE else cat

fits = lambda x: {c for c, names in RULES if x["genres"] & names}

def lead_of(genres, tags, desc):
    m, f = "male-protagonist" in tags, "female-protagonist" in tags
    if m != f: return "m" if m else "f"
    text = desc.lower()
    he, she = len(re.findall(r"\b(?:he|his|him|himself)\b", text)), len(re.findall(r"\b(?:she|her|hers|herself)\b", text))
    if he >= 2 and he >= 2 * she: return "m"
    if she >= 2 and she >= 2 * he: return "f"
    girl, boy = bool(genres & {"Shoujo", "Josei"}), bool(genres & {"Shounen", "Seinen", "Harem"})
    return "f" if girl and not boy else "m" if boy and not girl else "u"

words = lambda s: re.findall(r"[a-z']+", s.lower())
def features(r, genres, tags, desc):
    t = words(r[1]); out = ["t:" + w for w in t] + ["b:" + a + " " + b for a, b in zip(t, t[1:])]
    return set(out) | {"d:" + w for w in words(desc)[:220]} | {"g:" + g for g in genres} | {"k:" + x for x in tags}
def author_shape(r):
    a = r[2]; out = {"a:none" if not a or a == "Unknown" else "a:named"}
    if re.search(r"[_\d]", a): out.add("a:handle")
    if re.search(r"[\u4e00-\u9fff]", a): out.add("a:han")
    if re.search(r"[\u3040-\u30ff]", a): out.add("a:kana")
    if re.search(r"[\uac00-\ud7af]", a): out.add("a:hangul")
    return out | {"a:" + w for w in words(a)} | {"a:words%d" % min(4, len(a.split()))}

class Model:
    """Softmax regression over yes/no features, trained by plain gradient steps (AdaGrad). About a minute for 20k novels."""
    def __init__(self, rows, epochs=6, rate=0.25):   # rows: (features, label)
        df = collections.Counter(f for fs, _ in rows for f in sorted(fs)); self.w = {f: None for f, k in df.items() if k >= 4}
        self.labels = sorted({l for _, l in rows}); k = len(self.labels); at = {l: i for i, l in enumerate(self.labels)}
        for f in self.w: self.w[f] = [0.0] * k
        self.bias = [0.0] * k; g2 = {f: 1.0 for f in self.w}; rng = random.Random(1)
        data = [(sorted(f for f in fs if f in self.w), at[l]) for fs, l in rows]   # sorted: the same input always gives the same shelves
        for _ in range(epochs):
            rng.shuffle(data)
            for fs, y in data:
                p = self.probs(fs); p[y] -= 1; x = 1 / math.sqrt(len(fs) or 1); size = sum(e * e for e in p) * x * x
                self.bias = [b - 0.02 * e for b, e in zip(self.bias, p)]
                for f in fs:
                    g2[f] += size; step = rate * x / math.sqrt(g2[f]); self.w[f] = [w * (1 - 1e-4) - step * e for w, e in zip(self.w[f], p)]
    def probs(self, fs):
        s = self.bias[:]; x = 1 / math.sqrt(len(fs) or 1)
        for f in fs: s = [a + x * b for a, b in zip(s, self.w[f])]
        top = max(s); e = [math.exp(v - top) for v in s]; t = sum(e); return [v / t for v in e]
    def guess(self, fs):
        """(label, probability)"""
        p = self.probs(sorted(f for f in fs if f in self.w)); i = max(range(len(p)), key=p.__getitem__); return self.labels[i], p[i]

def main():
    cat = load("catalog.json"); det = load("details.json", {"items": {}, "genres": [], "langs": []}); tg = load("tags.json", {"items": {}, "tags": []})
    # novels the full catalog does not have yet (fresh.py) get a shelf too
    have, gi = {r[0] for r in cat["items"]}, {g: i for i, g in enumerate(cat["genres"])}
    cat["items"] += [[*r[:5], [gi[g] for g in (r[5] if len(r) > 5 else []) if g in gi]] for r in load("fresh.json", {"new": []})["new"] if r[0] not in have]
    read = load("class_read.json", {"items": {}})["items"]; desc = {}
    for f in glob.glob(os.path.join(HERE, "desc", "*.json")): desc.update(json.load(open(f, encoding="utf-8")))
    rows = []
    for r in cat["items"]:
        d = det["items"].get(r[0]); genres = {cat["genres"][g] for g in r[5]} | ({det["genres"][g] for g in d[3]} if d else set())
        tags = {tg["tags"][i] for i in tg["items"].get(r[0], [])}; text = desc.get(r[0], "")
        lead = lead_of(genres, tags, text); lang = LANG.get(det["langs"][d[0]], "") if d else ""
        rows.append({"r": r, "genres": genres, "tags": tags, "desc": text, "lead": lead, "cat": by_genre(genres, lead), "lang": lang, "d": d})
    mood = lambda x: x["genres"] - set().union(*(s for _, s in RULES))      # what is left when the deciding genres are hidden
    f_cat = lambda x: features(x["r"], mood(x), x["tags"], x["desc"])
    f_lang = lambda x: author_shape(x["r"]) | {"t:" + w for w in words(x["r"][1])} | {"g:" + g for g in x["genres"]}
    known, spoken = [x for x in rows if x["cat"]], [x for x in rows if x["lang"]]

    if "--test" in sys.argv:
        random.seed(5)
        for name, pool, fs, field in (("category", known, f_cat, "cat"), ("origin", spoken, f_lang, "lang")):
            pool = pool[:]; random.shuffle(pool); cut = len(pool) // 5; model = Model([(fs(x), x[field]) for x in pool[cut:]])
            for label, part in (("with description", [x for x in pool[:cut] if x["desc"]]), ("title only", [x for x in pool[:cut] if not x["desc"]])):
                res = [(model.guess(fs(x)), x[field]) for x in part]
                if not res: continue
                sure = [a[0] == b for a, b in res if a[1] >= 0.5]
                print("%s, %s: %.0f%% of %d right; when sure (%d) %.0f%%" % (name, label, 100 * sum(a[0] == b for a, b in res) / len(res), len(res), len(sure), 100 * sum(sure) / max(1, len(sure))))
                if field == "cat": print("    acceptable (one of the novel's own categories): %.0f%%" % (100 * sum(a[0] in fits(x) for (a, _), x in zip(res, part)) / len(res)))
        m = [(lead_of(x["genres"], set(), x["desc"]), "m" if "male-protagonist" in x["tags"] else "f") for x in rows if ("male-protagonist" in x["tags"]) != ("female-protagonist" in x["tags"])]
        said = [a == b for a, b in m if a != "u"]; print("lead without the tag: %d of %d decided, %.0f%% right" % (len(said), len(m), 100 * sum(said) / max(1, len(said))))
        return

    model, origin = Model([(f_cat(x), x["cat"]) for x in known]), Model([(f_lang(x), x["lang"]) for x in spoken]) if len(spoken) > 500 else None
    items, count = {}, collections.Counter()
    for x in rows:
        slug, c, lead, lang, est = x["r"][0], x["cat"], x["lead"], x["lang"], False
        seen = read.get(slug, "")
        if not c:
            est = True
            c = next((c for t, c in TAG_CAT.items() if t in x["tags"]), "") or (seen[0] if seen and seen[0] != "x" else "")
            if not c:
                g, p = model.guess(f_cat(x)); c = g if p >= 0.3 else "x"
        if lead == "u" and seen: lead = seen[1]
        if not lang:
            lang = seen[2] if seen and seen[2] != "u" else ""
            if not lang and origin:
                g, p = origin.guess(f_lang(x)); lang = (g if p >= 0.8 else "e" if g == "e" and p >= 0.6 else "t" if g != "e" and p >= 0.6 else "u")
        code = c + lead + (lang or "u") + ("~" if est else ""); d = x["d"]
        items[slug] = [code, round(d[1] * 10), d[2]] if d and d[2] else code
        count[CATS.get(c, "unknown")] += 1; count["estimated"] += est; count["lead " + lead] += 1; count["origin " + (lang or "u")] += 1
    data = {"updatedAt": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "items": items}
    out = os.path.join(HERE, "class.json")
    with open(out + ".tmp", "w", encoding="utf-8") as f: json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(out + ".tmp", out)
    print("wrote", len(items), "novels", os.path.getsize(out) // 1024, "KB", dict(count))

if __name__ == "__main__": main()
