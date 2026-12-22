"""Build trending.json from allowed hot/popular lists (stdlib only, Python 3.12)."""
import datetime, html, json, os, re, time, urllib.request

SOURCES = {
    "novelping": "https://novelping.com/sort/hot",
    "novelfull": "https://novelfull.com/hot-novel",
    "freewebnovel": "https://freewebnovel.com/sort/most-popular",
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
    # The sidebar reuses title rows for unrelated recommendations.
    if source == "freewebnovel":
        page = re.split(r'<div\b[^>]*class=["\']col-slide["\']', page, maxsplit=1)[0]
    cls, path = {
        "novelping": ("novel-title", r'/book/([^/"\'?#]+)'),
        "novelfull": ("truyen-title", r'/([^/"\'?#]+)\.html'),
        "freewebnovel": ("tit", r'/novel/([^/"\'?#]+)'),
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


def main():
    try:
        with open(OUT, encoding="utf-8") as f: prev = json.load(f)
    except FileNotFoundError: prev = {}
    sources = {}
    for source, url in SOURCES.items():
        rows = parse(get(url), source)
        sources[source] = rows if len(rows) >= 5 else prev.get("sources", {}).get(source, [])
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
