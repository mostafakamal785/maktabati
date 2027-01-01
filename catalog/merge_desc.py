"""Lay the descriptions on origin/main under the ones just collected: a description found by either side is kept."""
import json, os, subprocess
DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "desc")
def theirs(name):
    r = subprocess.run(["git", "show", "origin/main:catalog/desc/" + name], capture_output=True, cwd=os.path.dirname(DIR))
    return json.loads(r.stdout) if r.returncode == 0 else {}
def merge(a, b):      # a: on main, b: ours; an empty text never replaces a real one
    return {s: b.get(s) or a.get(s) or "" for s in {*a, *b}}
if __name__ == "__main__":
    # only the files that main changed since we started
    changed = subprocess.run(["git", "diff", "--name-only", "HEAD", "origin/main", "--", "desc"], capture_output=True, text=True, cwd=os.path.dirname(DIR)).stdout.split()
    for name in [os.path.basename(p) for p in changed if p.endswith(".json")]:
        path = os.path.join(DIR, name); ours = json.load(open(path, encoding="utf-8")) if os.path.exists(path) else {}
        both = merge(theirs(name), ours)
        if both != ours:
            with open(path, "w", encoding="utf-8", newline="\n") as f: json.dump(both, f, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
