"""Build trending.json from the sites' hot lists (stdlib only, Python 3.12).
Each row carries "d", the day it entered the list ("" when it was there before we started counting).
freewebnovel is not read: its only popularity list is an all-time one that never moves. webnovel refuses scripts (403)."""
import datetime, html, json, os, re, time, urllib.request

# the list, how its later pages are asked for, and how many pages (20 novels each)
SOURCES = {
    "novelping": ("https://novelping.com/sort/hot", "?page=%d", 5),
    "novelfull": ("https://novelfull.com/hot-novel", "?page=%d", 2),
}
UA = "maktabati-trending/1.0 (personal reading-list app; daily)"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "trending.json")


def get(url):
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=30) as r:
                body = r.read().decode("utf-8", "ignore")
            time.sleep(1.2)
            return body
        except Exception as e:
            print("retry", url, e, flush=True); time.sleep(5 * (attempt + 1))
    return ""


def parse(page, source):
    cls, path = {
        "novelping": ("novel-title", r'/book/([^/"\'?#]+)'),
        "novelfull": ("truyen-title", r'/([^/"\'?#]+)\.html'),
    }[source]
    out, seen = [], set()
    for block in re.findall(r'<h3\b[^>]*class=["\']' + cls + r'["\'][^>]*>(.*?)</h3>', page, re.S):
        m = re.search(r'<a\b[^>]*href=["\'](?:https?://' + source + r'\.com)?' + path + r'["\'][^>]*>(.*?)</a>', block, re.S)
        if not m: continue
        slug = html.unescape(m.group(1))
        title = " ".join(html.unescape(re.sub(r'<[^>]+>', '', m.group(2))).split())
        if title and slug not in seen:
            out.append({"slug": slug, "title": title}); seen.add(slug)
    return out


def collect(source):
    url, more, pages = SOURCES[source]
    out, seen = [], set()
    for p in range(1, pages + 1):
        rows = [r for r in parse(get(url if p == 1 else url + more % p), source) if r["slug"] not in seen]
        if not rows: break
        out += rows; seen.update(r["slug"] for r in rows)
    return out


def dated(rows, before, today):
    """Give each row the day it entered the list. A list read deeper than last time says nothing about the extra places."""
    known = {r["slug"]: r.get("d", "") for r in before}
    return [{**r, "d": known[r["slug"]] if r["slug"] in known else today if i < len(before) else ""} for i, r in enumerate(rows)]


def main():
    try:
        with open(OUT, encoding="utf-8") as f: prev = json.load(f)
    except FileNotFoundError: prev = {}
    sources = {}
    today = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d")
    for source in SOURCES:
        rows, before = collect(source), prev.get("sources", {}).get(source, [])
        sources[source] = dated(rows, before, today) if len(rows) >= 5 else before
        print(source, len(rows), "read,", len(sources[source]), "kept", flush=True)
    if not any(sources.values()):
        print("no trending lists read, trending not written", flush=True)
        return 1
    data = {"updatedAt": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
            "sources": sources}
    tmp = OUT + ".tmp"
    try:
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
        os.replace(tmp, OUT)
    finally:
        if os.path.exists(tmp): os.unlink(tmp)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
