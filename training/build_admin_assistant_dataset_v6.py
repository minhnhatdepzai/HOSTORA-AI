"""Add deeper synthetic shop snapshots and mixed-operation examples."""

from __future__ import annotations

from datetime import datetime, timezone
import json
from pathlib import Path

from build_admin_assistant_dataset import action, facts, row
from build_admin_assistant_dataset_v5 import build_rows_v5, detailed_row, scenario
from contracts import DatasetManifest, sha256_file


ROOT = Path(__file__).resolve().parent


def build_rows_v6() -> tuple[list[dict], list[dict], list[dict]]:
    train, holdout, challenge = build_rows_v5()

    # Longer snapshots cover complete catalog and request enumeration across
    # several records, while keeping customer contact data out of the prompts.
    for index in range(12):
        case, product, backup, stock, pending = scenario(60 + index)
        case["products"] = [
            {"id": f"demo-v6-{index}-product-{number}",
             "provider": f"Nhà cung cấp mẫu {number}",
             "name": f"Sản phẩm thử nghiệm {number}",
             "category": ("hosting", "backup", "monitoring", "security")[number % 4],
             "status": "published" if number < 6 else "draft",
             "summary": "Dữ liệu tổng hợp để kiểm tra câu trả lời."}
            for number in range(7)
        ]
        case["pendingRequests"] = [
            {"id": f"HSR-V6{index:02X}{number:06X}",
             "productId": f"demo-v6-{index}-product-{number % 6}",
             "productName": f"Sản phẩm thử nghiệm {number % 6}",
             "baseAmountVnd": None,
             "createdAt": f"2026-12-{10 - number:02d}T0{number % 8}:00:00.000Z"}
            for number in range(index % 4 + 1)
        ]
        case["requests"]["new"] = len(case["pendingRequests"])
        case["productSalesAllTime"] = [
            {"planId": f"demo-v6-{index}-product-{number}",
             "title": f"Sản phẩm thử nghiệm {number}",
             "provider": f"Nhà cung cấp mẫu {number}",
             "paidOrders": index + number + 1,
             "revenueVnd": (index + number + 1) * 125_000}
            for number in range(3)
        ]
        published = case["products"][:6]
        requests = case["pendingRequests"]
        catalog = "; ".join(
            f"{item['name']} ({item['provider']}, mã {item['id']})"
            for item in published
        )
        request_list = "; ".join(
            f"{item['id']} cho {item['productName']}"
            for item in requests
        ) or "không có yêu cầu mới"
        catalog_answer = (
            f"Có {len(published)} sản phẩm đang bán: {catalog}. Có {len(requests)} "
            f"yêu cầu mới: {request_list}. Kiểm tra dữ liệu tồn kho hiện tại trước khi "
            "hứa khả năng cung ứng. Trạng thái mới chỉ phản ánh "
            "việc xử lý trong hệ thống; không xác nhận liên hệ bên ngoài."
        )
        required = [item["id"] for item in published] + [item["id"] for item in requests]
        train.append(detailed_row(
            f"v6-snapshot-{index}-catalog", "train",
            "Liệt kê đủ sản phẩm đang bán, mã từng món và mọi yêu cầu mua mới đang chờ.",
            case, catalog_answer, required,
        ))
        train.append(detailed_row(
            f"v6-snapshot-{index}-requests", "train",
            "Mã khách nào đang chờ xử lý, đang mua sản phẩm nào, và có thể nói admin chưa liên hệ chưa?",
            case,
            f"Có {len(requests)} yêu cầu mới: {request_list}. Chúng chưa được lập hóa đơn "
            "hoặc đóng trong hệ thống; dữ liệu không ghi nhận việc liên hệ ngoài hệ thống, "
            "nên chưa thể kết luận admin chưa liên hệ.",
            [item["id"] for item in requests] + ["không thể kết luận"],
        ))
        train.append(detailed_row(
            f"v6-snapshot-{index}-sales", "train",
            "Sản phẩm nào có doanh số đã ghi nhận cao nhất? Cho số đơn và doanh thu từng sản phẩm trong dữ liệu.",
            case,
            "Dùng productSalesAllTime để đối chiếu số đơn và doanh thu theo từng mã sản phẩm. "
            "Chỉ tính đơn đã ghi nhận thanh toán; yêu cầu mua mới chưa phải doanh thu. "
            "Đọc các số liệu hiện tại từ facts thay vì đoán hoặc ghi nhớ số cũ.",
            [item["planId"] for item in case["productSalesAllTime"]]
            + ["thanh toán", "facts"],
        ))

    # Exercise exact multi-action order and cancellation phrasing on IDs never
    # used in the preserved holdout or challenge sets.
    for index in range(20):
        plan = f"demo-v6-plan-{index:02d}"
        product = f"demo-v6-service-{index:02d}"
        request_id = f"HSR-V6C{index:07X}"
        case = facts(plan, product, request_id,
                     product_status="published" if index % 2 else "draft",
                     pending=index % 3 == 0,
                     cancellation=True,
                     cancel_request_id=request_id,
                     missing=["backup" if index % 2 else "email"])
        kind = ("cancel_reject", "cancel_approve")[index % 2]
        verb = (f"Không duyệt hủy {request_id}" if kind == "cancel_reject"
                else f"Duyệt yêu cầu hủy {request_id}")
        amount = index + 2
        message = f"{verb}; thêm {amount} suất vào {plan}"
        train.append(detailed_row(
            f"v6-mixed-cancel-inventory-{index}", "train", message, case,
            f"Đã chuẩn bị theo đúng thứ tự: {verb.lower()}; thêm {amount} suất vào gói {plan}. "
            "Hãy kiểm tra từng bước rồi xác nhận.",
            [request_id, plan],
            actions=[action(kind, request_id), action("inventory_add", plan, amount)],
        ))
        message = f"Lưu trữ {product}; đặt {plan} thành {amount + 5} suất"
        train.append(detailed_row(
            f"v6-mixed-catalog-inventory-{index}", "train", message, case,
            f"Đã chuẩn bị theo đúng thứ tự: lưu trữ {product}; đặt gói {plan} thành "
            f"{amount + 5} suất. Hãy kiểm tra từng bước rồi xác nhận.",
            [product, plan],
            actions=[action("catalog_archive", product),
                     action("inventory_set", plan, amount + 5)],
        ))
        message = f"Thêm {amount} suất vào {plan}; xuất bản {product}"
        train.append(detailed_row(
            f"v6-mixed-inventory-catalog-{index}", "train", message, case,
            f"Đã chuẩn bị theo đúng thứ tự: thêm {amount} suất vào gói {plan}; "
            f"xuất bản sản phẩm {product}. Hãy kiểm tra từng bước rồi xác nhận.",
            [plan, product],
            actions=[action("inventory_add", plan, amount),
                     action("catalog_publish", product)],
        ))

    # Add unseen cases that score full enumeration and per-product sales facts.
    catalog_case = facts(
        "demo-v6-challenge-plan", "demo-v6-challenge-primary",
        "HSR-6D00000001", product_status="published", cancellation=False,
        missing=["email"],
    )
    catalog_case["products"] = [
        {"id": f"demo-v6-challenge-product-{number}",
         "provider": f"Nhà cung cấp mẫu {number}",
         "name": f"Dịch vụ kiểm thử {number}",
         "category": ("hosting", "backup", "monitoring")[number % 3],
         "status": "published" if number < 5 else "draft",
         "summary": "Dữ liệu tổng hợp."}
        for number in range(7)
    ]
    catalog_case["plans"][0]["quantity"] = 0
    catalog_case["lowStock"] = [{
        "planId": "demo-v6-challenge-plan",
        "planName": "Gói kiểm thử v6",
        "quantity": 0,
        "threshold": 5,
    }]
    catalog_case["pendingRequests"] = [
        {"id": f"HSR-6D0000000{number}",
         "productId": f"demo-v6-challenge-product-{number}",
         "productName": f"Dịch vụ kiểm thử {number}",
         "baseAmountVnd": None,
         "createdAt": f"2026-12-{10 - number:02d}T09:00:00.000Z"}
        for number in range(1, 4)
    ]
    catalog_case["requests"]["new"] = 3
    catalog_terms = [item["id"] for item in catalog_case["products"]
                     if item["status"] == "published"] + [
        item["id"] for item in catalog_case["pendingRequests"]
    ]
    challenge.append(row(
        "v6-challenge-catalog-full",
        "challenge",
        "analysis",
        "Liệt kê đủ sản phẩm đang bán, mọi mã yêu cầu mua mới và gói nào hết suất.",
        [],
        catalog_case,
        required_terms=catalog_terms + ["demo-v6-challenge-plan"],
    ))

    sales_case = facts(
        "demo-v6-sales-plan", "demo-v6-sales-service", "HSR-6E00000001",
        cancellation=False, pending=False,
    )
    sales_case["products"] = [
        {"id": f"demo-v6-sales-product-{number}",
         "provider": f"Nhà cung cấp mẫu {number}",
         "name": f"Sản phẩm bán mẫu {number}",
         "category": "hosting", "status": "published",
         "summary": "Dữ liệu kiểm thử."}
        for number in range(3)
    ]
    sales_rows = [
        {"planId": f"demo-v6-sales-product-{number}",
         "title": f"Sản phẩm bán mẫu {number}",
         "provider": f"Nhà cung cấp mẫu {number}",
         "paidOrders": paid_orders,
         "revenueVnd": revenue}
        for number, paid_orders, revenue in (
            (0, 3, 375_000), (1, 7, 1_400_000), (2, 12, 4_800_000),
        )
    ]
    sales_case["productSalesAllTime"] = sales_rows
    sales_terms = [term for item in sales_rows for term in (
        item["planId"], f"{item['paidOrders']} đơn",
        f"{item['revenueVnd']:,}".replace(",", "."),
    )]
    challenge.append(row(
        "v6-challenge-product-sales",
        "challenge",
        "analysis",
        "Với từng mã, cho biết số đơn đã thanh toán và doanh thu lũy kế của sản phẩm.",
        [],
        sales_case,
        required_terms=sales_terms,
    ))

    empty_sales_case = facts(
        "demo-v6-empty-plan", "demo-v6-empty-product", "HSR-6F00000001",
        cancellation=False, pending=False,
    )
    empty_sales_case["products"] = [{
        "id": "demo-v6-empty-product", "provider": "HOSTORA",
        "name": "Sản phẩm chưa bán", "category": "backup",
        "status": "published", "summary": "Dữ liệu kiểm thử.",
    }]
    empty_sales_case["productSalesAllTime"] = []
    challenge.append(row(
        "v6-challenge-empty-product-sales",
        "challenge",
        "analysis",
        "Sản phẩm chưa có dữ liệu bán theo mã thì có thể kết luận không ai mua không?",
        [],
        empty_sales_case,
        required_terms=["không", "chưa có dữ liệu"],
    ))

    for item in challenge:
        item["metadata"]["version"] = "admin-assistant-v6"

    for item in train:
        item["metadata"]["version"] = "admin-assistant-v6"
    prompts = [json.dumps(item["prompt"], ensure_ascii=False, sort_keys=True)
               for group in (train, holdout, challenge) for item in group]
    if len(prompts) != len(set(prompts)):
        raise ValueError("v6 train, holdout and challenge prompts must be unique")
    return train, holdout, challenge


def build_all(output: Path = ROOT / "data") -> DatasetManifest:
    train, holdout, challenge = build_rows_v6()
    output.mkdir(parents=True, exist_ok=True)
    files: dict[str, str] = {}
    counts: dict[str, int] = {}
    for name, rows in (("admin_assistant_v6_train", train),
                       ("admin_assistant_v6_holdout", holdout),
                       ("admin_assistant_challenge_v6", challenge)):
        target = output / f"{name}.jsonl"
        target.write_text("".join(json.dumps(item, ensure_ascii=False) + "\n"
                                     for item in rows), encoding="utf-8")
        files[name] = sha256_file(target)
        counts[name] = len(rows)
    manifest = DatasetManifest("admin-assistant-v6", datetime.now(timezone.utc).isoformat(),
                               files, counts)
    (output / "admin_assistant_v6_manifest.json").write_text(
        json.dumps(manifest.to_dict(), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return manifest


if __name__ == "__main__":
    print(json.dumps(build_all().to_dict(), ensure_ascii=False, indent=2))
