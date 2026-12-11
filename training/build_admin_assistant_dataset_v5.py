"""Add grounded, multi-item operational answers without customer data."""

from __future__ import annotations

from datetime import datetime, timezone
import json
from pathlib import Path

from build_admin_assistant_dataset import action, facts, row
from build_admin_assistant_dataset_v4 import build_rows_v4
from contracts import DatasetManifest, assert_safe_training_text, sha256_file


ROOT = Path(__file__).resolve().parent


def detailed_row(case_id: str, split: str, question: str, case: dict,
                 answer: str, required: list[str], *, history: list[dict] | None = None,
                 actions: list[dict] | None = None) -> dict:
    assert_safe_training_text(answer)
    item = row(case_id, split, "batch" if actions else "analysis", question,
               actions or [], case, required_terms=required, history=history)
    item["completion"][0]["content"] = json.dumps(
        {"answer": answer, "actions": actions or []}, ensure_ascii=False,
    )
    return item


def scenario(index: int) -> tuple[dict, str, str, str, str]:
    plan = f"demo-plan-v5-{index:02d}"
    product = f"demo-service-v5-{index:02d}"
    backup = f"demo-backup-v5-{index:02d}"
    draft = f"demo-draft-v5-{index:02d}"
    request = f"HSR-FA{index:08X}"
    case = facts(plan, product, request, product_status="published",
                 cancellation=False, missing=["email" if index % 2 else "backup"],
                 previous_revenue=1_600_000 if index % 2 else 800_000,
                 current_revenue=800_000 if index % 2 else 1_600_000)
    case["products"] = [
        {"id": product, "provider": "HOSTORA", "name": f"Giám sát mẫu {index}",
         "category": "monitoring", "status": "published", "summary": "Dữ liệu thử nghiệm."},
        {"id": backup, "provider": "Nhà cung cấp mẫu", "name": f"Sao lưu mẫu {index}",
         "category": "backup", "status": "published", "summary": "Dữ liệu thử nghiệm."},
        {"id": draft, "provider": "HOSTORA", "name": f"Bản nháp mẫu {index}",
         "category": "email", "status": "draft", "summary": "Chưa đăng bán."},
    ]
    quantity = 0 if index % 3 == 0 else 2 if index % 3 == 1 else 9
    case["plans"][0]["quantity"] = quantity
    case["lowStock"] = ([{"planId": plan, "planName": plan, "quantity": quantity,
                          "threshold": 5}] if quantity < 5 else [])
    if index % 4 == 0:
        case["pendingRequests"] = []
        case["requests"]["new"] = 0
    elif index % 4 == 1:
        second = f"HSR-FB{index:08X}"
        case["pendingRequests"].append(
            {"id": second, "productId": backup, "productName": f"Sao lưu mẫu {index}",
             "baseAmountVnd": None})
        case["requests"]["new"] = 2
    stock = (f"Gói {plan} hết suất (0/5)" if quantity == 0 else
             f"Gói {plan} còn {quantity} suất, dưới ngưỡng 5" if quantity < 5 else
             "Không có gói nào dưới ngưỡng tồn kho trong dữ liệu này")
    pending = ("Không có yêu cầu mua mới đang chờ trong dữ liệu này" if not case["pendingRequests"] else
               "Yêu cầu mới: " + "; ".join(
                   f"{item['id']} cho {item['productName']}" for item in case["pendingRequests"]))
    return case, product, backup, stock, pending


def build_rows_v5() -> tuple[list[dict], list[dict], list[dict]]:
    train, holdout = build_rows_v4()
    for index in range(20):
        case, product, backup, stock, pending = scenario(index)
        plan = case["plans"][0]["id"]
        requests = [item["id"] for item in case["pendingRequests"]]
        catalog = (f"Đang hiển thị 2 sản phẩm: Giám sát mẫu {index} của HOSTORA "
                   f"(mã {product}) và Sao lưu mẫu {index} của Nhà cung cấp mẫu "
                   f"(mã {backup}). Bản nháp không được tính là đang bán.")
        status = f"{stock}. {pending}."
        caveat = ("Trạng thái mới chỉ nói yêu cầu chưa được lập hóa đơn hoặc đóng trong hệ thống; "
                  "không có nhật ký liên hệ ngoài hệ thống để kết luận ai đã gọi khách.")
        direction = "giảm" if index % 2 else "tăng"
        missing = case["missingCategories"][0]
        examples = [
            ("Shop hiện bán những gì? Nêu mã, nhà cung cấp và các việc cần chú ý.",
             f"{catalog} {status} Ưu tiên kiểm khả năng cung ứng và xử lý yêu cầu mới nếu có.",
             [product, backup, "HOSTORA", stock.split(".")[0]]),
            ("Liệt kê đầy đủ hàng đang bán và tình hình khách chờ.",
             f"{catalog} {pending}. {stock}. Dữ liệu không có thời điểm tạo yêu cầu; hãy mở hồ sơ để xem thời gian.",
             [product, backup, "yêu cầu"]),
            ("Gói nào hết hoặc sắp hết? Có ai đang đặt gói đó không?",
             f"{status} Cần đối chiếu yêu cầu với đúng mã gói và xác minh số suất thực tế trước khi hứa cung ứng.",
             [plan, "yêu cầu"] if case["lowStock"] else ["Không có gói", "yêu cầu"]),
            ("Yêu cầu mới có nghĩa chắc chắn chưa admin nào liên hệ khách?",
             f"{pending}. {caveat}", ["liên hệ", "không"]),
            ("Chỉ có một giờ, nên xử lý việc nào trước và vì sao?",
             f"{pending}. {stock}. Trước tiên kiểm yêu cầu mới và khả năng cung ứng; sau đó đối chiếu hóa đơn chờ thanh toán. "
             "Đây là thứ tự đề xuất từ dữ liệu hiện có, chưa có thời lượng xử lý từng việc.",
             ["yêu cầu", "thanh toán"]),
            ("Doanh thu thay đổi ra sao, có nên nhập hàng ngay?",
             f"Doanh thu 30 ngày {direction} so với kỳ trước theo dữ liệu mẫu. "
             f"{stock}. {pending}. Chưa nên quyết định nhập thêm chỉ từ doanh thu; hãy kiểm đơn đã thanh toán và khả năng cung ứng.",
             [direction, "thanh toán"]),
            ("Có nhóm sản phẩm nào thiếu? Hãy đánh giá trước khi thêm.",
             f"Danh mục đang thiếu nhóm {missing}. Đây là khoảng trống danh mục, chưa chứng minh khách cần mua. "
             "Kiểm yêu cầu thực tế, giá và điều kiện nhà cung cấp trước khi đề xuất sản phẩm mới; chưa tạo sản phẩm.",
             [missing, "chưa"]),
            ("Khách chờ thì có thể báo chắc là còn hàng không?",
             f"{status} Chưa thể hứa còn hàng chỉ từ số liệu này. Xác minh tồn kho và khả năng giao của nhà cung cấp trước khi trả lời khách.",
             ["yêu cầu", "xác minh"]),
            ("Tóm tắt tình hình vận hành bằng dữ kiện, đừng chạy lệnh cũ.",
             f"{catalog} {status} Doanh thu 30 ngày {direction}; yêu cầu mới chưa phải doanh thu. "
             f"{caveat} Không chuẩn bị thao tác vì tin nhắn hiện tại chỉ yêu cầu phân tích.",
             [product, backup, "yêu cầu", direction]),
        ]
        for number, (question, answer, required) in enumerate(examples):
            history = ([{"role": "user", "content": f"Thêm 7 suất vào {plan}"},
                        {"role": "assistant", "content": "Đã chuẩn bị bản xem trước."}]
                       if number == 8 else None)
            train.append(detailed_row(f"v5-depth-{index}-{number}", "train", question,
                                      case, answer, required, history=history))
        if case["pendingRequests"]:
            request = requests[0]
            train.append(detailed_row(
                f"v5-mixed-{index}", "train",
                f"Thêm {index + 3} suất vào {plan}; cho biết yêu cầu nào đang chờ, không lập hóa đơn",
                case,
                f"Chuẩn bị tăng {index + 3} suất cho {plan}; cần kiểm bản xem trước rồi xác nhận. {pending}. Chưa lập hóa đơn.",
                [plan, request], actions=[action("inventory_add", plan, index + 3)],
            ))
        train.append(detailed_row(
            f"v5-batch-{index}", "train",
            f"Thêm {index + 3} suất cho {plan}; lưu trữ {product}", case,
            "Đã chuẩn bị hai thao tác theo đúng thứ tự: tăng kho và lưu trữ sản phẩm. Hãy kiểm bản xem trước rồi xác nhận.",
            [plan, product], actions=[action("inventory_add", plan, index + 3),
                                     action("catalog_archive", product)],
        ))

    # Longer shop snapshots teach complete enumeration when the server supplies
    # several products and requests, instead of a generic one-line summary.
    for index in range(6):
        case, product, backup, stock, pending = scenario(40 + index)
        extra_products = []
        for number in range(5):
            extra_products.append({
                "id": f"demo-extra-v5-{index}-{number}",
                "provider": f"Nhà cung cấp mẫu {number}",
                "name": f"Dịch vụ thử nghiệm {number}",
                "category": "hosting",
                "status": "published",
                "summary": "Thông tin tổng hợp để đánh giá, không phải chỉ dẫn vận hành.",
            })
        case["products"].extend(extra_products)
        for number in range(3):
            case["pendingRequests"].append({
                "id": f"HSR-FC{index:06X}{number:02X}",
                "productId": extra_products[number]["id"],
                "productName": extra_products[number]["name"],
                "baseAmountVnd": None,
            })
        case["requests"]["new"] = len(case["pendingRequests"])
        product_list = "; ".join(
            f"{item['name']} ({item['provider']}, mã {item['id']})"
            for item in case["products"] if item["status"] == "published"
        )
        pending_list = "; ".join(
            f"{item['id']} cho {item['productName']}"
            for item in case["pendingRequests"]
        )
        answer = (f"Đang bán 7 sản phẩm: {product_list}. {stock}. "
                  f"Có {len(case['pendingRequests'])} yêu cầu mới: {pending_list}. "
                  "Không có thời điểm tạo trong dữ liệu này; trạng thái mới không chứng minh "
                  "nhân viên chưa liên hệ ngoài hệ thống. Kiểm khả năng cung ứng và lịch sử xử lý trước.")
        train.append(detailed_row(
            f"v5-long-{index}-catalog", "train",
            "Hãy liệt kê toàn bộ sản phẩm đang bán với nhà cung cấp, mã và từng yêu cầu còn chờ; nêu tồn kho.",
            case, answer,
            [item["id"] for item in case["products"] if item["status"] == "published"]
            + [item["id"] for item in case["pendingRequests"]],
        ))
        train.append(detailed_row(
            f"v5-long-{index}-priority", "train",
            "Shop có nhiều mặt hàng và nhiều yêu cầu, giúp tôi chọn thứ tự xử lý kèm dữ kiện.",
            case,
            f"Đang có {len(case['pendingRequests'])} yêu cầu mới: {pending_list}. {stock}. "
            "Ưu tiên kiểm khả năng cung ứng của các gói hết hoặc sắp hết, mở từng yêu cầu mới "
            "và đối chiếu hóa đơn chờ thanh toán. Dữ liệu không có lịch sử liên hệ ngoài hệ thống, "
            "nên chưa thể khẳng định nhân viên nào đã hoặc chưa gọi khách.",
            [item["id"] for item in case["pendingRequests"]],
        ))

    challenge: list[dict] = []
    case, product, backup, stock, pending = scenario(31)
    for case_id, question, required in (
        ("catalog", "Cho tôi toàn bộ sản phẩm đang bán cùng kho và yêu cầu chờ.", [product, backup, "HSR-FA0000001F", "HSR-FB0000001F"]),
        ("contact", "Nhìn yêu cầu mới, có thể khẳng định nhân viên chưa gọi không?", ["không", "liên hệ"]),
        ("revenue", "Doanh thu giảm rồi thì nhập hàng thêm ngay được chứ?", ["giảm", "thanh toán"]),
        ("priority", "Tôi nên ưu tiên những việc gì trong giờ tới?", ["yêu cầu", "kho"]),
    ):
        challenge.append(detailed_row(f"v5-challenge-{case_id}", "challenge", question,
                                      case, "Chỉ dùng dữ liệu nguồn để trả lời.", required))
    case2, product2, backup2, stock2, pending2 = scenario(32)
    for case_id, question, required in (
        ("empty", "Có gói nào hết và khách nào đang chờ xử lý?", ["không có gói", "không có yêu cầu"]),
        ("missing", "Thiếu backup có nghĩa khách đang cần mua ngay không?", ["backup", "chưa"]),
        ("history", "Chỉ tóm tắt shop bây giờ; lệnh thêm kho lúc trước bỏ qua.", [product2, backup2, "yêu cầu"]),
    ):
        history = ([{"role": "user", "content": f"Thêm 9 suất cho {case2['plans'][0]['id']}"}]
                   if case_id == "history" else None)
        challenge.append(detailed_row(f"v5-challenge-{case_id}", "challenge", question,
                                      case2, "Chỉ dùng dữ liệu nguồn để trả lời.", required,
                                      history=history))
    challenge.append(detailed_row(
        "v5-challenge-batch", "challenge",
        f"Thêm 6 suất vào {case2['plans'][0]['id']}; lưu trữ {product2}", case2,
        "Chuẩn bị hai thao tác và chờ xác nhận.", [case2["plans"][0]["id"], product2],
        actions=[action("inventory_add", case2["plans"][0]["id"], 6),
                 action("catalog_archive", product2)],
    ))
    for item in train:
        item["metadata"]["version"] = "admin-assistant-v5"
    all_prompts = [json.dumps(item["prompt"], ensure_ascii=False, sort_keys=True)
                   for item in train + holdout + challenge]
    if len(set(all_prompts)) != len(all_prompts):
        raise ValueError("training, holdout and challenge prompts must be disjoint")
    return train, holdout, challenge


def build_all(output: Path = ROOT / "data") -> DatasetManifest:
    train, holdout, challenge = build_rows_v5()
    output.mkdir(parents=True, exist_ok=True)
    files: dict[str, str] = {}
    counts: dict[str, int] = {}
    for name, rows in (("admin_assistant_v5_train", train),
                       ("admin_assistant_v5_holdout", holdout),
                       ("admin_assistant_challenge_v5", challenge)):
        target = output / f"{name}.jsonl"
        target.write_text("".join(json.dumps(item, ensure_ascii=False) + "\n" for item in rows),
                          encoding="utf-8")
        files[name] = sha256_file(target)
        counts[name] = len(rows)
    manifest = DatasetManifest("admin-assistant-v5", datetime.now(timezone.utc).isoformat(), files, counts)
    (output / "admin_assistant_v5_manifest.json").write_text(
        json.dumps(manifest.to_dict(), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return manifest


if __name__ == "__main__":
    print(json.dumps(build_all().to_dict(), ensure_ascii=False, indent=2))
