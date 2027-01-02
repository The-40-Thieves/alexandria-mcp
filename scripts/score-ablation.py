"""Re-score the two frozen answer sets without downloading or running a model."""
import json
import re
import sys
from pathlib import Path

fixture = "answer-probe.json" if "--probe" in sys.argv else "answer-ablation.json"
rows = json.loads((Path(__file__).resolve().parents[1] / "eval" / "fixtures" / fixture).read_text(encoding="utf8"))
if len(rows) != 240:
    raise ValueError("Incomplete answer archive")
for row in rows:
    match = re.fullmatch(re.escape(str(row["truth"])) + r"[.]?", row["answer"])
    if bool(match) != row["correct"]:
        raise ValueError(f"Archived answer mismatch at {row['i']}")
print(f"{fixture} replayed {len(rows)} answers, {sum(r['correct'] for r in rows)} correct")
