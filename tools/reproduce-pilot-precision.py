"""Reproduce section J from immutable pilot rows; writes derived output only."""
import importlib.util
import json
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("sxo_precision", ROOT / "analysis/precision.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
rows = [json.loads(line) for line in (ROOT / "data/pilot/runs.jsonl").read_text().splitlines() if line]
blocks = {}
for row in rows:
    if row["status"] != "valid" or row["block_status"] != "complete":
        raise ValueError("Este reprodutor exige os 12 blocos finais completos do piloto")
    blocks.setdefault(row["attempt_block_id"], {})[row["variant"]] = row
if len(blocks) != 12 or len(rows) != 48:
    raise ValueError("Piloto deve conter 12 blocos e 48 auditorias")
differences = []
for attempt_id in sorted(blocks):
    block = blocks[attempt_id]
    if set(block) != {"R", "L", "D", "J"}:
        raise ValueError(f"Bloco incompleto: {attempt_id}")
    differences.append([
        block["R"]["lcp_ms"] - block["L"]["lcp_ms"],
        block["R"]["cls"] - block["D"]["cls"],
        block["R"]["fcp_ms"] - block["J"]["fcp_ms"],
    ])
result = module.plan_precision(np.asarray(differences, dtype=np.float64))
result["paired_differences_by_block"] = differences
result["block_ids"] = sorted(blocks)
result["mean_differences_descriptive_only"] = np.mean(differences, axis=0).tolist()
result["numpy_version"] = np.__version__
serializable = {key: value.tolist() if isinstance(value, np.ndarray) else value for key, value in result.items()}
target = ROOT / "results/pc3-20261020/pilot-precision-reproduced.json"
target.parent.mkdir(parents=True, exist_ok=True)
with target.open("x", encoding="utf-8") as output:
    json.dump(serializable, output, indent=2, ensure_ascii=False)
    output.write("\n")
print(json.dumps(serializable, indent=2, ensure_ascii=False))
