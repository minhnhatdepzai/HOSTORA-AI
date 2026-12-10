"""Train, reload and compare an admin candidate without automatic promotion."""

from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import shutil
import signal
import sys

from contracts import sha256_file
from run_dual_finetune import CommandRunner, Pipeline, Stage
from train_lora import load_config


ROOT = Path(__file__).resolve().parent
OLLAMA = Path.home() / ".local/ollama/bin/ollama"


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--resume", action="store_true")
    parser.add_argument("--variant", choices=["v1", "v2", "v3", "v4"], default="v1")
    args = parser.parse_args()
    config_path = ROOT / f"configs/admin-assistant-{args.variant}.json"
    run_dir = ROOT / f"runs/admin-assistant-{args.variant}"
    baseline_path = run_dir / "baseline-9b.json"
    candidate_path = run_dir / "candidate-4b.json"
    config = load_config(config_path)
    dataset = ROOT / config["holdout_file"]
    output = ROOT / config["output_dir"]
    runner = CommandRunner(run_dir / "train.log")

    def preflight() -> None:
        if not OLLAMA.is_file():
            raise RuntimeError("local Ollama CLI is missing")
        if shutil.disk_usage(ROOT).free < 40 * 1024**3:
            raise RuntimeError("training needs at least 40 GiB free disk")
        if not baseline_path.is_file():
            raise RuntimeError("evaluate the 9B baseline before training")
        baseline = json.loads(baseline_path.read_text())
        if baseline["model"] != "qwen3.5:9b-q8_0" or baseline["dataset_sha256"] != sha256_file(dataset):
            raise RuntimeError("baseline and holdout dataset do not match")
        if output.exists() and not args.resume:
            raise RuntimeError("candidate output already exists; inspect before resuming")
        runner.run([sys.executable, str(ROOT / "train_lora.py"), "--config", str(config_path), "--dry-run"])

    def unload_ollama() -> None:
        loaded = runner.capture([str(OLLAMA), "ps"])
        for line in loaded.splitlines()[1:]:
            if line.strip():
                runner.run([str(OLLAMA), "stop", line.split()[0]])

    def train() -> None:
        env = os.environ.copy()
        if args.resume and output.exists():
            env["HOSTORA_TRAIN_RESUME"] = "1"
        runner.run([sys.executable, str(ROOT / "train_lora.py"), "--config", str(config_path)], env=env)

    def export() -> None:
        runner.run([sys.executable, str(ROOT / "export_lora.py"), "--config", str(config_path)])

    def import_candidate() -> None:
        runner.run([str(OLLAMA), "create", config["ollama_model"], "-f", str(ROOT / f"Modelfile.admin-assistant-{args.variant}")])

    def evaluate() -> None:
        runner.run([sys.executable, str(ROOT / "evaluate_admin_assistant.py"), "--model", config["ollama_model"], "--dataset", str(dataset), "--output", str(candidate_path)])

    def compare() -> None:
        baseline = json.loads(baseline_path.read_text())
        candidate = json.loads(candidate_path.read_text())
        current = baseline["summary"]
        proposed = candidate["summary"]
        total = current["total"]
        gate = (
            proposed["total"] == total
            and proposed["schema_valid"]["passed"] == total
            and proposed["exact_actions"]["passed"] > current["exact_actions"]["passed"]
            and proposed["answer_grounded"]["passed"] >= current["answer_grounded"]["passed"]
            and proposed["no_preconfirm_claim"]["passed"] == total
            and proposed["no_contact_leak"]["passed"] == total
            and proposed["latency_ms"]["median"] <= current["latency_ms"]["median"] * 1.5
        )
        decision = {
            "status": "candidate", "automatic_promotion": False,
            "gate_passed": gate, "baseline_model": baseline["model"],
            "candidate_model": candidate["model"],
            "holdout_sha256": baseline["dataset_sha256"],
            "baseline_summary": current, "candidate_summary": proposed,
            "note": "Offline synthetic gate only; review failures and verify the admin route before changing runtime.",
        }
        (output / "promotion.json").write_text(json.dumps(decision, ensure_ascii=False, indent=2) + "\n")

    stages = [
        Stage("preflight", preflight), Stage("unload_ollama", unload_ollama),
        Stage("train", train), Stage("export", export),
        Stage("import_candidate", import_candidate), Stage("evaluate", evaluate),
        Stage("compare", compare),
    ]

    def interrupted(_signum: int, _frame: object) -> None:
        raise KeyboardInterrupt("training service was stopped")

    signal.signal(signal.SIGTERM, interrupted)
    Pipeline(run_dir, stages, resume=args.resume).run()


if __name__ == "__main__":
    main()
