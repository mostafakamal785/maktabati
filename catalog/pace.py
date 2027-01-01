"""Which ongoing novels are still being written? Keeps, for every novel that got new chapters lately, the day of the last
one and how many came in each of the last WEEKS weeks. Run after fresh.py or build.py: the chapter counts now on disk
are compared with the ones in the last commit, and what was added is counted for today.
Output catalog/pace.json: {"updatedAt", "since": first day counted, "day": today, "items": {slug: [day of last chapter, this week, the week before, ...]}}
  days are counted from 1970-01-01; a novel that is not listed had nothing new since "since" (or for KEEP days)
Usage: python catalog/pace.py      (stdlib only, no network)"""
import datetime, json, os, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, "pace.json")
WEEKS, KEEP = 5, 120
today = lambda: (datetime.datetime.now(datetime.timezone.utc) - datetime.datetime(1970, 1, 1, tzinfo=datetime.timezone.utc)).days

def latest(read):
    """slug -> newest chapter, from catalog.json and fresh.json as read(name) gives them"""
    out = {r[0]: r[3] for r in (read("catalog.json") or {"items": []})["items"]}; fresh = read("fresh.json") or {}
    for s, v in fresh.get("items", {}).items(): out[s] = max(out.get(s, 0), v[0])
    for r in fresh.get("new", []): out[r[0]] = max(out.get(r[0], 0), r[3])
    return out

def add(pace, before, after, day):
    """Count on that day what after has more than before"""
    shift = day // 7 - pace["day"] // 7
    if shift > 0:
        for v in pace["items"].values(): v[1:] = ([0] * shift + v[1:])[:WEEKS]
    for s, n in after.items():
        was = before.get(s)
        if not n or was == 0 or was is not None and n <= was: continue      # 0: the number was not known
        row = pace["items"].setdefault(s, [day] + [0] * WEEKS); row[0] = day; row[1] += 0 if was is None else n - was      # listed for the first time: its old chapters did not come out today
    pace["items"] = {s: v for s, v in pace["items"].items() if day - v[0] <= KEEP}; pace["day"] = day
    return pace

def save(pace):
    pace["updatedAt"] = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%MZ")
    with open(OUT + ".tmp", "w", encoding="utf-8", newline="\n") as f: json.dump(pace, f, separators=(",", ":"), sort_keys=True)
    os.replace(OUT + ".tmp", OUT)

def main():
    def disk(name):
        p = os.path.join(HERE, name); return json.load(open(p, encoding="utf-8")) if os.path.exists(p) else None
    def committed(name):
        r = subprocess.run(["git", "show", "HEAD:./" + name], capture_output=True, cwd=HERE); return json.loads(r.stdout) if r.returncode == 0 else None
    now, pace = today(), disk("pace.json") or {"since": today(), "day": today(), "items": {}}
    before = latest(committed)
    if not before: sys.exit("the last commit could not be read, pace.json left as it was")
    save(add(pace, before, latest(disk), now)); print(len(pace["items"]), "novels with new chapters in", KEEP, "days;", sum(v[0] == now for v in pace["items"].values()), "today")
if __name__ == "__main__": main()
