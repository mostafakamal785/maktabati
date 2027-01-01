"""How long are the chapters of the shorter novels? A novel of 200 long chapters can hold more than one of 400 short ones.
One chapter of each is opened on freewebnovel (its robots.txt allows every page), its words are counted, and only the
count is kept. Novels of 75 to 299 chapters that have a page there, most read first; each is measured once.
Output catalog/length.json: {"updatedAt", "items": {slug: words, 0 when the chapter could not be read}}
Usage: python catalog/length.py [minutes]      (default 60; stdlib only)"""
import datetime, html, json, os, re, sys, time, urllib.error, urllib.request
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, "length.json")
UA = "maktabati-catalog/1.0 (personal reading-list app)"

def words(page):
    """Words from the start of the chapter to the comments; 0 when this is not a chapter page"""
    i = page.find('id="article"')
    if i < 0: return 0
    ends = [e for e in (page.find(k, i) for k in ('chapter comments', 'id="comments', 'class="m-comment', 'Use arrow keys')) if e > 0]
    body = re.sub(r"(?s)<(script|style).*?</\1>", " ", page[page.find(">", i) + 1:min(ends, default=len(page))])
    return len(html.unescape(re.sub(r"<[^>]+>", " ", body)).split())

def get(slug, chapter):
    for attempt in range(2):
        try:
            with urllib.request.urlopen(urllib.request.Request("https://freewebnovel.com/novel/%s/chapter-%d" % (slug, chapter), headers={"User-Agent": UA}), timeout=30) as r:
                body = r.read().decode("utf-8", "ignore")
            time.sleep(1.2); return body
        except urllib.error.HTTPError as e:
            time.sleep(1.2)
            if e.code == 404: return ""
        except Exception: pass
        time.sleep(5)
    return None

def main():
    minutes = float(sys.argv[1]) if len(sys.argv) > 1 else 60
    load = lambda n, d: json.load(open(os.path.join(HERE, n), encoding="utf-8")) if os.path.exists(os.path.join(HERE, n)) else d
    cat, pages, skip = load("catalog.json", None), load("details.json", {"items": {}})["items"], load("avoid.json", {"items": {}})["items"]
    items = load("length.json", {"items": {}})["items"]
    todo = [r for r in cat["items"] if 75 <= r[3] < 300 and r[0] in pages and r[0] not in items and r[0] not in skip]
    print(len(todo), "to measure,", len(items), "known", flush=True)
    def write():
        with open(OUT + ".tmp", "w", encoding="utf-8") as f: json.dump({"updatedAt": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "items": items}, f, separators=(",", ":"))
        os.replace(OUT + ".tmp", OUT)
    end, done, failed = time.time() + minutes * 60, 0, 0
    for r in todo:
        if time.time() > end or failed >= 15: break
        page = get(r[0], 20)
        if page is None: failed += 1; continue
        failed = 0; n = words(page); items[r[0]] = n if n >= 150 else 0; done += 1
        if done % 50 == 0: write()
    if done: write()
    print("measured", done, "| known", len(items), "| left", len(todo) - done)
if __name__ == "__main__": main()
