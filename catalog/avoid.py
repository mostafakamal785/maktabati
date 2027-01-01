"""Mark the catalog novels with themes the reader never wants suggested: boys' love, girls' love, futanari, and a
hero who turns into a woman. Three sources: the genres (catalog.json, details.json), novelping's own tag pages
(/tag/, allowed by its robots.txt), and plain words in the title or description.
Output catalog/avoid.json: {"updatedAt", "tagged": {slug: letters from the tag pages}, "items": {slug: letters}}
  letters: b boys' love, g girls' love, f futanari, t gender change
Usage: python catalog/avoid.py [--offline]      (about two minutes; stdlib only)"""
import collections, datetime, glob, json, os, re, sys, time
import importlib.util
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, "avoid.json")

TAGS = {"yaoi": "b", "bl": "b", "shounen-ai": "b", "shounen-ai-subplot": "b", "manly-gay-couple": "b", "yuri": "g", "shoujo-ai": "g", "shoujo-ai-subplot": "g",
        "futanari": "f", "male-to-female": "t", "gender-bender": "t", "transgender": "t"}
GENRES = {"yaoi": "b", "shounen ai": "b", "yuri": "g", "shoujo ai": "g", "lgbt+": "b", "gender bender": "t"}
plain = lambda g: re.sub(r"[-_\s]+", " ", g).strip().lower()      # the sites write "Shounen Ai", "Shounen-Ai", "LGBT+"
WORDS = [("b", re.compile(r"\byaoi\b|\bboys['’]? love\b", re.I)), ("b", re.compile(r"(?<![A-Za-z])BL(?![A-Za-z])")),
         ("g", re.compile(r"\bgirls['’]? love\b|\byuri[ /-](?:novel|harem|romance|story|love|content|elements|light|sapphic)|[\[(#]\s*yuri\b", re.I)), ("g", re.compile(r"(?<![A-Za-z])GL(?![A-Za-z])")),
         ("f", re.compile(r"\b(?:futanari|futa)\b", re.I)), ("t", re.compile(r"\bgender[- ]?(?:bend\w*|swap\w*)\b|\bmale[- ]to[- ]female\b|\bsex[- ]change\b", re.I))]
# "no yaoi", and the lists of what the reader will not find
NOT = re.compile(r"\b(?:no|not|non|without|isn['’]t|never|zero|anti)\b[^.!?\n]{0,25}$|\b(?:not|won['’]t|can['’]t|don['’]t) (?:find|expect|include|contain)[\s\S]{0,200}$", re.I)

def in_words(text):
    out = set()
    for letter, p in WORDS:
        if any(not NOT.search(text[max(0, m.start() - 240):m.start()]) for m in p.finditer(text)): out.add(letter)
    return out

def main():
    load = lambda n, d=None: json.load(open(os.path.join(HERE, n), encoding="utf-8")) if os.path.exists(os.path.join(HERE, n)) else d
    cat, det, old = load("catalog.json"), load("details.json", {"items": {}, "genres": []}), load("avoid.json", {"tagged": {}})
    tagged = collections.defaultdict(set, {s: set(v) for s, v in old["tagged"].items()})
    if "--offline" not in sys.argv:
        spec = importlib.util.spec_from_file_location("tags", os.path.join(HERE, "tags.py")); tags = importlib.util.module_from_spec(spec); spec.loader.exec_module(tags)
        deadline = time.monotonic() + 20 * 60
        for tag, letter in TAGS.items():
            n = 0
            for p in range(1, 60):
                page = tags.get("/tag/%s?page=%d" % (tag, p), deadline)
                rows = tags.parse(page) if page else []
                if not rows: break
                n += len(rows)
                for s in rows: tagged[s].add(letter)      # a mark is only ever added: a page that fails loses nothing
            print(tag, n, flush=True)
    desc = {}
    for f in glob.glob(os.path.join(HERE, "desc", "*.json")): desc.update(json.load(open(f, encoding="utf-8")))
    rows, items = list(cat["items"]) + [r for r in load("fresh.json", {"new": []}).get("new", [])], {}
    for r in rows:
        d = det["items"].get(r[0]); names = {cat["genres"][g] if isinstance(g, int) else g for g in (r[5] if len(r) > 5 else [])} | ({det["genres"][g] for g in d[3]} if d else set())
        marks = {GENRES[plain(g)] for g in names if plain(g) in GENRES} | tagged.get(r[0], set()) | in_words(r[1] + " \n " + desc.get(r[0], ""))
        if marks: items[r[0]] = "".join(sorted(marks))
    data = {"updatedAt": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "tagged": {s: "".join(sorted(v)) for s, v in sorted(tagged.items())}, "items": dict(sorted(items.items()))}
    if old.get("items") and len(items) < 0.8 * len(old["items"]): sys.exit("only %d marked (had %d), not written" % (len(items), len(old["items"])))
    with open(OUT + ".tmp", "w", encoding="utf-8") as f: json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(OUT + ".tmp", OUT); print("marked", len(items), dict(collections.Counter(c for v in items.values() for c in v)))
if __name__ == "__main__": main()
