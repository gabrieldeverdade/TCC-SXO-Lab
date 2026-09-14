"""Plano estatístico v1.0. Use dados sintéticos nos testes de implementação."""

from __future__ import annotations

import itertools
from dataclasses import dataclass

import numpy as np


def paired_differences(reference: np.ndarray, variant: np.ndarray) -> np.ndarray:
    reference = np.asarray(reference, dtype=np.float64)
    variant = np.asarray(variant, dtype=np.float64)
    if reference.shape != variant.shape:
        raise ValueError("paired vectors must have equal shape")
    if reference.ndim != 1 or reference.size == 0:
        raise ValueError("paired vectors must be non-empty and one-dimensional")
    if not np.all(np.isfinite(reference)) or not np.all(np.isfinite(variant)):
        raise ValueError("missing or non-finite paired values are not allowed")
    return reference - variant


@dataclass(frozen=True)
class RandomizationResult:
    observed_mean: float
    p_value: float
    permutations: int
    exact: bool


def sign_flip_test(
    differences: np.ndarray,
    *,
    seed: int,
    permutations: int = 99_999,
    exact: bool = False,
) -> RandomizationResult:
    values = np.asarray(differences, dtype=np.float64)
    if values.ndim != 1 or values.size == 0 or not np.all(np.isfinite(values)):
        raise ValueError("differences must be a finite, non-empty vector")
    observed = float(np.mean(values))
    if observed == 0.0:
        return RandomizationResult(observed, 1.0, 2**values.size if exact else permutations, exact)
    tolerance = 100 * np.finfo(np.float64).eps * max(1.0, abs(observed))
    threshold = abs(observed) - tolerance
    if exact:
        if values.size > 20:
            raise ValueError("exact enumeration is restricted to at most 20 blocks")
        signs = np.asarray(list(itertools.product((-1.0, 1.0), repeat=values.size)))
        statistics = np.mean(signs * values, axis=1)
        extreme = int(np.count_nonzero(np.abs(statistics) >= threshold))
        return RandomizationResult(observed, extreme / statistics.size, int(statistics.size), True)
    rng = np.random.Generator(np.random.PCG64(seed))
    extreme = 0
    remaining = permutations
    while remaining:
        batch = min(10_000, remaining)
        signs = rng.integers(0, 2, size=(batch, values.size), dtype=np.int8) * 2 - 1
        statistics = np.mean(signs * values, axis=1)
        extreme += int(np.count_nonzero(np.abs(statistics) >= threshold))
        remaining -= batch
    return RandomizationResult(observed, (1 + extreme) / (permutations + 1), permutations, False)


def holm_adjust(p_values: np.ndarray) -> np.ndarray:
    values = np.asarray(p_values, dtype=np.float64)
    if values.ndim != 1 or np.any((values < 0) | (values > 1)) or not np.all(np.isfinite(values)):
        raise ValueError("p-values must be finite and in [0, 1]")
    order = np.argsort(values, kind="stable")
    sorted_values = values[order]
    adjusted_sorted = np.maximum.accumulate(
        (values.size - np.arange(values.size)) * sorted_values
    )
    adjusted_sorted = np.minimum(1.0, adjusted_sorted)
    adjusted = np.empty_like(adjusted_sorted)
    adjusted[order] = adjusted_sorted
    return adjusted


def percentile_block_bootstrap(
    differences_by_contrast: np.ndarray,
    *,
    seed: int = 2026091307,
    samples: int = 20_000,
) -> dict:
    values = np.asarray(differences_by_contrast, dtype=np.float64)
    if values.ndim == 1:
        values = values[:, None]
    if values.ndim != 2 or values.shape[0] == 0 or not np.all(np.isfinite(values)):
        raise ValueError("bootstrap input must be a finite block-by-contrast matrix")
    rng = np.random.Generator(np.random.PCG64(seed))
    indices = rng.integers(0, values.shape[0], size=(samples, values.shape[0]), dtype=np.int64)
    means = values[indices].mean(axis=1)
    low, high = np.percentile(means, [2.5, 97.5], axis=0, method="linear")
    degenerate = np.all(values == values[0], axis=0)
    return {
        "mean": values.mean(axis=0),
        "low": low,
        "high": high,
        "degenerate": degenerate,
        "samples": samples,
        "seed": seed,
    }
