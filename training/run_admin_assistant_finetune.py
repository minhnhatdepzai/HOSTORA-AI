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
    parser.add_argument("--variant", choices=["v1", "v2", "v3", "v4", "v5", "v6-9b", "v7-9b"], default="v1")
    args = parser.parse_args()
    config_path = ROOT / f"configs/admin-assistant-{args.variant}.json"
    run_dir = ROOT / f"runs/admin-assistant-{args.variant}"
    baseline_path = run_dir / "baseline-9b.json"
    candidate_path = run_dir / ("candidate-9b.json" if args.variant in {"v6-9b", "v7-9b"} else "candidate-4b.json")
    dataset_version = "v6" if args.variant == "v7-9b" else "v5"
    challenge = ROOT / f"data/admin_assistant_challenge_{dataset_version}.jsonl"
    baseline_challenge = run_dir / "challenge-9b.json"
    candidate_challenge = run_dir / ("challenge-candidate-9b.json" if args.variant in {"v6-9b", "v7-9b"} else "challenge-4b.json")
    config = load_config(config_path)
    dataset = ROOT / config["holdout_file"]
    output = ROOT / config["output_dir"]
    runner = CommandRunner(run_dir / "train.log")

    def preflight() -> None:
        if not OLLAMA.is_file():
            raise RuntimeError("local Ollama CLI is missing")
        required_free = (32 if args.variant in {"v6-9b", "v7-9b"} else 22 if args.variant == "v5" else 40) * 1024**3
        if shutil.disk_usage(ROOT).free < required_free:
            raise RuntimeError(f"training needs at least {required_free // 1024**3} GiB free disk")
        if not baseline_path.is_file():
            raise RuntimeError("evaluate the 9B baseline before training")
        baseline = json.loads(baseline_path.read_text())
        if baseline["model"] != "qwen3.5:9b-q8_0" or baseline["dataset_sha256"] != sha256_file(dataset):
            raise RuntimeError("baseline and holdout dataset do not match")
        if output.exists() and any(output.iterdir()) and not args.resume:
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
        modelfile = ROOT / f"Modelfile.admin-assistant-{args.variant}"
        if args.variant in {"v6-9b", "v7-9b"}:
            manifest = json.loads((output / "manifest.json").read_text())
            gguf = Path(manifest["gguf_path"])
            if not gguf.is_file():
                raise RuntimeError("exported GGUF is missing")
            modelfile = run_dir / "Modelfile.generated"
            modelfile.write_text(
                f"FROM {gguf}\nPARAMETER num_ctx 16384\nPARAMETER temperature 0.15\n"
            )
        runner.run([str(OLLAMA), "create", config["ollama_model"], "-f", str(modelfile)])

    def evaluate() -> None:
        runner.run([sys.executable, str(ROOT / "evaluate_admin_assistant.py"), "--model", config["ollama_model"], "--dataset", str(dataset), "--output", str(candidate_path)])

    def evaluate_challenge() -> None:
        runner.run([sys.executable, str(ROOT / "evaluate_admin_assistant.py"), "--model", config["ollama_model"], "--dataset", str(challenge), "--output", str(candidate_challenge)])
        runner.run([sys.executable, str(ROOT / "evaluate_admin_assistant.py"), "--model", "qwen3.5:9b-q8_0", "--dataset", str(challenge), "--output", str(baseline_challenge)])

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
        if args.variant in {"v5", "v6-9b", "v7-9b"}:
            from review_admin_assistant_v5 import review
            decision = review(
                run=run_dir,
                candidate_model=config["ollama_model"],
                candidate_holdout_name=candidate_path.name,
                candidate_challenge_name=candidate_challenge.name,
                holdout_path=dataset,
                challenge_path=challenge,
            )
        (output / "promotion.json").write_text(json.dumps(decision, ensure_ascii=False, indent=2) + "\n")

    stages = [
        Stage("preflight", preflight), Stage("unload_ollama", unload_ollama),
        Stage("train", train), Stage("export", export),
        Stage("import_candidate", import_candidate), Stage("evaluate", evaluate),
        *([Stage("evaluate_challenge", evaluate_challenge)] if args.variant in {"v5", "v6-9b", "v7-9b"} else []),
        Stage("compare", compare),
    ]

    def interrupted(_signum: int, _frame: object) -> None:
        raise KeyboardInterrupt("training service was stopped")

    signal.signal(signal.SIGTERM, interrupted)
    Pipeline(run_dir, stages, resume=args.resume).run()


if __name__ == "__main__":
    main()
