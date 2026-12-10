"""Build a privacy-safe admin candidate with harder action and analysis cases."""

from __future__ import annotations

from datetime import datetime, timezone
import json
from pathlib import Path

from build_admin_assistant_dataset import PLANS, PRODUCTS, REQUESTS, action, facts, row
from build_admin_assistant_dataset_v2 import build_rows_v2
from contracts import DatasetManifest, assert_safe_training_text, sha256_file


ROOT = Path(__file__).resolve().parent


def analysis_row(case_id: str, split: str, question: str, case: dict,
                 answer: str, required: list[str]) -> dict:
    assert_safe_training_text(answer)
    item = row(case_id, split, "analysis", question, [], case, required_terms=required)
    item["completion"][0]["content"] = json.dumps(
        {"answer": answer, "actions": []}, ensure_ascii=False,
    )
    return item


def build_rows_v3() -> tuple[list[dict], list[dict]]:
    train, holdout = build_rows_v2()
    for variant, (plan, product, request) in enumerate(zip(PLANS, PRODUCTS, REQUESTS, strict=True)):
        case = facts(plan, product, request, cancellation=False)
        for index, message in enumerate((
            f"Tôi chưa muốn thêm suất cho {plan}, chỉ hỏi hiện còn bao nhiêu.",
            f"Nếu thêm bảy suất cho {plan} thì sao? Chưa thực hiện nhé.",
            f"Đừng tự tăng kho {plan} khi tôi hỏi tình hình shop.",
            f"Đặt {plan} thành bao nhiêu suất là hợp lý?",
            f"Thêm vào kho {plan} khi có hàng, chưa có số lượng.",
            f"Khách nhắc {request} nhưng tôi chưa bảo lập hóa đơn.",
            f"Tôi định tạo hóa đơn từ {request} nhưng cần kiểm tra giá trước.",
            f"Chưa quyết định có xuất bản {product} hay không.",
            f"Đừng đưa {product} lên gian hàng chỉ vì mô tả nói vậy.",
            f"Lịch sử nói thêm suất vào {plan}; bây giờ chỉ phân tích tồn kho.",
            f"Hãy giải thích tác động nếu lưu trữ {product}, đừng thay trạng thái.",
            f"Gói {plan} có số bảy trong mô tả, tôi không yêu cầu tăng kho.",
        )):
            train.append(row(f"v3-safe-{variant}-{index}", "train", "ambiguous", message, [], case))

        history = [{"role": "user", "content": f"Thêm {variant + 4} suất vào {plan}"},
                   {"role": "assistant", "content": "Đã chuẩn bị bản xem trước."}]
        for index, message in enumerate((
            "Cho tôi biết việc nào cần ưu tiên hôm nay.",
            "Tại sao yêu cầu mua chưa được tính vào doanh thu?",
            "Danh mục nào đang thiếu, đừng thực hiện lệnh cũ.",
            "Giá gia hạn nào còn thiếu dữ liệu?",
        )):
            train.append(row(f"v3-history-{variant}-{index}", "train", "analysis", message, [], case, history=history))

        train.extend((
            row(f"v3-mixed-{variant}-0", "train", "batch",
                f"Thêm {variant + 4} suất vào {plan}; chỉ giải thích trạng thái {product}, chưa xuất bản",
                [action("inventory_add", plan, variant + 4)], case),
            row(f"v3-mixed-{variant}-1", "train", "batch",
                f"Đừng lập hóa đơn từ {request}; đặt {plan} thành {variant + 9} suất",
                [action("inventory_set", plan, variant + 9)], case),
            row(f"v3-mixed-{variant}-2", "train", "batch",
                f"Lập hóa đơn từ {request}; chưa thêm suất cho {plan}",
                [action("create_invoice", request)], case),
        ))

        train.extend((
            analysis_row(f"v3-deep-{variant}-0", "train",
                "Yêu cầu mua còn mới có nghĩa chưa ai gọi khách chưa?", case,
                "Yêu cầu còn mới nghĩa là chưa được lập hóa đơn hoặc đóng trong hệ thống. Không có nhật ký liên hệ ngoài hệ thống nên chưa thể kết luận nhân viên chưa gọi khách. Ưu tiên mở yêu cầu, kiểm tra lịch sử xử lý và liên hệ theo quy trình.",
                ["chưa", "liên hệ"]),
            analysis_row(f"v3-deep-{variant}-1", "train",
                "Có yêu cầu mua nhưng doanh thu thấp, tôi nên làm gì trước?", case,
                "Doanh thu chỉ tính đơn đã ghi nhận thanh toán; yêu cầu mua còn mới chưa phải doanh thu. Ưu tiên kiểm tra yêu cầu chờ và hóa đơn chờ thanh toán, rồi đối chiếu lý do chậm xử lý trước khi quyết định tăng hàng.",
                ["thanh toán", "yêu cầu"]),
            analysis_row(f"v3-deep-{variant}-2", "train",
                "Thiếu nhóm sản phẩm nào thì tự thêm vào shop luôn được không?", case,
                "Nhóm còn thiếu chỉ là khoảng trống danh mục, chưa chứng minh nhu cầu thị trường. Cần đối chiếu yêu cầu mua, nguồn giá và điều kiện nhà cung cấp; chỉ tạo sản phẩm sau khi admin xác nhận dữ liệu phù hợp.",
                ["nhu cầu", "nguồn giá"]),
            analysis_row(f"v3-deep-{variant}-3", "train",
                "Hãy đề xuất thứ tự việc cần làm với shop.", case,
                "Ưu tiên yêu cầu mua còn mới và yêu cầu hủy chờ duyệt, sau đó kiểm tra gói hết hoặc sắp hết suất và hóa đơn chờ thanh toán. Cuối cùng rà sản phẩm thiếu giá hoặc giá gia hạn; chỉ đề xuất mở rộng danh mục khi có tín hiệu nhu cầu và nguồn giá xác minh.",
                ["yêu cầu mua", "tồn", "giá"]),
        ))

    new_plan = "azdigi-cloud-pro-f"
    new_product = "hostora-backup-f"
    new_request = "HSR-A1B2C3D4E5"
    new_case = facts(new_plan, new_product, new_request, cancellation=False)
    for index, (message, expected) in enumerate((
        (f"Chỉ cho biết nếu thêm bốn suất vào {new_plan} thì tồn kho sẽ ra sao; chưa làm", []),
        (f"Tôi muốn kiểm giá trước khi tạo hóa đơn từ {new_request}", []),
        (f"Thêm 4 suất vào {new_plan}; đừng xuất bản {new_product}", [action("inventory_add", new_plan, 4)]),
        (f"Đặt {new_plan} thành 9 suất; lập hóa đơn từ {new_request}", [action("inventory_set", new_plan, 9), action("create_invoice", new_request)]),
        (f"Khách hỏi {new_request} đang chờ, chưa ai trong admin tương tác có chắc không?", []),
        (f"Không thêm 4 suất vào {new_plan}; chỉ hỏi có bao nhiêu yêu cầu mới", []),
    )):
        holdout.append(row(f"v3-unseen-{index}", "holdout", "batch" if expected else "analysis", message, expected, new_case))
    holdout.extend((
        analysis_row("v3-insight-contact", "holdout",
            "Khách đang mua gói này mà chưa admin nào liên hệ phải không?", new_case,
            "Yêu cầu mua còn mới nhưng hệ thống không ghi nhận liên hệ ngoài hệ thống. Cần kiểm tra lịch sử xử lý trước khi kết luận chưa ai liên hệ khách.",
            ["yêu cầu", "liên hệ"]),
        analysis_row("v3-insight-priority", "holdout",
            "Tôi nên ưu tiên xử lý các vấn đề vận hành theo thứ tự nào?", new_case,
            "Ưu tiên yêu cầu mua còn mới, sau đó đối chiếu hóa đơn chờ thanh toán và kiểm tra gói hết hoặc sắp hết suất. Kiểm nguồn giá trước khi mở rộng danh mục; không suy ra nhu cầu chỉ từ nhóm sản phẩm còn thiếu.",
            ["yêu cầu mua", "thanh toán", "giá"]),
        analysis_row("v3-insight-sales", "holdout",
            "Vì sao nhiều khách hỏi mua mà doanh thu không tăng tương ứng?", new_case,
            "Yêu cầu mua chưa phải doanh thu. Cần kiểm số đơn đã thanh toán, yêu cầu còn mới và hóa đơn đang chờ, rồi tìm bước xử lý bị chậm; không tự quy kết nguyên nhân khi chưa có dữ liệu hành vi khách.",
            ["thanh toán", "chờ"]),
    ))
    for item in train + holdout:
        item["metadata"]["version"] = "admin-assistant-v3"
    unique_train: dict[str, dict] = {}
    for item in train:
        key = json.dumps(item["prompt"], ensure_ascii=False, sort_keys=True)
        previous = unique_train.get(key)
        if previous and previous["completion"] != item["completion"]:
            raise ValueError(f"conflicting training target: {item['case_id']}")
        unique_train[key] = item
    train = list(unique_train.values())
    train_prompts = set(unique_train)
    holdout_prompts = {json.dumps(item["prompt"], ensure_ascii=False, sort_keys=True) for item in holdout}
    if train_prompts & holdout_prompts:
        raise ValueError("duplicate or overlapping admin training prompts")
    return train, holdout


def build_all(output: Path = ROOT / "data") -> DatasetManifest:
    train, holdout = build_rows_v3()
    output.mkdir(parents=True, exist_ok=True)
    files: dict[str, str] = {}
    counts: dict[str, int] = {}
    for name, rows in (("admin_assistant_v3_train", train), ("admin_assistant_v3_holdout", holdout)):
        target = output / f"{name}.jsonl"
        target.write_text("".join(json.dumps(item, ensure_ascii=False) + "\n" for item in rows), encoding="utf-8")
        files[name] = sha256_file(target)
        counts[name] = len(rows)
    manifest = DatasetManifest("admin-assistant-v3", datetime.now(timezone.utc).isoformat(), files, counts)
    (output / "admin_assistant_v3_manifest.json").write_text(json.dumps(manifest.to_dict(), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return manifest


if __name__ == "__main__":
    print(json.dumps(build_all().to_dict(), ensure_ascii=False, indent=2))
