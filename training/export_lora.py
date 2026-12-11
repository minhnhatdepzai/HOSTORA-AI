"""Reload a HOSTORA LoRA adapter and export a hashed Q8 GGUF."""

import argparse
from contextlib import ExitStack
import json
from pathlib import Path
from tempfile import TemporaryDirectory

from contracts import sha256_file
from train_lora import load_config

ROOT = Path(__file__).resolve().parent


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--config", required=True, type=Path)
    args = parser.parse_args()
    config = load_config(args.config)
    output = ROOT / config["output_dir"]
    adapter = output / "adapter"
    if not (adapter / "adapter_model.safetensors").exists():
        raise RuntimeError("adapter is missing")

    import unsloth  # noqa: F401
    from huggingface_hub import snapshot_download
    from unsloth import FastLanguageModel

    with ExitStack() as stack:
        adapter_to_load = adapter
        base_snapshot = None
        if config.get("base_revision"):
            adapter_config = json.loads((adapter / "adapter_config.json").read_text())
            if adapter_config.get("base_model_name_or_path") != config["base_model"]:
                raise RuntimeError("adapter base model does not match training config")
            base_snapshot = Path(snapshot_download(
                config["base_model"],
                revision=config["base_revision"],
                local_files_only=True,
                allow_patterns=["*.safetensors", "*.json", "*.jinja", "LICENSE"],
            ))
            adapter_to_load = Path(stack.enter_context(
                TemporaryDirectory(prefix="adapter-pinned-", dir=output)
            ))
            for child in adapter.iterdir():
                if child.name != "adapter_config.json":
                    (adapter_to_load / child.name).symlink_to(
                        child.resolve(), target_is_directory=child.is_dir()
                    )
            adapter_config["base_model_name_or_path"] = str(base_snapshot)
            (adapter_to_load / "adapter_config.json").write_text(json.dumps(adapter_config))
        model, tokenizer = FastLanguageModel.from_pretrained(
            model_name=str(adapter_to_load),
            max_seq_length=config["max_length"],
            load_in_4bit=config.get("quantization") == "nf4",
            load_in_16bit=config.get("quantization", "bf16") == "bf16",
        )
        target = output / "gguf"
        existing = list((output / "gguf_gguf").glob("*.Q8_0.gguf"))
        if not existing:
            model.save_pretrained_gguf(str(target), tokenizer, quantization_method="q8_0")
    files = [p for p in (output / "gguf_gguf").glob("*.Q8_0.gguf") if "mmproj" not in p.name]
    if len(files) != 1:
        raise RuntimeError(f"expected one Q8 GGUF, got {files}")
    manifest_path = output / "manifest.json"
    manifest = json.loads(manifest_path.read_text())
    manifest.update({
        "reload_test": "adapter_loaded",
        "export_base_revision": config.get("base_revision"),
        "gguf_path": str(files[0]),
        "gguf_bytes": files[0].stat().st_size,
        "gguf_sha256": sha256_file(files[0]),
    })
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n")
    print(json.dumps(manifest, indent=2))


if __name__ == "__main__":
    main()
