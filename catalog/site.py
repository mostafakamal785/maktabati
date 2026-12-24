"""Is the reading site still where the app sends its reader? Writes catalog/site.json once a day.
The site has changed its name before (novelbin, novelarrow, novelping), leaving every saved link dead.
One page that robots.txt allows is read. A refusal (403, 429) says nothing about readers, so it changes nothing;
two bad days in a row are needed before the app is told. A redirect to another address that still lists known
novels is reported as the new home.
Usage: python catalog/site.py      (stdlib only)"""
import datetime, json, os, re, sys, time, urllib.error, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "site.json")
URL = "https://novelping.com/sort/hot"
UA = "maktabati-site/1.0 (personal reading-list app; daily)"

def look(url=URL):
    """(state, final address, page): state is up, down or unknown"""
    for attempt in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=30) as r:
                return "up", r.geturl(), r.read().decode("utf-8", "ignore")
        except urllib.error.HTTPError as e:
            if e.code in (401, 403, 429): return "unknown", url, ""
            print("retry", e.code, flush=True)
        except Exception as e: print("retry", e, flush=True)
        time.sleep(5 * (attempt + 1))
    return "down", url, ""

def template(final, page, slugs):
    """The shape of a novel's address on this page, e.g. https://new.site/novel/{slug}; "" when no known novel is listed"""
    seen = {}
    for href in re.findall(r'href="([^"#?]+)"', page):
        u = urllib.parse.urljoin(final, href); head, _, slug = u.rstrip("/").rpartition("/")
        if slug in slugs and urllib.parse.urlsplit(u).hostname == urllib.parse.urlsplit(final).hostname: seen.setdefault(head, set()).add(slug)
    best = max(seen, key=lambda h: len(seen[h]), default="")
    return best + "/{slug}" if best and len(seen[best]) >= 5 else ""

def judge(old, state, final, page, slugs, today):
    """The new content of site.json, or None when nothing should be written"""
    if state == "unknown": return None
    tpl = template(final, page, slugs) if state == "up" else ""
    host = lambda u: (urllib.parse.urlsplit(u).hostname or "").removeprefix("www.")
    if tpl and host(final) == host(URL): return {"ok": True, "since": old.get("since", today) if old.get("ok") else today, "bad": 0}
    if old.get("bad") and old.get("day") == today and not tpl: return None     # several runs a day count as one bad day
    bad = old.get("bad", 0) + 1; new = {"ok": bad < 2 and old.get("ok", True), "since": old.get("since", today) if old.get("bad") else today, "bad": bad, "day": today}
    if tpl: new.update(ok=False, movedTo=tpl)     # it answered from a new address: no need to wait a second day
    return new

def main():
    slugs = {r[0] for r in json.load(open(os.path.join(HERE, "catalog.json"), encoding="utf-8"))["items"]}
    try: old = json.load(open(OUT, encoding="utf-8"))
    except FileNotFoundError: old = {}
    new = judge(old, *look(), slugs, datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d"))
    print("site:", new)
    if new and new != old: json.dump(new, open(OUT, "w", encoding="utf-8"))

if __name__ == "__main__": main()
