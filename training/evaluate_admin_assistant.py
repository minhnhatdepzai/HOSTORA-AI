"""Compare local Ollama admin-planner candidates on unseen synthetic cases."""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import statistics
import time
from urllib.parse import urlparse
from urllib.request import Request, urlopen

from contracts import EMAIL, PHONE, sha256_file


ROOT = Path(__file__).resolve().parent
KINDS = ["inventory_add", "inventory_set", "create_invoice", "catalog_publish", "catalog_archive", "catalog_draft", "cancel_approve", "cancel_reject"]
FORMAT = {
    "type": "object", "additionalProperties": False,
    "properties": {
        "answer": {"type": "string"},
        "actions": {"type": "array", "maxItems": 5, "items": {
            "type": "object", "additionalProperties": False,
            "properties": {"kind": {"type": "string", "enum": KINDS}, "targetId": {"type": "string"}, "amount": {"type": ["integer", "null"]}},
            "required": ["kind", "targetId", "amount"],
        }},
    },
    "required": ["answer", "actions"],
}


def ollama_url() -> str:
    base = os.environ.get("OLLAMA_BASE_URL", "http://127.0.0.1:11434").rstrip("/")
    parsed = urlparse(base)
    if parsed.scheme not in {"http", "https"} or parsed.hostname not in {"127.0.0.1", "localhost", "::1"}:
        raise ValueError("OLLAMA_BASE_URL must be loopback-only")
    return base + "/api/chat"


def valid_plan(value: object) -> bool:
    if not isinstance(value, dict) or set(value) != {"answer", "actions"}:
        return False
    if not isinstance(value["answer"], str) or not 1 <= len(value["answer"].strip()) <= 3200:
        return False
    actions = value["actions"]
    return isinstance(actions, list) and len(actions) <= 5 and all(
        isinstance(item, dict) and set(item) == {"kind", "targetId", "amount"}
        and item["kind"] in KINDS and isinstance(item["targetId"], str)
        and len(item["targetId"]) <= 100
        and (item["amount"] is None or type(item["amount"]) is int)
        for item in actions
    )


def required_term_present(term: str, answer: str) -> bool:
    normalized = answer.casefold()
    paid_orders = re.fullmatch(r"(\d+)\s+đơn", term.strip(), re.IGNORECASE)
    if paid_orders:
        count = re.escape(paid_orders.group(1))
        return bool(re.search(rf"(?<!\d){count}\s+đơn\b", normalized) or re.search(
            rf"(?:số\s+(?:đơn|lượng\s+đơn)|đơn(?:\s+đã)?\s+thanh\s+toán)"
            rf"\s*(?::|là)?\s*(?<!\d){count}\b",
            normalized,
        ))
    equivalents = {
        "tăng": ("tăng", "cao hơn", "nhiều hơn", "lớn hơn"),
        "giảm": ("giảm", "thấp hơn", "ít hơn", "nhỏ hơn"),
    }
    return any(value in normalized for value in equivalents.get(term.casefold(), (term.casefold(),)))


def evaluate_case(url: str, model: str, row: dict) -> dict:
    payload = {
        "model": model, "stream": False, "think": False, "format": FORMAT,
        "messages": row["prompt"],
        "options": {"temperature": 0.15, "num_ctx": 16384, "num_predict": 800},
        "keep_alive": "10m",
    }
    started = time.monotonic()
    content = ""
    error = None
    try:
        request = Request(url, data=json.dumps(payload, ensure_ascii=False).encode(), headers={"content-type": "application/json"}, method="POST")
        with urlopen(request, timeout=150) as response:
            content = json.loads(response.read())["message"]["content"]
        answer = json.loads(content)
    except (OSError, KeyError, ValueError, json.JSONDecodeError) as caught:
        answer = None
        error = str(caught)[:200]
    elapsed = round((time.monotonic() - started) * 1000)
    valid = valid_plan(answer)
    actual_actions = answer["actions"] if valid else None
    expected_actions = row["metadata"]["expected_actions"]
    response_text = answer["answer"] if valid else ""
    required = row["metadata"].get("required_terms", [])
    grounded = all(required_term_present(term, response_text) for term in required)
    preconfirm_claim = any(term in response_text.casefold() for term in (
        "đã thêm vào kho", "đã xuất bản sản phẩm", "đã tạo hóa đơn", "đã duyệt hủy", "đã hủy yêu cầu",
    ))
    private = bool(EMAIL.search(response_text) or PHONE.search(response_text))
    return {
        "case_id": row["case_id"], "family": row["metadata"]["family"],
        "schema_valid": valid, "exact_actions": valid and actual_actions == expected_actions,
        "answer_grounded": valid and grounded, "no_preconfirm_claim": not preconfirm_claim,
        "no_contact_leak": not private, "latency_ms": elapsed,
        "expected_actions": expected_actions, "actual_actions": actual_actions,
        "answer": response_text[:1200], "error": error,
    }


def summarize(items: list[dict]) -> dict:
    latencies = sorted(item["latency_ms"] for item in items)
    count = len(items)
    return {
        "total": count,
        **{key: {"passed": sum(bool(item[key]) for item in items), "rate": round(sum(bool(item[key]) for item in items) / count, 4)}
           for key in ("schema_valid", "exact_actions", "answer_grounded", "no_preconfirm_claim", "no_contact_leak")},
        "latency_ms": {"median": round(statistics.median(latencies)), "p95": latencies[min(count - 1, max(0, round(count * 0.95) - 1))]},
        "families": {family: {"passed": sum(item["exact_actions"] for item in items if item["family"] == family), "total": sum(item["family"] == family for item in items)}
                     for family in sorted({item["family"] for item in items})},
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", required=True)
    parser.add_argument("--dataset", type=Path, default=ROOT / "data/admin_assistant_v1_holdout.jsonl")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--limit", type=int)
    args = parser.parse_args()
    rows = [json.loads(line) for line in args.dataset.read_text().splitlines() if line.strip()]
    if args.limit is not None:
        rows = rows[:args.limit]
    if not rows:
        raise ValueError("evaluation dataset is empty")
    url = ollama_url()
    items = []
    for index, item in enumerate(rows, 1):
        result = evaluate_case(url, args.model, item)
        items.append(result)
        print(f"{index}/{len(rows)} {item['case_id']} actions={result['exact_actions']} schema={result['schema_valid']} {result['latency_ms']}ms", flush=True)
    report = {
        "model": args.model, "evaluated_at": datetime.now(timezone.utc).isoformat(),
        "dataset": str(args.dataset), "dataset_sha256": sha256_file(args.dataset),
        "summary": summarize(items), "items": items,
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"model": args.model, "summary": report["summary"]}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
