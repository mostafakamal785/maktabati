"""Collect English descriptions for the catalog from freewebnovel.com, a little at a time.
freewebnovel's robots.txt allows every page, and its novel pages use the same slugs as novelping
(/novel/<slug>), so each catalog novel is looked up by its own slug, most-read first.

Saving in parts: descriptions go into 256 small files catalog/desc/<xx>.json (xx from a hash of the slug,
the same hash the app uses to find a novel's file). Every 50 novels the changed files are written, so a stop
loses at most 50; the next run skips every slug already in a file ("" = freewebnovel has no such novel).
Order: the hot lists, then novels fresh.py found before the weekly catalog, then the rest of the catalog.
A hot novel without a description is asked for again on every run, and searched by its name on libread.com
(robots.txt allows every page), which has it under another slug at times. RETRY of the much-read novels that
had none are searched the same way each day, a different part each time.
Usage: python catalog/descs.py [minutes]      (default 330: one GitHub Actions run; stdlib only)
       python catalog/descs.py --hot          only the hot and the new ones, a few minutes"""
import datetime, json, re, sys, time, html, os, urllib.request, urllib.error, urllib.parse

HOT_ONLY = "--hot" in sys.argv
MINUTES = 15 if HOT_ONLY else float(sys.argv[1]) if len(sys.argv) > 1 else 330
RETRY, RETRY_AMONG = 120, 6000
BASE = "https://freewebnovel.com/novel/"
SEARCH = "https://libread.com"
UA = "maktabati-catalog/1.0 (personal reading-list app)"
HERE = os.path.dirname(os.path.abspath(__file__))
DIR = os.path.join(HERE, "desc")

def shard(slug):
    # djb2, 32-bit; catalog.js computes the same number to fetch desc/<xx>.json
    h = 5381
    for c in slug: h = (h * 33 + ord(c)) & 0xFFFFFFFF
    return "%02x" % (h & 255)

def get(slug, base=BASE):
    """The page, None when freewebnovel has no such novel, or "" when the site could not be reached."""
    for attempt in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(base + slug, headers={"User-Agent": UA}), timeout=30) as r:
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

def description(page):
    i = page.find('class="abstract"')
    m = re.search(r'<div class="inner">(.*?)</div>', page[i:], re.S) if i >= 0 else None
    if not m: return ""
    paras = [re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", p))).strip() for p in re.findall(r"<p[^>]*>(.*?)</p>", m.group(1), re.S)]
    text = "\n".join(p for p in paras if p and not re.search(r"discord\.gg|patreon\.com", p, re.I))
    # long synopses end at a sentence near 1,200 characters
    return text if len(text) <= 1200 else text[:1200].rsplit(".", 1)[0] + ".…"

key = lambda t: re.sub(r"[^a-z0-9]", "", html.unescape(t).lower())
def by_name(title):
    """The description of the novel with exactly this name on libread, or ""."""
    if len(key(title)) < 5: return ""
    page = get("/search?searchkey=" + urllib.parse.quote_plus(title), SEARCH) or ""
    link = next((u for u, t in re.findall(r'href="(/libread/[^"/]+)"[^>]*title="([^"]+)"', page) if key(t) == key(title)), None)
    return description(get(link, SEARCH) or "") if link else ""

os.makedirs(DIR, exist_ok=True)
files = {}
for k in ("%02x" % i for i in range(256)):
    try: files[k] = json.load(open(os.path.join(DIR, k + ".json"), encoding="utf-8"))
    except Exception: files[k] = {}
known = {s for f in files.values() for s in f}
def load(name, empty):
    try: return json.load(open(os.path.join(HERE, name), encoding="utf-8"))
    except FileNotFoundError: return empty
have = lambda s: bool(files[shard(s)].get(s))
rows = load("catalog.json", {})["items"]; new = load("fresh.json", {"new": []})["new"]
titles = {r[0]: r[1] for r in rows + new}; slug_of = {}
for r in rows + new: slug_of.setdefault(key(r[1]), r[0])
hot = []
for source, listed in load("trending.json", {"sources": {}})["sources"].items():
    for r in listed:
        s = r["slug"] if r["slug"] in titles else slug_of.get(key(r["title"]))
        if s and s not in hot and not have(s): hot.append(s)
fresh = [r[0] for r in new if r[0] not in known and r[0] not in hot]
rest = [] if HOT_ONLY else [r[0] for r in rows if r[0] not in known and r[0] not in hot]
missed = [] if HOT_ONLY else [r[0] for r in rows[:RETRY_AMONG] if r[0] in known and not have(r[0]) and r[0] not in hot]
turn = datetime.date.today().toordinal() * RETRY % max(1, len(missed)); again = (missed[turn:] + missed[:turn])[:RETRY]
todo = hot + fresh + rest + again; named = set(hot) | set(fresh) | set(again)   # named: also searched by name
print(len(rows), "catalog novels,", len(known), "already looked up,", len(hot), "hot,", len(fresh), "new,", len(rest), "to go,", len(again), "again", flush=True)

def save(dirty):
    for k in dirty:
        json.dump(files[k], open(os.path.join(DIR, k + ".json"), "w", encoding="utf-8", newline="\n"), ensure_ascii=False, separators=(",", ":"), sort_keys=True)
    dirty.clear()

end, dirty, done, found = time.time() + MINUTES * 60, set(), 0, 0
for s in todo:
    if time.time() > end: break
    page = None if s in again else get(s)
    if page == "": continue          # site unreachable: try this one again next run
    d = (description(page) if page else "") or (by_name(titles[s]) if s in named else "")
    k = shard(s); files[k][s] = d; dirty.add(k); done += 1; found += bool(d)
    if done % 50 == 0:
        save(dirty); print("looked up", done, "found", found, flush=True)
save(dirty)
print("this run: looked up", done, "found", found, "| left", len(todo) - done)
