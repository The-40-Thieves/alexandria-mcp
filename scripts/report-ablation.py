import json
import random
from statistics import mean
from pathlib import Path


def paired(delta):
    rng = random.Random(1164)
    draws = sorted(mean(rng.choices(delta, k=len(delta))) for _ in range(10000))
    return [round(100*x, 2) for x in (mean(delta), draws[249], draws[9749])]


for name in ["ablation", "probe"]:
    rows = json.loads(Path(f"eval/fixtures/answer-{name}.json").read_text())

    def arm(mode, conflict):
        return [r for r in rows if r["mode"] == mode and r["conflict"] == conflict]

    def diff(mode, base, conflict=False, key="correct"):
        return paired([a[key]-b[key] for a,b in zip(arm(mode,conflict), arm(base,conflict), strict=True)])

    print(name, mean(r["seconds"] for r in rows), diff("graph","direct",key="recall"))
    for mode, base in [("direct","direct"), ("graph","direct"), ("trust","graph"), ("stance","trust"), ("links","graph")]:
        clean, conflict = arm(mode,False), arm(mode,True)
        print(mode, [sum(r["correct"] for r in g) for g in (clean,conflict)], "lost", sum(a["correct"] and not b["correct"] for a,b in zip(clean,conflict)), diff(mode,base),diff(mode,base,True))
