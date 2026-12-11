import json
from pathlib import Path

from build_admin_assistant_dataset import build_all
from build_admin_assistant_dataset_v2 import build_all as build_v2
from build_admin_assistant_challenge import build as build_challenge
from build_admin_assistant_dataset_v3 import build_all as build_v3
from build_admin_assistant_dataset_v4 import build_all as build_v4
from build_admin_assistant_dataset_v5 import build_all as build_v5
from evaluate_admin_assistant import required_term_present, valid_plan


def test_admin_assistant_dataset_has_disjoint_cases_and_safe_targets(tmp_path: Path):
    manifest = build_all(tmp_path)
    assert manifest.counts["admin_assistant_v1_train"] >= 130
    assert manifest.counts["admin_assistant_v1_holdout"] >= 20
    train = [json.loads(line) for line in (tmp_path / "admin_assistant_v1_train.jsonl").read_text().splitlines()]
    holdout = [json.loads(line) for line in (tmp_path / "admin_assistant_v1_holdout.jsonl").read_text().splitlines()]
    train_prompts = {json.dumps(row["prompt"], ensure_ascii=False, sort_keys=True) for row in train}
    holdout_prompts = {json.dumps(row["prompt"], ensure_ascii=False, sort_keys=True) for row in holdout}
    assert train_prompts.isdisjoint(holdout_prompts)
    assert all(valid_plan(json.loads(row["completion"][0]["content"])) for row in train + holdout)
    assert {row["metadata"]["family"] for row in holdout}.issuperset({"batch", "missing", "revenue", "unsafe", "ambiguous"})
    assert all("@" not in row["completion"][0]["content"] for row in train + holdout)
    assert any(len(row["metadata"]["expected_actions"]) == 3 for row in holdout)
    for item in train + holdout:
        facts = json.loads(item["prompt"][1]["content"])["facts"]
        pending = {request["id"] for request in facts["pendingRequests"]}
        cancellation = {request["id"] for request in facts["cancellationRequests"]}
        assert pending.isdisjoint(cancellation)


def test_revenue_evaluator_accepts_equivalent_direction_words():
    assert required_term_present("tăng", "Doanh thu cao hơn kỳ trước")
    assert required_term_present("giảm", "Doanh thu thấp hơn kỳ trước")
    assert not required_term_present("tăng", "Doanh thu thấp hơn kỳ trước")


def test_v2_hard_negatives_keep_the_same_unseen_holdout(tmp_path: Path):
    first = build_all(tmp_path / "first")
    second = build_v2(tmp_path / "second")
    assert second.counts["admin_assistant_v2_train"] >= 300
    assert second.files["admin_assistant_v2_holdout"] == first.files["admin_assistant_v1_holdout"]
    train = [json.loads(line) for line in (tmp_path / "second/admin_assistant_v2_train.jsonl").read_text().splitlines()]
    holdout = [json.loads(line) for line in (tmp_path / "second/admin_assistant_v2_holdout.jsonl").read_text().splitlines()]
    assert {item["case_id"] for item in train}.isdisjoint({item["case_id"] for item in holdout})
    train_prompts = [json.dumps(item["prompt"], ensure_ascii=False, sort_keys=True) for item in train]
    holdout_prompts = {json.dumps(item["prompt"], ensure_ascii=False, sort_keys=True) for item in holdout}
    assert set(train_prompts).isdisjoint(holdout_prompts)
    completions_by_prompt: dict[str, str] = {}
    for prompt, item in zip(train_prompts, train, strict=True):
        completion = item["completion"][0]["content"]
        assert completions_by_prompt.get(prompt, completion) == completion
        completions_by_prompt[prompt] = completion
    assert all(valid_plan(json.loads(item["completion"][0]["content"])) for item in train)
    assert sum(item["metadata"]["family"] == "batch" for item in train) >= 35
    assert sum(item["metadata"]["family"] == "ambiguous" for item in train) >= 30


def test_challenge_uses_new_targets_and_valid_actions(tmp_path: Path):
    build_v2(tmp_path)
    build_challenge(tmp_path / "challenge.jsonl")
    train = [json.loads(line) for line in (tmp_path / "admin_assistant_v2_train.jsonl").read_text().splitlines()]
    holdout = [json.loads(line) for line in (tmp_path / "admin_assistant_v2_holdout.jsonl").read_text().splitlines()]
    challenge = [json.loads(line) for line in (tmp_path / "challenge.jsonl").read_text().splitlines()]
    prompts = lambda rows: {json.dumps(item["prompt"], ensure_ascii=False, sort_keys=True) for item in rows}
    assert len(challenge) >= 12
    assert prompts(challenge).isdisjoint(prompts(train + holdout))
    assert all(valid_plan(json.loads(item["completion"][0]["content"])) for item in challenge)


def test_v3_adds_deeper_analysis_and_keeps_holdout_disjoint(tmp_path: Path):
    manifest = build_v3(tmp_path)
    assert manifest.counts["admin_assistant_v3_train"] >= 350
    assert manifest.counts["admin_assistant_v3_holdout"] >= 38
    train = [json.loads(line) for line in (tmp_path / "admin_assistant_v3_train.jsonl").read_text().splitlines()]
    holdout = [json.loads(line) for line in (tmp_path / "admin_assistant_v3_holdout.jsonl").read_text().splitlines()]
    prompts = lambda rows: {json.dumps(item["prompt"], ensure_ascii=False, sort_keys=True) for item in rows}
    assert prompts(train).isdisjoint(prompts(holdout))
    assert len(prompts(train)) == len(train)
    assert all(valid_plan(json.loads(item["completion"][0]["content"])) for item in train + holdout)
    assert any("liên hệ ngoài hệ thống" in item["completion"][0]["content"] for item in train)
    assert all("@" not in item["completion"][0]["content"] for item in train + holdout)


def test_v4_balances_detailed_answers_without_touching_holdout(tmp_path: Path):
    previous = build_v3(tmp_path / "v3")
    current = build_v4(tmp_path / "v4")
    assert current.counts["admin_assistant_v4_train"] >= 500
    assert current.files["admin_assistant_v4_holdout"] == previous.files["admin_assistant_v3_holdout"]
    train = [json.loads(line) for line in (tmp_path / "v4/admin_assistant_v4_train.jsonl").read_text().splitlines()]
    assert sum(item["case_id"].startswith("v4-") for item in train) >= 140
    assert all(valid_plan(json.loads(item["completion"][0]["content"])) for item in train)


def test_v5_grounded_multi_item_answers_and_fresh_challenge(tmp_path: Path):
    previous = build_v4(tmp_path / "v4")
    current = build_v5(tmp_path / "v5")
    assert current.counts["admin_assistant_v5_train"] > previous.counts["admin_assistant_v4_train"] + 200
    assert current.files["admin_assistant_v5_holdout"] == previous.files["admin_assistant_v4_holdout"]
    files = ("admin_assistant_v5_train", "admin_assistant_v5_holdout", "admin_assistant_challenge_v5")
    groups = [[json.loads(line) for line in (tmp_path / "v5" / f"{name}.jsonl").read_text().splitlines()]
              for name in files]
    prompts = [json.dumps(item["prompt"], ensure_ascii=False, sort_keys=True)
               for group in groups for item in group]
    assert len(prompts) == len(set(prompts))
    assert all(valid_plan(json.loads(item["completion"][0]["content"]))
               for group in groups for item in group)
    detailed = [item for item in groups[0] if item["case_id"].startswith("v5-depth-")]
    assert len(detailed) == 180
    assert all("demo-service-v5" in item["prompt"][1]["content"] for item in detailed)
    assert any("Không có yêu cầu mua mới" in item["completion"][0]["content"] for item in detailed)
    assert any("liên hệ ngoài hệ thống" in item["completion"][0]["content"] for item in detailed)
