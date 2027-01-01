"""Descriptions for the novels descs.py could not find, from two more sites whose robots.txt allows their novel pages:
fanmtl.com (the same slugs as novelping) and wtr-lab.com (looked up by name in the novel list it publishes).
A description is taken only when the page carries exactly the novel's name. Novels of 300 chapters and more that the
reader may be offered come first, then the rest, most read first. What was looked for is kept in desc_tried.json, so a
novel is asked for again only after RETRY days. A site that refuses (401, 403, 429) is left alone for the run; one that does not answer 8 times in a row, for half an hour.
Usage: python catalog/more_descs.py [minutes]      (default 60; saves every 50; stdlib only)"""
import datetime, html, json, os, re, sys, time, urllib.error, urllib.request
MINUTES = float(sys.argv[1]) if len(sys.argv) > 1 else 60
RETRY = 60
HERE = os.path.dirname(os.path.abspath(__file__)); DIR, TRIED = os.path.join(HERE, "desc"), os.path.join(HERE, "desc_tried.json")
UA = "maktabati-catalog/1.0 (personal reading-list app)"
fails, rest = {}, {}      # failures in a row; when a silent site may be asked again

def shard(slug):     # the same hash as descs.py and catalog.js
    h = 5381
    for c in slug: h = (h * 33 + ord(c)) & 0xFFFFFFFF
    return "%02x" % (h & 255)
key = lambda t: re.sub(r"[^a-z0-9]", "", html.unescape(t).lower())

def get(url):
    """The page, None when there is none, "" when the site cannot be asked now"""
    host = url.split("/")[2]
    if fails.get(host, 0) >= 99 or time.time() < rest.get(host, 0): return ""
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=30) as r: body = r.read().decode("utf-8", "ignore")
        fails[host] = 0; time.sleep(1.2); return body
    except urllib.error.HTTPError as e:
        time.sleep(1.2)
        if e.code in (404, 410): fails[host] = 0; return None
        fails[host] = 99 if e.code in (401, 403, 429) else fails.get(host, 0) + 1; print(host, e.code, flush=True); return ""
    except Exception as e:
        fails[host] = fails.get(host, 0) + 1; print(host, e, flush=True); time.sleep(4)
        if fails[host] >= 8: fails[host], rest[host] = 0, time.time() + 1800     # not answering: half an hour of quiet, then again
        return ""

def tidy(text):
    lines = [re.sub(r"\s+", " ", l).strip() for l in text.split("\n")]
    lines = [l for l in lines if l and not re.search(r"discord\.gg|patreon\.com|https?://|fanmtl|wtr-?lab|^(summary|description|synopsis)\W*$|show more", l, re.I)]
    t = "\n".join(lines); t = t if len(t) <= 1200 else t[:1200].rsplit(".", 1)[0] + ".…"
    return t if len(t) >= 40 else ""

def fan_page(page, title):
    h = re.search(r"<h1[^>]*>(.*?)</h1>", page, re.S)
    if not h or key(re.sub(r"<[^>]+>", "", h.group(1))) != key(title): return ""
    i = page.find('class="summary"'); m = re.search(r'<div class="content"[^>]*>(.*?)</div>', page[i:i + 9000], re.S) if i >= 0 else None
    return tidy(html.unescape(re.sub(r"<[^>]+>", " ", re.sub(r"(?i)<br\s*/?>|</p>", "\n", m.group(1))))) if m else ""

def wtr_page(page, title):
    m = re.search(r'"description":("(?:[^"\\]|\\.)*")', page); t = re.search(r"<title>([^<]*)", page)
    if not m or not t or key(title) not in key(t.group(1)): return ""
    return tidy(json.loads(m.group(1)))

def wtr_index():
    out = {}
    for u in re.findall(r"<loc>([^<]+/novels/sitemap/[^<]+)", get("https://wtr-lab.com/novels/index.xml") or ""):
        for l in re.findall(r"<loc>(https://wtr-lab\.com/en/novel/\d+/[^/<]+)", get(u) or ""): out.setdefault(key(l.rsplit("/", 1)[1]), l)
    return out

def main():
    load = lambda n, d: json.load(open(os.path.join(HERE, n), encoding="utf-8")) if os.path.exists(os.path.join(HERE, n)) else d
    files = {}
    for k in ("%02x" % i for i in range(256)): files[k] = load(os.path.join("desc", k + ".json"), {})
    tried, avoid, today = load("desc_tried.json", {}), load("avoid.json", {"items": {}})["items"], datetime.date.today().toordinal()
    rows = [r for r in load("catalog.json", {})["items"] + load("fresh.json", {"new": []})["new"] if not files[shard(r[0])].get(r[0]) and today - tried.get(r[0], 0) >= RETRY]
    rows.sort(key=lambda r: not (r[3] >= 300 and r[0] not in avoid))
    print(len(rows), "without a description", flush=True)
    if not rows: return
    wtr = wtr_index(); end = time.time() + MINUTES * 60; print(len(wtr), "names on wtr-lab", flush=True)
    dirty, done, found = set(), 0, {"fanmtl": 0, "wtr-lab": 0}
    def save():
        for k in dirty: json.dump(files[k], open(os.path.join(DIR, k + ".json"), "w", encoding="utf-8", newline="\n"), ensure_ascii=False, separators=(",", ":"), sort_keys=True)
        dirty.clear(); json.dump(tried, open(TRIED, "w", encoding="utf-8", newline="\n"), separators=(",", ":"), sort_keys=True)
    for r in rows:
        if time.time() > end or all(fails.get(h, 0) >= 99 or time.time() < rest.get(h, 0) for h in ("www.fanmtl.com", "wtr-lab.com")): break
        slug, title = r[0], r[1]; text, asked = "", True
        link = wtr.get(key(title)) if len(key(title)) >= 9 else None
        if link:
            p = get(link); asked = p != ""; text = wtr_page(p, title) if p else ""
            found["wtr-lab"] += bool(text)
        if not text:
            p = get("https://www.fanmtl.com/novel/%s.html" % slug); asked = asked and p != ""; text = fan_page(p, title) if p else ""
            found["fanmtl"] += bool(text)
        if text: k = shard(slug); files[k][slug] = text; dirty.add(k)
        elif asked: tried[slug] = today
        done += 1
        if done % 50 == 0: save()
        if done % 500 == 0: print("looked for", done, found, flush=True)
    save(); print("this run: looked for", done, found, "| left", len(rows) - done, flush=True)
if __name__ == "__main__": main()
