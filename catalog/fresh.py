"""Newest chapter numbers between two weekly catalogs: writes catalog/fresh.json several times a day.
Reads novelping's /sort/hot, whose novels the popular list behind catalog.json sometimes leaves out, then
/sort/updates (robots.txt allows both), most recently updated novels first, and stops when
STOP pages in a row bring nothing new, so a run after a few hours reads a few dozen pages at most.
Output: {"updatedAt", "items": {slug: [latest, 1 if completed]}, "new": [[slug, title, author, latest, 1 if completed, [genres]]], "genresAt"}
"items" holds only novels ahead of catalog.json, "new" those it does not have yet; the weekly rebuild empties both.
Once a day each genre's newest novels are read too, which gives the "new" ones their genres.
A run cut short writes nothing: a half-read list would make the next run stop early and miss the rest.
Usage: python catalog/fresh.py [max_pages]      (stdlib only)"""
import datetime, html, json, os, re, sys, time, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "fresh.json")
URL = "https://novelping.com/sort/updates?page=%d"
HOT = "https://novelping.com/sort/hot?page=%d"
HOT_PAGES = 5
GENRE = "https://novelping.com/novelping-genres/%s?sort=NEW&page=%d"
GENRE_PAGES = 5
UA = "maktabati-fresh/1.0 (personal reading-list app; every 3 hours)"
STOP = 3
MAX_PAGES = 400

def get(url):
    for attempt in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=30) as r:
                body = r.read().decode("utf-8", "ignore")
            time.sleep(1.2)
            return body
        except Exception as e:
            print("retry", url, e, flush=True); time.sleep(5 * (attempt + 1))
    return ""

# the same reading of a row as build.py, which cannot be imported without starting its crawl
def chapter_no(block):
    t = re.search(r'class="chr-text chapter-title">\s*([^<]*)', block)
    text = html.unescape(t.group(1)) if t else ""
    if re.search(r"side[\s-]*stor|\bextra\b|\bspecial\b", text, re.I): return 0
    m = re.search(r"\b(?:chapter|ch\.?)\s*(\d+)", text, re.I) or re.search(r'/book/[^"/]+/[a-z]*chapter-(\d+)', block)
    return int(m.group(1)) if m else 0

def parse(page):
    out = []
    for block in page.split('<h3 class="novel-title">')[1:]:
        m = re.search(r'href="https://novelping\.com/book/([^"/]+)"\s+title="([^"]+)"', block)
        if not m: continue
        au = re.search(r'class="author"><span[^>]*></span>([^<]*)<', block)
        out.append([m.group(1), html.unescape(m.group(2)), html.unescape(au.group(1)).strip() if au else "",
                    chapter_no(block), 1 if "label-full" in block[:600] else 0])
    return out

disp = lambda g: re.sub(r"\s+", " ", g.replace("-", " ")).strip().title()   # as in build.py

def add_genres(new):
    """Read each genre newest first, going on only while its pages hold novels from new. True when the genres were found."""
    genres = sorted(set(html.unescape(g) for g in re.findall(r'href="(?:https://novelping\.com)?/novelping-genres/([^"?]+)"', get(HOT % 1))))
    for g in genres:
        for p in range(1, GENRE_PAGES + 1):
            hits = [r[0] for r in parse(get(GENRE % (urllib.request.quote(g, safe="&+-"), p))) if r[0] in new]
            for s in hits: new[s][5] = sorted({*new[s][5], disp(g)})
            if not hits: break
    return bool(genres)

def main(max_pages=MAX_PAGES):
    with open(os.path.join(HERE, "catalog.json"), encoding="utf-8") as f: base = {r[0]: (r[3], r[4]) for r in json.load(f)["items"]}
    try:
        with open(OUT, encoding="utf-8") as f: prev = json.load(f)
    except FileNotFoundError: prev = {"items": {}, "new": []}
    # what the weekly catalog has caught up with is dropped
    items = {s: v for s, v in prev["items"].items() if s in base and (v[0] > base[s][0] or v[1] > base[s][1])}
    new = {r[0]: [*r[:5], r[5] if len(r) > 5 else []] for r in prev["new"] if r[0] not in base}
    def take(rows):
        changed = 0
        for slug, title, author, latest, full in rows:
            if slug in base:
                was = items.get(slug, base[slug]); now = [max(latest, was[0]), max(full, was[1])]
                if now != list(was): items[slug] = now; changed += 1
            else:
                was = new.get(slug); row = [slug, title, author, max(latest, was[3] if was else 0), max(full, was[4]) if was else full, was[5] if was else []]
                if row != was: new[slug] = row; changed += 1
        return changed

    for p in range(1, HOT_PAGES + 1): take(parse(get(HOT % p)))
    quiet = 0
    for p in range(1, max_pages + 1):
        rows = parse(get(URL % p))
        if not rows:
            print("page", p, "could not be read, nothing written", flush=True); return 1
        quiet = 0 if take(rows) else quiet + 1
        if quiet >= STOP: break
    now = datetime.datetime.now(datetime.timezone.utc); genres_at = prev.get("genresAt", "")
    if new and genres_at != now.strftime("%Y-%m-%d") and add_genres(new): genres_at = now.strftime("%Y-%m-%d")
    data = {"source": "novelping.com", "updatedAt": now.strftime("%Y-%m-%dT%H:%MZ"), "genresAt": genres_at,
            "items": items, "new": list(new.values())}
    with open(OUT + ".tmp", "w", encoding="utf-8") as f: json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(OUT + ".tmp", OUT)
    print(p, "pages read,", len(items), "novels ahead of the catalog,", len(new), "new", flush=True)
    return 0

if __name__ == "__main__":
    raise SystemExit(main(int(sys.argv[1]) if len(sys.argv) > 1 else MAX_PAGES))
