//! Browser regression tests for the pinned compiler's Option-returning lookups.
use super::*;

fn payload(files: BTreeMap<&str, &str>) -> String {
    json!({"entry": "main.srp", "files": files}).to_string()
}

fn decode(raw: String) -> Value {
    serde_json::from_str(&raw).expect("valid bridge JSON")
}

fn silent(value: &Value) {
    assert_eq!(value["stdout"], "", "{value}");
    assert_eq!(value["stderr"], "", "{value}");
}

fn success(files: BTreeMap<&str, &str>, expected: &str) {
    let request = payload(files);
    for raw in [verify_request(&request), check_request(&request)] {
        let result = decode(raw);
        assert_eq!(result["ok"], true, "{result}");
        silent(&result);
    }
    for _ in 0..2 {
        let result = decode(execute_request(&request));
        assert_eq!(result["ok"], true, "{result}");
        assert_eq!(result["stdout"], expected, "{result}");
        assert_eq!(result["stderr"], "", "{result}");
    }
}

#[test]
fn collection_lookup_some_and_none() {
    success(BTreeMap::from([("main.srp", include_str!("../tests/fixtures/v008_alpha1/lookup.srp"))]),
        include_str!("../tests/fixtures/v008_alpha1/lookup.stdout"));
}

#[test]
fn generic_map_key_types() {
    success(BTreeMap::from([("main.srp", include_str!("../tests/fixtures/v008_alpha1/generic.srp"))]),
        include_str!("../tests/fixtures/v008_alpha1/generic.stdout"));
}

#[test]
fn module_option_identity() {
    success(BTreeMap::from([
        ("main.srp", include_str!("../tests/fixtures/v008_alpha1/module.srp")),
        ("lookup.srp", include_str!("../tests/fixtures/v008_alpha1/lookup_module.srp")),
    ]), include_str!("../tests/fixtures/v008_alpha1/module.stdout"));
}

#[test]
fn empty_negative_valid_and_past_end_indices() {
    for length in 0_i64..=4 {
        let values: Vec<i64> = (0..length).map(|n| n * 7 - 3).collect();
        let elements = if values.is_empty() { "<integer>".to_owned() } else {
            values.iter().map(i64::to_string).collect::<Vec<_>>().join(", ")
        };
        for index in -2..=length + 2 {
            let expected = usize::try_from(index).ok().and_then(|i| values.get(i)).map_or_else(
                || "new option<integer>::None()".to_owned(),
                |v| format!("new option<integer>::Some({v})"),
            );
            let source = format!("assert(array_get([array: {elements}], {index}) == {expected}); assert(list_get([list: {elements}], {index}) == {expected});");
            success(BTreeMap::from([("main.srp", source.as_str())]), "");
        }
    }
}

#[test]
fn invalid_lookup_is_atomic_and_does_not_poison_later_requests() {
    for source in [
        "print(1); eprint(2); print(array_get([array: 1], true));",
        r#"print(1); print(list_get([list: 1], "0"));"#,
        r#"print(map_get([map: 1: true], "1"));"#,
        "print(array_get([array: 1]));",
        "print(list_get([list: 1], 0, 2));",
    ] {
        let request = payload(BTreeMap::from([("main.srp", source)]));
        for raw in [verify_request(&request), check_request(&request), execute_request(&request)] {
            let result = decode(raw);
            assert_eq!(result["ok"], false, "{result}");
            silent(&result);
        }
    }
    success(BTreeMap::from([("main.srp", "print(42);")]), "42\n");
}
