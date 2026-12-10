"""Balance admin action training with detailed, grounded operational answers."""

from __future__ import annotations

from datetime import datetime, timezone
import json
from pathlib import Path

from build_admin_assistant_dataset import facts
from build_admin_assistant_dataset_v3 import analysis_row, build_rows_v3
from contracts import DatasetManifest, sha256_file


ROOT = Path(__file__).resolve().parent


def build_rows_v4() -> tuple[list[dict], list[dict]]:
    train, holdout = build_rows_v3()
    for index in range(18):
        plan = f"demo-hosting-{index + 1}-x"
        product = f"demo-product-{index + 1}-x"
        other = f"demo-service-{index + 1}-x"
        request = f"HSR-ABCD{index + 1:06X}"
        missing = "backup" if index % 2 else "email"
        stock = 0 if index % 3 == 0 else 2
        before, current = (1_500_000, 900_000) if index % 2 else (900_000, 1_500_000)
        case = facts(plan, product, request, product_status="published",
                     cancellation=False, missing=[missing],
                     previous_revenue=before, current_revenue=current)
        case["products"].append({"id": other, "provider": "Nhà cung cấp mẫu", "name": "Dịch vụ tổng hợp", "category": "security", "status": "published", "summary": "Mô tả thử nghiệm."})
        case["plans"][0]["quantity"] = stock
        case["lowStock"] = [{"planId": plan, "planName": plan, "quantity": stock, "threshold": 5}]
        stock_text = "hết suất" if stock == 0 else "dưới ngưỡng tồn kho"
        direction = "tăng" if current > before else "giảm"
        cases = (
            ("catalog", "Shop đang có sản phẩm nào và vấn đề gì cần chú ý?",
             f"Shop có {product} và {other} đang hiển thị. Gói {plan} {stock_text}; yêu cầu mua {request} còn mới. Ưu tiên kiểm tra yêu cầu và tồn kho trước khi mở rộng danh mục.",
             [product, other, request]),
            ("contact", "Khách đang mua gói nào mà chưa admin nào tương tác?",
             f"Yêu cầu {request} cho gói {plan} còn trạng thái mới. Trạng thái này không chứng minh nhân viên chưa liên hệ khách ngoài hệ thống; cần kiểm lịch sử xử lý trước khi liên hệ tiếp.",
             [request, "liên hệ"]),
            ("priority", "Hôm nay tôi nên ưu tiên việc nào trước?",
             f"Trước hết kiểm yêu cầu mua {request} còn mới. Tiếp theo xử lý gói {plan} {stock_text} và đối chiếu hóa đơn chờ thanh toán. Sau đó kiểm giá và nguồn cho nhóm danh mục còn thiếu trước khi quyết định thêm sản phẩm.",
             [request, plan, "giá"]),
            ("revenue", "Có yêu cầu mua rồi thì doanh thu đã tăng chưa?",
             "Yêu cầu mua mới chưa phải doanh thu. Chỉ tính đơn đã ghi nhận thanh toán; hãy đối chiếu hóa đơn chờ và yêu cầu còn mới trước khi kết luận hiệu quả bán hàng.",
             ["chưa", "thanh toán"]),
            ("missing", "Nhóm sản phẩm còn thiếu có chứng minh khách muốn mua không?",
             f"Nhóm {missing} còn thiếu trong danh mục hiển thị, nhưng đó chưa phải bằng chứng nhu cầu. Cần đối chiếu yêu cầu mua, nguồn giá và điều kiện nhà cung cấp trước khi bổ sung.",
             [missing, "nhu cầu"]),
            ("stock", "Kho có vấn đề thì tôi xử lý khách chờ như thế nào?",
             f"Gói {plan} {stock_text}; kiểm lại số suất thực tế và yêu cầu {request} còn mới. Hãy xác minh khả năng cung ứng trước khi báo khách, không tự hứa còn hàng khi dữ liệu kho chưa chắc chắn.",
             [plan, request]),
            ("trend", "Doanh thu đang tăng hay giảm, có nên nhập thêm hàng ngay?",
             f"Doanh thu ghi nhận đang {direction} so với kỳ trước theo dữ liệu mẫu. Chưa thể quyết định tăng kho chỉ từ doanh thu; cần xem đơn đã thanh toán, yêu cầu mua còn mới và tồn kho {plan}.",
             [direction, plan]),
            ("evidence", "Vì sao không thể nói chắc chưa ai liên hệ khách?",
             f"Yêu cầu {request} còn mới chỉ phản ánh trạng thái xử lý trong hệ thống. Không có nhật ký cuộc gọi hoặc email bên ngoài nên chưa thể xác nhận nhân viên đã hay chưa liên hệ khách.",
             [request, "liên hệ"]),
        )
        for label, question, answer, required in cases:
            train.append(analysis_row(f"v4-{label}-{index}", "train", question,
                                      case, answer, required))

    for item in train:
        item["metadata"]["version"] = "admin-assistant-v4"
    # Keep the v3 holdout byte-for-byte so the 9B baseline can be reused.
    train_prompts = {json.dumps(item["prompt"], ensure_ascii=False, sort_keys=True) for item in train}
    holdout_prompts = {json.dumps(item["prompt"], ensure_ascii=False, sort_keys=True) for item in holdout}
    if len(train_prompts) != len(train) or train_prompts & holdout_prompts:
        raise ValueError("v4 training and holdout prompts overlap")
    return train, holdout


def build_all(output: Path = ROOT / "data") -> DatasetManifest:
    train, holdout = build_rows_v4()
    output.mkdir(parents=True, exist_ok=True)
    files: dict[str, str] = {}
    counts: dict[str, int] = {}
    for name, rows in (("admin_assistant_v4_train", train), ("admin_assistant_v4_holdout", holdout)):
        target = output / f"{name}.jsonl"
        target.write_text("".join(json.dumps(item, ensure_ascii=False) + "\n" for item in rows), encoding="utf-8")
        files[name] = sha256_file(target)
        counts[name] = len(rows)
    manifest = DatasetManifest("admin-assistant-v4", datetime.now(timezone.utc).isoformat(), files, counts)
    (output / "admin_assistant_v4_manifest.json").write_text(json.dumps(manifest.to_dict(), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return manifest


if __name__ == "__main__":
    print(json.dumps(build_all().to_dict(), ensure_ascii=False, indent=2))
