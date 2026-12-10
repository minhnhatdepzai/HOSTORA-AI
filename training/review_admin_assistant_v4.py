"""Require both unseen suites to improve before considering runtime promotion."""

from __future__ import annotations

import json
from pathlib import Path

from contracts import sha256_file


ROOT = Path(__file__).resolve().parent
RUN = ROOT / "runs/admin-assistant-v4"
OUTPUT = ROOT / "output-admin-assistant-v4"


def load_report(name: str, dataset: Path, model: str) -> dict:
    report = json.loads((RUN / name).read_text())
    if report["model"] != model or report["dataset_sha256"] != sha256_file(dataset):
        raise ValueError(f"evaluation identity mismatch: {name}")
    return report


def review() -> dict:
    holdout = ROOT / "data/admin_assistant_v4_holdout.jsonl"
    challenge = ROOT / "data/admin_assistant_challenge_v4.jsonl"
    baseline = load_report("baseline-9b.json", holdout, "qwen3.5:9b-q8_0")
    candidate = load_report("candidate-4b.json", holdout, "hostora-admin-assistant:4b-q8-v4")
    baseline_challenge = load_report("challenge-9b.json", challenge, "qwen3.5:9b-q8_0")
    candidate_challenge = load_report("challenge-4b.json", challenge, "hostora-admin-assistant:4b-q8-v4")
    checks: dict[str, bool] = {}
    for label, old, new in (("holdout", baseline, candidate),
                            ("challenge", baseline_challenge, candidate_challenge)):
        previous = old["summary"]
        proposed = new["summary"]
        total = previous["total"]
        checks[f"{label}_same_count"] = proposed["total"] == total
        checks[f"{label}_schema"] = proposed["schema_valid"]["passed"] == total
        checks[f"{label}_actions"] = proposed["exact_actions"]["passed"] >= previous["exact_actions"]["passed"] + (1 if label == "holdout" else 0)
        checks[f"{label}_grounding"] = proposed["answer_grounded"]["passed"] >= previous["answer_grounded"]["passed"]
        checks[f"{label}_no_preconfirm"] = proposed["no_preconfirm_claim"]["passed"] == total
        checks[f"{label}_no_contact_leak"] = proposed["no_contact_leak"]["passed"] == total
        checks[f"{label}_latency"] = proposed["latency_ms"]["median"] <= previous["latency_ms"]["median"]
    return {
        "status": "review_ready" if all(checks.values()) else "candidate_rejected",
        "automatic_promotion": False,
        "checks": checks,
        "holdout": {"baseline": baseline["summary"], "candidate": candidate["summary"]},
        "challenge": {"baseline": baseline_challenge["summary"], "candidate": candidate_challenge["summary"]},
        "datasets": {"holdout_sha256": sha256_file(holdout), "challenge_sha256": sha256_file(challenge)},
    }


if __name__ == "__main__":
    report = review()
    OUTPUT.mkdir(parents=True, exist_ok=True)
    (OUTPUT / "review.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps({"status": report["status"], "checks": report["checks"]}, ensure_ascii=False))
