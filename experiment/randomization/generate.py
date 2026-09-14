"""Materializa cronogramas; não executa auditorias."""

from __future__ import annotations

import itertools
import json
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
LABELS = ("R", "L", "D", "J")
PERMUTATIONS = list(itertools.permutations(LABELS))
SEEDS = {"pilot": 2026091301, "main": 2026091302}
ATTEMPTS = {"pilot": 24, "main": 125}


def materialize(phase: str) -> dict:
    if phase not in SEEDS:
        raise ValueError(f"unsupported phase: {phase}")
    rng = np.random.Generator(np.random.PCG64(SEEDS[phase]))
    indices = rng.integers(0, 24, size=ATTEMPTS[phase], dtype=np.int64)
    blocks = []
    chronological_index = 0
    for attempt, index_value in enumerate(indices, start=1):
        permutation_index = int(index_value)
        sequence = list(PERMUTATIONS[permutation_index])
        opportunities = []
        for position, variant in enumerate(sequence, start=1):
            chronological_index += 1
            opportunities.append(
                {
                    "run_id": f"{phase}-a{attempt:03d}-p{position}",
                    "chronological_index": chronological_index,
                    "position": position,
                    "variant": variant,
                    "status": "planned",
                }
            )
        blocks.append(
            {
                "planned_block_id": f"{phase}-b{attempt:03d}",
                "attempt_block_id": f"{phase}-a{attempt:03d}",
                "replacement_of": None,
                "permutation_index": permutation_index,
                "sequence": sequence,
                "opportunities": opportunities,
            }
        )
    return {
        "schema_version": "1.0",
        "phase": phase,
        "rng_algorithm": "PCG64",
        "randomization_seed": SEEDS[phase],
        "labels_lexicographic_base_order": list(LABELS),
        "permutations": [list(item) for item in PERMUTATIONS],
        "attempt_count": ATTEMPTS[phase],
        "blocks": blocks,
    }


def main() -> None:
    for phase in ("pilot", "main"):
        target = ROOT / "experiment" / "randomization" / f"{phase}.json"
        target.write_text(
            json.dumps(materialize(phase), ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        print(f"materialized {target.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
