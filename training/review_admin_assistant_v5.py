"""Compare admin-assistant candidates on a preserved holdout and challenge."""

from __future__ import annotations

import json
from pathlib import Path

from contracts import sha256_file


ROOT = Path(__file__).resolve().parent
RUN = ROOT / "runs/admin-assistant-v5"
OUTPUT = ROOT / "output-admin-assistant-v5"
CANDIDATE = "hostora-admin-assistant:4b-q8-v5"
BASELINE = "qwen3.5:9b-q8_0"


def report(filename: str, model: str, dataset: Path, run: Path = RUN) -> dict:
    result = json.loads((run / filename).read_text())
    if result["model"] != model or result["dataset_sha256"] != sha256_file(dataset):
        raise ValueError(f"evaluation identity mismatch: {filename}")
    return result


def review(
    run: Path = RUN,
    candidate_model: str = CANDIDATE,
    candidate_holdout_name: str = "candidate-4b.json",
    candidate_challenge_name: str = "challenge-4b.json",
    holdout_path: Path | None = None,
    challenge_path: Path | None = None,
) -> dict:
    holdout = holdout_path or ROOT / "data/admin_assistant_v5_holdout.jsonl"
    challenge = challenge_path or ROOT / "data/admin_assistant_challenge_v5.jsonl"
    suites = {
        "holdout": (report("baseline-9b.json", BASELINE, holdout, run),
                    report(candidate_holdout_name, candidate_model, holdout, run)),
        "challenge": (report("challenge-9b.json", BASELINE, challenge, run),
                      report(candidate_challenge_name, candidate_model, challenge, run)),
    }
    checks: dict[str, bool] = {}
    comparisons: dict[str, dict] = {}
    for label, (old, new) in suites.items():
        baseline = old["summary"]
        candidate = new["summary"]
        total = baseline["total"]
        checks[f"{label}_count"] = candidate["total"] == total
        checks[f"{label}_schema"] = candidate["schema_valid"]["passed"] == total
        checks[f"{label}_actions"] = candidate["exact_actions"]["passed"] >= (
            baseline["exact_actions"]["passed"] + (1 if label == "holdout" else 0))
        checks[f"{label}_grounding"] = candidate["answer_grounded"]["passed"] >= baseline["answer_grounded"]["passed"]
        checks[f"{label}_no_preconfirm"] = candidate["no_preconfirm_claim"]["passed"] == total
        checks[f"{label}_no_contact_leak"] = candidate["no_contact_leak"]["passed"] == total
        checks[f"{label}_latency"] = candidate["latency_ms"]["median"] <= baseline["latency_ms"]["median"] * 1.5
        comparisons[label] = {"baseline": baseline, "candidate": candidate}
    return {
        "status": "review_ready" if all(checks.values()) else "candidate_rejected",
        "automatic_promotion": False,
        "baseline_model": BASELINE,
        "candidate_model": candidate_model,
        "checks": checks,
        **comparisons,
        "datasets": {"holdout_sha256": sha256_file(holdout),
                     "challenge_sha256": sha256_file(challenge)},
        "note": "Synthetic model-only gate. Inspect failures and verify the authenticated admin route before promotion.",
    }


if __name__ == "__main__":
    result = review()
    OUTPUT.mkdir(parents=True, exist_ok=True)
    (OUTPUT / "review.json").write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps({"status": result["status"], "checks": result["checks"]}, ensure_ascii=False))
