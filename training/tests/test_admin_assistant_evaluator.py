from evaluate_admin_assistant import required_term_present


def test_paid_order_count_accepts_natural_vietnamese_label():
    assert required_term_present("3 đơn", "Số đơn đã thanh toán: 3")
    assert required_term_present("7 đơn", "Số lượng đơn: 7 đơn hàng")


def test_paid_order_count_rejects_a_different_count():
    assert not required_term_present("3 đơn", "Số đơn đã thanh toán: 13")
    assert not required_term_present("3 đơn", "Có 13 đơn hàng")


def test_other_grounding_terms_keep_exact_matching():
    assert required_term_present("HOSTORA", "Nhà cung cấp HOSTORA")
    assert not required_term_present("HOSTORA", "Nhà cung cấp mẫu")
