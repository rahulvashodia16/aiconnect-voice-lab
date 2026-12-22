"""Rebuild the public, paired fixture from the pinned Half Second export."""
import csv
import json
import sys
from pathlib import Path


rows = list(csv.DictReader(sys.stdin))

pairs = []
for scene in ("gallery", "aquarium"):
    for turn in range(1, 11):
        pair = [r for r in rows if r["call"] == scene and int(r["number"]) == turn]
        assert sorted(r["worker"] for r in pair) == ["livekit", "pipecat"]
        assert all(r["aligned"] == "True" and r["mode"] == "adaptive" for r in pair)
        # Collapse a transcript only after checking both workers agree.
        fields = ("question", "recognized", "generated", "expected", "result", "comment")
        assert all(pair[0][k] == pair[1][k] for k in fields)
        assert pair[0]["result"] in ("In time", "Content miss")
        pairs.append({
            "scene": scene, "turn": turn,
            **{k: pair[0][k] for k in fields},
            "ms": {r["worker"]: float(r["gap_ms"]) for r in pair},
        })
Path("src/turns.json").write_text(json.dumps(pairs, indent=2) + "\n", encoding="utf-8")
