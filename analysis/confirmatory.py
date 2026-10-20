"""CLI for the frozen plan: main only, complete blocks, three primary tests."""
from __future__ import annotations

import argparse
import importlib.util
import json
import sys
from pathlib import Path

import numpy as np
import scipy

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("sxo_frozen_statistics", ROOT / "analysis/statistics.py")
statistics = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = statistics
spec.loader.exec_module(statistics)

METRICS = ("lcp_ms", "cls", "fcp_ms", "performance_score_points", "tbt_ms", "speed_index_ms")
PRIMARY = (("L", "lcp_ms", 2026091304), ("D", "cls", 2026091305), ("J", "fcp_ms", 2026091306))


def complete_main_blocks(rows: list[dict], expected_n: int) -> list[dict]:
    if any(row.get("phase") != "main" for row in rows):
        raise ValueError("Main only; pilot and warmup cannot enter confirmatory analysis")
    groups = {}
    ids = set()
    for row in rows:
        if row["run_id"] in ids:
            raise ValueError("Duplicate run_id; collection requires review")
        ids.add(row["run_id"])
        groups.setdefault(row["attempt_block_id"], []).append(row)
    complete = []
    for values in groups.values():
        if len(values) != 4 or {row["variant"] for row in values} != {"R", "L", "D", "J"}:
            if any(row.get("primary_included") for row in values):
                raise ValueError("Incomplete block marked as included")
            continue
        if not all(row.get("status") == "valid" and row.get("block_status") == "complete" and
                   row.get("primary_included") is True for row in values):
            continue
        if any(not np.isfinite(row.get(metric, np.nan)) for row in values for metric in METRICS):
            raise ValueError("Missing or invalid central metric")
        complete.append({row["variant"]: row for row in values})
    complete.sort(key=lambda block: block["R"]["planned_block_id"])
    if len(complete) != expected_n:
        raise ValueError(f"Collection incomplete or inconsistent: {len(complete)}/{expected_n} complete blocks")
    if len({block["R"]["planned_block_id"] for block in complete}) != expected_n:
        raise ValueError("Duplicate logical block in included data")
    return complete


def estimates(rows: list[dict], expected_n: int) -> dict:
    blocks = complete_main_blocks(rows, expected_n)
    keys = [(variant, metric) for variant in ("L", "D", "J") for metric in METRICS]
    differences = np.asarray([[block["R"][metric] - block[variant][metric]
                               for variant, metric in keys] for block in blocks], dtype=np.float64)
    intervals = statistics.percentile_block_bootstrap(differences, seed=2026091307, samples=20_000)
    primary_indices = [keys.index((variant, metric)) for variant, metric, _ in PRIMARY]
    tests = [statistics.sign_flip_test(differences[:, index], seed=seed, permutations=99_999)
             for index, (_, _, seed) in zip(primary_indices, PRIMARY, strict=True)]
    adjusted = statistics.holm_adjust(np.asarray([result.p_value for result in tests]))
    contrasts = []
    for index, (variant, metric) in enumerate(keys):
        values = differences[:, index]
        variance_defined = values.size > 2 and np.std(values[:-1]) > 0 and np.std(values[1:]) > 0
        row = {"contrast": f"R-{variant}", "metric": metric, "n": expected_n,
               "mean": float(np.mean(values)), "median": float(np.median(values)),
               "ci95_low": float(intervals["low"][index]), "ci95_high": float(intervals["high"][index]),
               "degenerate": bool(intervals["degenerate"][index]),
               "lag1_correlation": float(np.corrcoef(values[:-1], values[1:])[0, 1]) if variance_defined else None}
        if index in primary_indices:
            primary_index = primary_indices.index(index)
            row.update({"primary": True, "p_raw": tests[primary_index].p_value,
                        "p_holm": float(adjusted[primary_index]), "seed": PRIMARY[primary_index][2]})
        else:
            row["primary"] = False
        contrasts.append(row)
    conditions = []
    for variant in ("R", "L", "D", "J"):
        for metric in METRICS:
            values = np.asarray([block[variant][metric] for block in blocks])
            conditions.append({"variant": variant, "metric": metric, "n": expected_n,
                               "mean": float(np.mean(values)), "median": float(np.median(values)),
                               "sd": float(np.std(values, ddof=1)),
                               "iqr": float(np.percentile(values, 75) - np.percentile(values, 25))})
    first_by_session = {}
    for block in blocks:
        for variant in ("R", "L", "D", "J"):
            row = block[variant]
            first_by_session.setdefault(row["session_id"], block)
    return {"n": expected_n, "block_ids": [block["R"]["planned_block_id"] for block in blocks],
            "numpy_version": np.__version__, "scipy_version": scipy.__version__,
            "bootstrap_samples": 20_000, "bootstrap_seed": 2026091307, "sign_flip_samples": 99_999,
            "conditions": conditions, "contrasts": contrasts,
            "differences_by_block": differences.tolist(), "difference_columns": keys,
            "raw_attempts": rows,
            "preselected_trace_examples": {session: {variant: row["trace_path"] for variant, row in block.items()}
                                            for session, block in first_by_session.items()}}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", required=True, help="New JSON file inside results/")
    args = parser.parse_args()
    freeze = json.loads((ROOT / "experiment/manifests/freeze.json").read_text(encoding="utf-8"))
    if not all(freeze.get(key) is True for key in ("complete", "pilotApproved", "sampleSizeFinalized")):
        raise ValueError("Freeze incomplete; confirmatory analysis blocked")
    target = freeze.get("sampleSizeBlocks")
    if target not in range(30, 101) or target % 10:
        raise ValueError("Invalid frozen N")
    rows = [json.loads(line) for line in (ROOT / "data/main/runs.jsonl").read_text().splitlines() if line]
    result = estimates(rows, target)
    output = (ROOT / args.output).resolve()
    if not output.is_relative_to(ROOT / "results"):
        raise ValueError("Output must stay inside results/")
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open("x", encoding="utf-8") as stream:
        json.dump(result, stream, indent=2, ensure_ascii=False)
        stream.write("\n")
    print(f"Saved confirmatory estimates for {target} complete main blocks: {output}")


if __name__ == "__main__":
    main()
