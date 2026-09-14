"""Planejamento de precisão definido na seção J; não escolhe N sem dados do piloto."""

from __future__ import annotations

import math

import numpy as np
from scipy.stats import t

SEED = 2026091303
BOOTSTRAP_SAMPLES = 10_000
TARGETS = np.array([100.0, 0.01, 100.0], dtype=np.float64)
CONTRASTS = ("R-L:LCP", "R-D:CLS", "R-J:FCP")


def plan_precision(differences: np.ndarray) -> dict:
    values = np.asarray(differences, dtype=np.float64)
    if values.shape != (12, 3) or not np.all(np.isfinite(values)):
        raise ValueError("precision planning requires 12 complete pilot blocks by 3 contrasts")
    observed_sd = np.std(values, axis=0, ddof=1)
    rng = np.random.Generator(np.random.PCG64(SEED))
    indices = rng.integers(0, 12, size=(BOOTSTRAP_SAMPLES, 12), dtype=np.int64)
    bootstrap_sd = np.std(values[indices], axis=1, ddof=1)
    p90_sd = np.percentile(bootstrap_sd, 90, axis=0, method="linear")
    planning_sd = np.maximum(observed_sd, p90_sd)
    degenerate = np.all(values == values[0], axis=0)
    required = []
    for spread, target in zip(planning_sd, TARGETS, strict=True):
        match = next(
            (
                n
                for n in range(30, 10_001)
                if t.ppf(0.975, df=n - 1) * spread / math.sqrt(n) <= target
            ),
            None,
        )
        required.append(match)
    finite_requirements = [value for value in required if value is not None]
    maximum = max(finite_requirements, default=30)
    if any(value is None for value in required):
        maximum = 10_001
    final_n = min(100, max(30, int(math.ceil(maximum / 10) * 10)))
    if np.all(degenerate):
        final_n = 30
    return {
        "seed": SEED,
        "bootstrap_samples": BOOTSTRAP_SAMPLES,
        "contrasts": list(CONTRASTS),
        "targets": TARGETS,
        "observed_sd": observed_sd,
        "bootstrap_sd_p90": p90_sd,
        "planning_sd": planning_sd,
        "degenerate_pilot": degenerate,
        "required_n": required,
        "final_n": final_n,
        "precision_target_may_not_be_met": any(
            value is None or value > 100 for value in required
        ),
    }
