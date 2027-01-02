import sys
import json
import random
from pathlib import Path
from statistics import mean


def paired(d):
    rng = random.Random(1164)
    samples = sorted(sum(rng.choices(d, k=len(d))) / len(d) for _ in range(10000))
    return [round(100 * x, 3) for x in (mean(d), samples[249], samples[9749])]


data = json.loads(Path("eval/fixtures/grounded-confirm.json" if "--confirm" in sys.argv else "eval/fixtures/grounded-v2.json").read_text())
arms = {}
for mode in ["direct", "graph", "conflict", "stance", "stance-conflict"]:
    rows = [r for r in data["rows"] if r["mode"] == mode]
    if [r["i"] for r in rows] != list(range(224)):
        raise ValueError("Expected all 224 ordered benchmark cases")
    arms[mode] = rows
    counts = {k: sum(r[k] for r in rows) for k in ["valid","correct","supported","abstain","review","tokens"]}
    counts["grounded"] = sum(r["supported"] and r["correct"] for r in rows)
    counts["faithful"] = counts["supported"] / counts["valid"] if counts["valid"] else None
    counts["exposure"] = mean(r["exposure"] for r in rows)
    counts["recall"] = mean(r["recall"] for r in rows)
    counts["chars"] = round(mean(r["chars"] for r in rows), 1)
    print(mode, counts)
for a,b in [("direct","graph"), ("graph","conflict"), ("graph","stance"), ("conflict","stance-conflict"), ("stance","stance-conflict")]:
    pairs = list(zip(arms[a],arms[b],strict=True))
    print(a,b,"new misses",sum(x["correct"] and not y["correct"] for x,y in pairs),
          "changed",sum(x["answer"] != y["answer"] for x,y in pairs),
          "accuracy",paired([y["correct"]-x["correct"] for x,y in pairs]),
          "grounded",paired([int(y["correct"] and y["supported"])-int(x["correct"] and x["supported"]) for x,y in pairs]))
print("recall",paired([y["recall"]-x["recall"] for x,y in zip(arms["direct"],arms["graph"],strict=True)]))
print("wall seconds",data["seconds"])
