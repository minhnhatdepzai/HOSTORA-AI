import json
from pathlib import Path

import pytest

from train_lora import load_config, validate_output_target


ROOT = Path(__file__).resolve().parents[1]


def test_dual_configs_use_distinct_models_outputs_and_holdouts():
    chatbot = load_config(ROOT / "configs/chatbot-v3.json")
    studio = load_config(ROOT / "configs/studio-v1.json")

    assert chatbot["ollama_model"] == "hostora-chatbot:4b-q8-v3"
    assert studio["ollama_model"] == "hostora-studio:4b-q8-v1"
    assert chatbot["output_dir"] != studio["output_dir"]
    assert chatbot["holdout_file"] != studio["holdout_file"]
    assert 2 <= chatbot["epochs"] <= 8
    assert 2 <= studio["epochs"] <= 8


def test_completed_output_is_not_overwritten_without_resume(tmp_path, monkeypatch):
    output = tmp_path / "candidate"
    output.mkdir()
    (output / "manifest.json").write_text(json.dumps({"status": "trained"}))
    monkeypatch.delenv("HOSTORA_TRAIN_RESUME", raising=False)

    with pytest.raises(FileExistsError):
        validate_output_target(output)


def test_resume_explicitly_allows_existing_output(tmp_path, monkeypatch):
    output = tmp_path / "candidate"
    output.mkdir()
    monkeypatch.setenv("HOSTORA_TRAIN_RESUME", "1")
    validate_output_target(output)


def test_deep_configs_are_distinct_candidates_with_larger_context():
    chatbot = load_config(ROOT / "configs/chatbot-v4.json")
    studio = load_config(ROOT / "configs/studio-v2.json")

    assert chatbot["ollama_model"] == "hostora-chatbot:4b-q8-v4"
    assert studio["ollama_model"] == "hostora-studio:4b-q8-v2"
    assert chatbot["output_dir"] == "output-chatbot-v4"
    assert studio["output_dir"] == "output-studio-v2"
    assert studio["max_length"] >= chatbot["max_length"]
    assert studio["lora_rank"] >= chatbot["lora_rank"]


def test_admin_v5_uses_pinned_base_and_measured_batch():
    config = load_config(ROOT / "configs/admin-assistant-v5.json")
    assert config["base_revision"] == "3764fa359b9082ea5a1e4a5e3ac3aaf6e9671636"
    assert config["quantization"] == "bf16"
    assert config["per_device_train_batch_size"] == 8
    assert config["max_length"] == 8192


def test_admin_v6_uses_pinned_9b_qlora_without_overwriting_v5():
    current = load_config(ROOT / "configs/admin-assistant-v5.json")
    candidate = load_config(ROOT / "configs/admin-assistant-v6-9b.json")
    assert candidate["base_model"] == "unsloth/Qwen3.5-9B"
    assert candidate["base_revision"] == "005429cee5cb648998cf2b70eebdd83175989c9a"
    assert candidate["quantization"] == "nf4"
    assert candidate["output_dir"] != current["output_dir"]
    assert candidate["holdout_file"] == current["holdout_file"]
