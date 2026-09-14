import importlib.util
import itertools
import sys
import unittest
from pathlib import Path

import numpy as np


ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("statistics", ROOT / "analysis" / "statistics.py")
STATS = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = STATS
SPEC.loader.exec_module(STATS)
PRECISION_SPEC = importlib.util.spec_from_file_location("precision", ROOT / "analysis" / "precision.py")
PRECISION = importlib.util.module_from_spec(PRECISION_SPEC)
sys.modules[PRECISION_SPEC.name] = PRECISION
PRECISION_SPEC.loader.exec_module(PRECISION)


class SyntheticStatisticsTests(unittest.TestCase):
    """Todos os vetores desta classe são sintéticos e nunca são gravados em pilot/main."""

    def test_zero_differences(self):
        differences = STATS.paired_differences(np.array([1, 2, 3]), np.array([1, 2, 3]))
        result = STATS.sign_flip_test(differences, seed=2026091304)
        self.assertEqual(result.observed_mean, 0)
        self.assertEqual(result.p_value, 1)

    def test_constant_and_known_sign(self):
        differences = STATS.paired_differences(np.array([1, 2, 3, 4]), np.array([2, 3, 4, 5]))
        self.assertTrue(np.all(differences == -1))
        result = STATS.sign_flip_test(differences, seed=2026091304, exact=True)
        self.assertEqual(result.observed_mean, -1)
        self.assertEqual(result.p_value, 2 / 16)

    def test_cls_ties_are_preserved(self):
        differences = np.array([0.0, 0.0, -0.01, 0.01])
        result = STATS.sign_flip_test(differences, seed=2026091305, exact=True)
        self.assertEqual(result.p_value, 1.0)

    def test_missing_blocks_are_rejected(self):
        with self.assertRaises(ValueError):
            STATS.paired_differences(np.array([1.0, np.nan]), np.array([1.0, 2.0]))
        with self.assertRaises(ValueError):
            STATS.paired_differences(np.array([1.0]), np.array([1.0, 2.0]))

    def test_exact_small_enumeration_matches_manual(self):
        differences = np.array([1.0, 2.0, 4.0])
        observed = abs(differences.mean())
        manual = [
            abs(np.mean(np.array(signs) * differences))
            for signs in itertools.product((-1.0, 1.0), repeat=3)
        ]
        expected = sum(value >= observed for value in manual) / len(manual)
        result = STATS.sign_flip_test(differences, seed=2026091306, exact=True)
        self.assertEqual(result.p_value, expected)

    def test_holm_known_vector_and_stable_mapping(self):
        adjusted = STATS.holm_adjust(np.array([0.01, 0.04, 0.03]))
        np.testing.assert_allclose(adjusted, np.array([0.03, 0.06, 0.06]))

    def test_bootstrap_is_deterministic_and_uses_common_block_indices(self):
        values = np.array([
            [-100.0, -0.01, -80.0],
            [-120.0, 0.00, -60.0],
            [-90.0, -0.02, -70.0],
            [-110.0, -0.01, -90.0],
        ])
        first = STATS.percentile_block_bootstrap(values, seed=2026091307, samples=500)
        second = STATS.percentile_block_bootstrap(values, seed=2026091307, samples=500)
        np.testing.assert_array_equal(first["low"], second["low"])
        np.testing.assert_array_equal(first["high"], second["high"])
        self.assertEqual(first["samples"], 500)

    def test_degenerate_bootstrap(self):
        result = STATS.percentile_block_bootstrap(np.array([2.0, 2.0, 2.0]), samples=50)
        self.assertTrue(result["degenerate"][0])
        self.assertEqual(result["low"][0], 2.0)
        self.assertEqual(result["high"][0], 2.0)

    def test_precision_module_does_not_reduce_degenerate_pilot_below_floor(self):
        result = PRECISION.plan_precision(np.zeros((12, 3)))
        self.assertEqual(result["final_n"], 30)
        self.assertTrue(np.all(result["degenerate_pilot"]))

    def test_precision_requires_twelve_complete_blocks(self):
        with self.assertRaises(ValueError):
            PRECISION.plan_precision(np.zeros((11, 3)))


if __name__ == "__main__":
    unittest.main()
