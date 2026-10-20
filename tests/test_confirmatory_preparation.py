"""Synthetic gating checks; no real pilot/main inferential tests."""
import importlib.util
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("sxo_confirmatory", ROOT / "analysis/confirmatory.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class ConfirmatoryPreparationTests(unittest.TestCase):
    def block(self, index):
        return [dict(run_id=f"synthetic-{index}-{v}", phase="main", attempt_block_id=f"a{index}",
                     planned_block_id=f"b{index}", variant=v, status="valid", block_status="complete",
                     primary_included=True, **{metric: 0.0 for metric in module.METRICS})
                for v in ("R", "L", "D", "J")]

    def test_rejects_pilot(self):
        row = self.block(1)[0]
        row["phase"] = "pilot"
        with self.assertRaisesRegex(ValueError, "Main only"):
            module.complete_main_blocks([row], 30)

    def test_requires_frozen_number_of_complete_blocks(self):
        with self.assertRaisesRegex(ValueError, "incomplete"):
            module.complete_main_blocks(self.block(1), 30)

    def test_rejects_incomplete_block_marked_for_inclusion(self):
        with self.assertRaisesRegex(ValueError, "Incomplete block"):
            module.complete_main_blocks(self.block(1)[:3], 30)

    def test_accepts_exactly_thirty_synthetic_blocks(self):
        rows = [row for index in range(30) for row in self.block(index)]
        self.assertEqual(len(module.complete_main_blocks(rows, 30)), 30)


if __name__ == "__main__":
    unittest.main()
