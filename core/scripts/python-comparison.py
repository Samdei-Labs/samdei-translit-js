"""Read the browser comparison cases and run the installed Python 0.1.5 engine."""
import json
import os
from pathlib import Path
import time

os.environ["ORT_DISABLE_TELEMETRY"] = "1"

import samdei_translit as st

if st.__version__ != "0.1.5":
    raise RuntimeError(f"Expected Samdei Translit 0.1.5, got {st.__version__}")

cases = json.loads((Path(__file__).parents[1] / "test/comparison-cases.json").read_text(encoding="utf-8"))
if os.environ.get("SAMDEI_EXTENDED") == "1":
    cases.extend(json.loads((Path(__file__).parents[1] / "test/comparison-extended.json").read_text(encoding="utf-8")))
engine = st.Transliterator()
results = []
for case in cases:
    start = time.perf_counter()
    result = engine.candidates(case["query"], mode=case["mode"], max_candidates=5, explain=True)
    results.append({**case, "elapsed_ms": round((time.perf_counter() - start) * 1000, 1),
                    "model_status": result["model_status"], "candidates": result["candidates"]})

print(json.dumps(results, ensure_ascii=False))
