//! Browser bridge coverage for the published v0.0.7-alpha.5 interpreter.
use super::*;

fn request(files: BTreeMap<&str, &str>) -> String {
    json!({"entry": "main.srp", "files": files}).to_string()
}

fn decode(reply: String) -> Value {
    serde_json::from_str(&reply).expect("the real bridge returns JSON")
}

fn assert_silent(reply: &Value) {
    assert_eq!(reply["stdout"], "", "{reply}");
    assert_eq!(reply["stderr"], "", "{reply}");
}

fn assert_fixture(files: BTreeMap<&str, &str>, expected: &str) {
    let payload = request(files);
    for reply in [verify_request(&payload), check_request(&payload)] {
        let result = decode(reply);
        assert_eq!(result["ok"], true, "{result}");
        assert_silent(&result);
    }
    for _ in 0..2 {
        let result = decode(execute_request(&payload));
        assert_eq!(result["ok"], true, "{result}");
        assert_eq!(result["stdout"], expected, "{result}");
        assert_eq!(result["stderr"], "", "{result}");
    }
}

macro_rules! fixture_test {
    ($name:ident, $file:literal) => {
        #[test]
        fn $name() {
            assert_fixture(
                BTreeMap::from([("main.srp", include_str!(concat!("../tests/fixtures/v007_alpha5/", $file, ".srp")))]),
                include_str!(concat!("../tests/fixtures/v007_alpha5/", $file, ".stdout")),
            );
        }
    };
}

fixture_test!(published_tensor_training, "tensor_learning");
fixture_test!(tensor_view_retains_snapshot_after_reassignment, "tensor_views");
fixture_test!(wide_integer_boundaries_are_not_rounded, "fixed_width");
fixture_test!(scalar_graph_reuses_current_inputs, "scalar_gradient");

#[test]
fn tensor_types_cross_virtual_module_boundaries() {
    assert_fixture(
        BTreeMap::from([
            ("main.srp", include_str!("../tests/fixtures/v007_alpha5/tensor_import_main.srp")),
            ("lib/tensors.srp", include_str!("../tests/fixtures/v007_alpha5/lib/tensors.srp")),
        ]),
        include_str!("../tests/fixtures/v007_alpha5/tensor_import_main.stdout"),
    );
}

fn assert_failure(reply: String, code: &str) {
    let result = decode(reply);
    assert_eq!(result["ok"], false, "{result}");
    assert_eq!(result["diagnostic"]["code"], code, "{result}");
    assert_silent(&result);
}

#[test]
fn static_tensor_shape_errors_fail_in_all_modes() {
    for source in [
        "bind data: tensor<float, 2, 2> = [[1.0], [2.0]];",
        "bind data: tensor<float, 300, 300> = [];",
        "bind data: tensor<float, 0, 65537> = [];",
    ] {
        let payload = request(BTreeMap::from([("main.srp", source)]));
        for reply in [verify_request(&payload), check_request(&payload), execute_request(&payload)] {
            assert_failure(reply, "E0088");
        }
    }
}

#[test]
fn runtime_tensor_index_errors_discard_both_streams() {
    for index in ["2", "-1"] {
        let source = format!("bind data: tensor<float, 2> = [1.0, 2.0]; print(1); eprint(2); print(data[{index}]);");
        let payload = request(BTreeMap::from([("main.srp", source.as_str())]));
        assert_failure(check_request(&payload), "E0089");
        assert_failure(execute_request(&payload), "E0089");
    }
}

#[test]
fn wide_integer_overflow_preserves_atomic_output_and_recovers() {
    let source = r#"print("before"); eprint("pending");
        bind maximum = to_u128(bigint("340282366920938463463374607431768211455"));
        print(maximum + to_u128(1));"#;
    let payload = request(BTreeMap::from([("main.srp", source)]));
    assert_failure(check_request(&payload), "E0091");
    assert_failure(execute_request(&payload), "E0091");
    assert_fixture(BTreeMap::from([("main.srp", "print(to_u128(42));")]), "42\n");
}

#[test]
fn invalid_gradient_expression_is_not_executed() {
    let source = "bind x = 2.0; print(value_grad(x + x, x * x));";
    let payload = request(BTreeMap::from([("main.srp", source)]));
    for reply in [verify_request(&payload), check_request(&payload), execute_request(&payload)] {
        assert_failure(reply, "E0090");
    }
}
