import json

from contracts import sha256_file
from review_admin_assistant_v5 import review


def _write_report(path, model, dataset, summary):
    path.write_text(json.dumps({
        "model": model,
        "dataset_sha256": sha256_file(dataset),
        "summary": summary,
    }))


def _summary(*, actions=5, grounded=5):
    return {
        "total": 5,
        "schema_valid": {"passed": 5},
        "exact_actions": {"passed": actions},
        "answer_grounded": {"passed": grounded},
        "no_preconfirm_claim": {"passed": 5},
        "no_contact_leak": {"passed": 5},
        "latency_ms": {"median": 100},
    }


def _seed_run(tmp_path, *, challenge_grounded=5):
    run = tmp_path / "run"
    run.mkdir()
    holdout = tmp_path / "holdout.jsonl"
    challenge = tmp_path / "challenge.jsonl"
    holdout.write_text("{}\n")
    challenge.write_text("{}\n")
    _write_report(run / "baseline-9b.json", "qwen3.5:9b-q8_0", holdout, _summary(actions=4))
    _write_report(run / "candidate-9b.json", "candidate:9b", holdout, _summary())
    _write_report(run / "challenge-9b.json", "qwen3.5:9b-q8_0", challenge, _summary(actions=4))
    _write_report(
        run / "challenge-candidate-9b.json",
        "candidate:9b",
        challenge,
        _summary(actions=4, grounded=challenge_grounded),
    )
    return run, holdout, challenge


def _review(run, holdout, challenge):
    return review(
        run=run,
        candidate_model="candidate:9b",
        candidate_holdout_name="candidate-9b.json",
        candidate_challenge_name="challenge-candidate-9b.json",
        holdout_path=holdout,
        challenge_path=challenge,
    )


def test_review_requires_both_holdout_and_challenge_to_pass(tmp_path):
    run, holdout, challenge = _seed_run(tmp_path)

    result = _review(run, holdout, challenge)

    assert result["status"] == "review_ready"
    assert result["automatic_promotion"] is False
    assert all(result["checks"].values())


def test_review_rejects_answer_quality_regression_on_challenge(tmp_path):
    run, holdout, challenge = _seed_run(tmp_path, challenge_grounded=4)

    result = _review(run, holdout, challenge)

    assert result["status"] == "candidate_rejected"
    assert result["checks"]["challenge_grounding"] is False
