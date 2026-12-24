"""Build tags.json from novelping tag lists (stdlib only, Python 3.12).
Usage: python catalog/tags.py [max_pages] [--only slug,slug] [--minutes M]
       python catalog/tags.py --new     each tag newest first, up to the first page that adds nothing (minutes, not hours)
"""
import argparse, datetime, html, json, os, re, time, urllib.error, urllib.request

# Chosen from /tags, which lists how many novels carry each tag: a tag with a handful is no use as a filter.
TAGS = [
    "reincarnation", "transmigration", "system", "weak-to-strong", "cultivation",
    "overpowered-protagonist", "game-elements", "level-system", "apocalypse",
    "kingdom-building", "academy", "villain", "second-chance", "time-travel",
    "time-loop", "virtual-reality", "dungeons", "evolution", "survival",
    "magic", "sword-and-magic", "sword-wielder", "alchemy", "crafting",
    "farming", "beast-companions", "dragons", "romantic-subplot", "harem",
    "female-protagonist", "male-protagonist", "antihero-protagonist", "revenge",
    "slow-growth-at-start", "accelerated-growth", "hidden-abilities", "summoning-magic",
    "world-hopping", "sect-development", "territory-management",
    "harem-seeking-protagonist", "clever-protagonist", "ruthless-protagonist", "army-building",
]
MAX_PAGES = 150
NEW_PAGES = 10
# these two decide the male / female lead shelves, so they are read to their last page
TO_THE_END = {"male-protagonist", "female-protagonist"}
BASE = "https://novelping.com"
UA = "maktabati-tags/1.0 (personal reading-list app; weekly)"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "tags.json")


def get(path, deadline):
    """None means failure/time limit; an empty page (including 404) ends a list."""
    for attempt in range(3):
        if time.monotonic() >= deadline: return None
        try:
            req = urllib.request.Request(BASE + path, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=30) as r:
                body = r.read().decode("utf-8", "ignore")
            time.sleep(1.2)
            return body
        except urllib.error.HTTPError as e:
            if e.code == 404:
                time.sleep(1.2)
                return ""
            print("retry", path, e, flush=True)
        except Exception as e:
            print("retry", path, e, flush=True)
        time.sleep(min(5 * (attempt + 1), max(0, deadline - time.monotonic())))
    return None


def parse(page):
    out, seen = [], set()
    for block in re.findall(r'<h3\b[^>]*class=[\"\']novel-title[\"\'][^>]*>(.*?)</h3>', page, re.S):
        m = re.search(r'href=[\"\'](?:https://novelping\.com)?/book/([^/\"\'?#]+)[\"\']', block)
        if m:
            slug = html.unescape(m.group(1))
            if slug not in seen: out.append(slug); seen.add(slug)
    return out


def write(entries, names, previous_count):
    items = {}
    for i, tag in enumerate(names):
        for slug in sorted(entries[tag]): items.setdefault(slug, []).append(i)
    if not items or len(items) < previous_count * 0.8:
        print("only %d tagged novels (previously %d), tags not written" % (len(items), previous_count), flush=True)
        return False
    data = {"source": "novelping.com",
            "updatedAt": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
            "tags": names, "items": items}
    tmp = OUT + ".tmp"
    try:
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
        os.replace(tmp, OUT)
    finally:
        if os.path.exists(tmp): os.unlink(tmp)
    print("wrote", len(items), "tagged novels", flush=True)
    return True


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("max_pages", nargs="?", type=int, default=MAX_PAGES)
    parser.add_argument("--only", help="comma-separated slugs from TAGS")
    parser.add_argument("--minutes", type=float, default=300)
    parser.add_argument("--new", action="store_true")
    args = parser.parse_args()
    if args.max_pages < 1 or not 0 < args.minutes < float("inf"):
        parser.error("max_pages and minutes must be positive and finite")
    selected = set(args.only.split(",")) if args.only is not None else set(TAGS)
    if selected - set(TAGS): parser.error("unknown tags: " + ",".join(sorted(selected - set(TAGS))))
    try:
        with open(OUT, encoding="utf-8") as f: prev = json.load(f)
        names = list(TAGS)     # a tag taken off the list leaves the file too
        entries = {tag: set() for tag in names}
        for slug, indexes in prev["items"].items():
            for i in indexes:
                if prev["tags"][i] in entries: entries[prev["tags"][i]].add(slug)
        previous_count = len(prev["items"])
    except FileNotFoundError:
        names, entries, previous_count = list(TAGS), {tag: set() for tag in TAGS}, 0
    deadline = time.monotonic() + args.minutes * 60
    saved = False
    for tag in TAGS:
        if tag not in selected: continue
        if time.monotonic() >= deadline: break
        if args.new:
            for p in range(1, NEW_PAGES + 1):
                rows = set(parse(get("/tag/%s?sort=NEW&page=%d" % (tag, p), deadline) or "")) - entries[tag]
                if not rows: break
                entries[tag] |= rows
            continue
        found, complete = set(), False
        for p in range(1, (max(args.max_pages, 1000) if tag in TO_THE_END else args.max_pages) + 1):
            page = get("/tag/%s?page=%d" % (tag, p), deadline)
            if page is None: break
            rows = parse(page)
            if not rows:
                complete = p > 1
                break
            found.update(rows)
        # An interrupted crawl, or one that stopped at max_pages, may add discoveries, but must not drop unread pages.
        if found: entries[tag] = found if complete else entries[tag] | found
        print("tag", tag, len(entries[tag]), "novels", flush=True)
        saved = write(entries, names, previous_count) or saved
    if not saved:
        saved = write(entries, names, previous_count)
    return 0 if saved or previous_count else 1


if __name__ == "__main__":
    raise SystemExit(main())
