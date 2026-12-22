"""Audit observed browser candidates using the Python 0.1.5 validation functions."""
import json
import os
import sys
from pathlib import Path

os.environ["ORT_DISABLE_TELEMETRY"] = "1"
from samdei_translit._mini.utn61 import is_valid
from samdei_translit.normalization import canonical_candidate_key, matches_input, normalize_roman

for filename in sys.argv[1:]:
    observed = json.loads(Path(filename).read_text(encoding="utf-8"))
    invalid, copy_mismatch = [], []
    checked_copy = 0
    first_canonical_matches = 0
    for case, reference in zip(observed["observations"], observed["comparison"]):
        if case["candidates"] and reference["python"]:
            first_canonical_matches += canonical_candidate_key(case["candidates"][0]["text"]) == canonical_candidate_key(reference["python"][0]["text"])
        try:
            normalized_query = normalize_roman(case["query"])
        except ValueError:
            normalized_query = None
        for candidate in case["candidates"]:
            row = {"query": case["query"], "rank": candidate["rank"], "text": candidate["text"]}
            if not is_valid(candidate["text"]):
                invalid.append(row)
            if normalized_query is not None:
                checked_copy += 1
                if not matches_input(normalized_query, candidate["text"]):
                    copy_mismatch.append(row)
    print(json.dumps({"report": filename, "queries": len(observed["observations"]),
                      "candidate_count": sum(len(case["candidates"]) for case in observed["observations"]),
                      "first_canonical_matches": first_canonical_matches,
                      "copy_guard_checked": checked_copy, "invalid": invalid,
                      "copy_mismatches": copy_mismatch}, ensure_ascii=False, indent=2))
    if invalid or copy_mismatch:
        raise SystemExit(1)
