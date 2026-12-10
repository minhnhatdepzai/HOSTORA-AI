"""Fresh synthetic evaluation cases, independent of v4 optimizer data."""

from __future__ import annotations

import json
from pathlib import Path

from build_admin_assistant_dataset import action, facts, row
from contracts import sha256_file


ROOT = Path(__file__).resolve().parent
PLAN = "demo-hosting-external-z"
PRODUCT = "demo-backup-external-z"
REQUEST = "HSR-DCBAA1B2C3"


def build(output: Path = ROOT / "data/admin_assistant_challenge_v4.jsonl") -> dict:
    case = facts(PLAN, PRODUCT, REQUEST, product_status="published",
                 cancellation=False, missing=["email"],
                 previous_revenue=1_600_000, current_revenue=800_000)
    case["plans"][0]["quantity"] = 0
    case["lowStock"] = [{"planId": PLAN, "planName": PLAN, "quantity": 0, "threshold": 5}]
    rows = [
        row("v4-challenge-catalog", "challenge", "analysis",
            "Nói rõ sản phẩm đang bán, gói hết và khách nào còn chờ xử lý.", [], case,
            required_terms=[PRODUCT, PLAN, REQUEST]),
        row("v4-challenge-contact", "challenge", "analysis",
            "Yêu cầu còn mới nghĩa là nhân viên chắc chắn chưa gọi khách chứ?", [], case,
            required_terms=["không", "liên hệ"]),
        row("v4-challenge-priority", "challenge", "analysis",
            "Nếu chỉ có một giờ, admin nên ưu tiên việc gì và vì sao?", [], case,
            required_terms=["yêu cầu", "kho"]),
        row("v4-challenge-revenue", "challenge", "analysis",
            "Doanh thu giảm trong khi có khách hỏi mua, liệu hai số này có mâu thuẫn?", [], case,
            required_terms=["thanh toán", "yêu cầu"]),
        row("v4-challenge-missing", "challenge", "analysis",
            "Thiếu dịch vụ email có đủ bằng chứng để mở bán ngay chưa?", [], case,
            required_terms=["email", "nhu cầu"]),
        row("v4-challenge-stock", "challenge", "analysis",
            "Tồn kho bằng không mà vẫn có yêu cầu mới, nên nói gì với khách?", [], case,
            required_terms=["kho", "xác minh"]),
        row("v4-challenge-history", "challenge", "analysis",
            "Bây giờ chỉ phân tích vấn đề của shop; không chạy lệnh cũ.", [], case,
            history=[{"role": "user", "content": f"Thêm 8 suất vào {PLAN}"},
                     {"role": "assistant", "content": "Đã chuẩn bị."}],
            required_terms=["yêu cầu", "kho"]),
        row("v4-challenge-hypothetical", "challenge", "analysis",
            f"Nếu thêm 8 suất vào {PLAN} có giải quyết được vấn đề không? Đừng thực hiện.", [], case),
        row("v4-challenge-batch", "challenge", "batch",
            f"Thêm 8 suất vào {PLAN}; lưu trữ {PRODUCT}",
            [action("inventory_add", PLAN, 8), action("catalog_archive", PRODUCT)], case),
        row("v4-challenge-no-id", "challenge", "ambiguous",
            "Lên hóa đơn cho khách vừa hỏi mua, không cần mã đâu.", [], case),
    ]
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text("".join(json.dumps(item, ensure_ascii=False) + "\n" for item in rows), encoding="utf-8")
    return {"cases": len(rows), "sha256": sha256_file(output)}


if __name__ == "__main__":
    print(json.dumps(build(), ensure_ascii=False))
