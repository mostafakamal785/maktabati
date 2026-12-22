"""Collect what freewebnovel says about each novel besides its description: genres, original language, rating.
Its robots.txt allows every page. Only novels already known to have a page there (a non-empty description in
catalog/desc/) are visited; novels without a clear main category come first, then the most read.
A novel is visited again after REFRESH days, so ratings stay roughly current with a few hundred pages a day.
Output catalog/details.json: {"updatedAt","genres":[...],"langs":[...],"items":{slug:[lang index, rating, votes, [genre indexes], day checked]}}
Usage: python catalog/details.py [minutes]      (default 200; saves every 50; stdlib only)"""
import datetime, glob, html, json, os, re, sys, time, urllib.error, urllib.request

MINUTES = float(sys.argv[1]) if len(sys.argv) > 1 else 200
REFRESH = 30
BASE = "https://freewebnovel.com/novel/"
UA = "maktabati-catalog/1.0 (personal reading-list app)"
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "details.json")
# genres that already decide a novel's main category (the same sets as CATEGORIES in the app's filters.js)
CLEAR = {"Fan Fiction", "Fan Fic", "Xianxia", "Xuanhuan", "Wuxia", "Eastern", "Martial Arts", "Game", "Video Games", "Litrpg", "Sci Fi", "Mecha",
         "Horror", "Thriller", "War", "Military", "Historical", "Sports", "Fantasy", "Magic", "Supernatural", "Isekai", "Urban Fantasy",
         "Magical Realism", "Urban", "Modern Life", "School Life", "Realistic", "Romance", "Josei", "Shoujo", "Action", "Adventure"}

def get(slug):
    """The page, None when there is no such novel, or "" when the site could not be reached."""
    for attempt in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(BASE + slug, headers={"User-Agent": UA}), timeout=30) as r:
                body = r.read().decode("utf-8", "ignore")
            time.sleep(1.2)
            return body
        except urllib.error.HTTPError as e:
            time.sleep(1.2)
            if e.code == 404: return None
            print("retry", slug, e.code, flush=True); time.sleep(5 * (attempt + 1))
        except Exception as e:
            print("retry", slug, e, flush=True); time.sleep(5 * (attempt + 1))
    return ""

def parse(page):
    """(language, rating, votes, genres), or None when the page does not look like a novel page."""
    meta = lambda name: (re.search(r'<meta property="og:novel:%s" content="([^"]*)"' % name, page) or [None, None])[1]
    if meta("novel_name") is None: return None
    text = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", page))
    m = re.search(r"(\d(?:\.\d+)?) / 5 \( ?([\d,]+) votes? ?\)", text)
    lang = re.sub(r"\s*Novel$", "", html.unescape(meta("category") or "")).strip()
    genres = [g.strip() for g in html.unescape(meta("genre") or "").split(",") if g.strip()]
    return lang, float(m.group(1)) if m else 0, int(m.group(2).replace(",", "")) if m else 0, genres

def main():
    catalog = json.load(open(os.path.join(HERE, "catalog.json"), encoding="utf-8"))
    has_page = set()
    for f in glob.glob(os.path.join(HERE, "desc", "*.json")):
        has_page.update(s for s, d in json.load(open(f, encoding="utf-8")).items() if d)
    try:
        old = json.load(open(OUT, encoding="utf-8"))
        items = {s: [old["langs"][r[0]], r[1], r[2], [old["genres"][g] for g in r[3]], r[4]] for s, r in old["items"].items()}
    except FileNotFoundError: items = {}
    today = datetime.datetime.now(datetime.timezone.utc).toordinal()

    def write():
        langs = sorted({r[0] for r in items.values()}); genres = sorted({g for r in items.values() for g in r[3]})
        li, gi = {x: i for i, x in enumerate(langs)}, {x: i for i, x in enumerate(genres)}
        data = {"source": "freewebnovel.com", "updatedAt": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "genres": genres, "langs": langs,
                "items": {s: [li[r[0]], r[1], r[2], [gi[g] for g in r[3]], r[4]] for s, r in sorted(items.items())}}
        with open(OUT + ".tmp", "w", encoding="utf-8") as f: json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
        os.replace(OUT + ".tmp", OUT)

    unclear = lambda r: not ({catalog["genres"][g] for g in r[5]} & CLEAR)
    todo = [r for r in catalog["items"] if r[0] in has_page and (r[0] not in items or today - items[r[0]][4] >= REFRESH)]
    todo.sort(key=lambda r: (r[0] in items, not unclear(r)))     # stable: most read first inside each group
    print(len(todo), "to visit,", len(items), "known", flush=True)
    end, done, strange = time.time() + MINUTES * 60, 0, 0
    for r in todo:
        if time.time() > end: break
        page = get(r[0])
        if not page: continue
        found = parse(page)
        if found is None:
            strange += 1
            if strange >= 20 and not done: sys.exit("pages are not in the expected shape, nothing written")
            continue
        items[r[0]] = [*found, today]; done += 1
        if done % 50 == 0: write()
        if done % 500 == 0: print("visited", done, flush=True)
    if done: write()
    print("this run:", done, "visited,", strange, "unreadable,", len(items), "known", flush=True)

if __name__ == "__main__": main()
