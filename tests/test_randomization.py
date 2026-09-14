import importlib.util
import json
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location(
    "randomization", ROOT / "experiment" / "randomization" / "generate.py"
)
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


class RandomizationTests(unittest.TestCase):
    def test_same_seed_reproduces_schedule(self):
        first = MODULE.materialize("pilot")
        second = MODULE.materialize("pilot")
        self.assertEqual(first, second)
        self.assertEqual(first["rng_algorithm"], "PCG64")
        self.assertEqual(len(first["blocks"]), 24)

    def test_every_block_is_a_permutation(self):
        expected = sorted(MODULE.LABELS)
        for phase, attempts in (("pilot", 24), ("main", 125)):
            schedule = MODULE.materialize(phase)
            self.assertEqual(len(schedule["blocks"]), attempts)
            for block in schedule["blocks"]:
                self.assertEqual(sorted(block["sequence"]), expected)
                self.assertIn(block["permutation_index"], range(24))

    def test_materialized_files_match_generator(self):
        for phase in ("pilot", "main"):
            observed = json.loads(
                (ROOT / "experiment" / "randomization" / f"{phase}.json").read_text(encoding="utf-8")
            )
            self.assertEqual(observed, MODULE.materialize(phase))


if __name__ == "__main__":
    unittest.main()
