//! Source-mode compatibility checks for the published alpha.2 interpreter.
use super::*;

fn request(source: &str) -> String {
    json!({"entry": "main.srp", "files": {"main.srp": source}}).to_string()
}

fn decode(response: String) -> Value {
    serde_json::from_str(&response).unwrap()
}

#[test]
fn tiny_numeric_examples_have_exact_output_in_run_only() {
    for (source, stdout) in [
        (
            include_str!("../tests/fixtures/v008_alpha2/tiny_sampled_area.srp"),
            include_str!("../tests/fixtures/v008_alpha2/tiny_sampled_area.stdout"),
        ),
        (
            include_str!("../tests/fixtures/v008_alpha2/tiny_quantiles.srp"),
            include_str!("../tests/fixtures/v008_alpha2/tiny_quantiles.stdout"),
        ),
    ] {
        let input = request(source);
        for response in [verify_request(&input), check_request(&input)] {
            let result = decode(response);
            assert_eq!(result["ok"], true, "{result}");
            assert_eq!(result["stdout"], "");
            assert_eq!(result["stderr"], "");
        }
        let result = decode(execute_request(&input));
        assert_eq!(result["ok"], true, "{result}");
        assert_eq!(result["stdout"], stdout, "{result}");
        assert_eq!(result["stderr"], "");
    }
}

#[test]
fn type_complexity_points_to_the_nominal_annotation_without_output() {
    let source = concat!(
        "// कसौटी\nrecord Payload { full: array<integer, 31> }\n",
        "print(0); eprint(0);\nbind value: array<record Payload, 1986> = 0;\n"
    );
    let input = request(source);
    for response in [verify_request(&input), execute_request(&input)] {
        let result = decode(response);
        assert_eq!(result["ok"], false, "{result}");
        assert_eq!(result["stdout"], "");
        assert_eq!(result["stderr"], "");
        let diagnostic = &result["diagnostic"];
        assert_eq!(diagnostic["code"], "E0047", "{result}");
        assert_eq!(diagnostic["primary"]["path"], "main.srp", "{result}");
        let span = &diagnostic["primary"]["span"];
        let start = span[0].as_u64().unwrap() as usize;
        let end = span[1].as_u64().unwrap() as usize;
        assert_eq!(&source[start..end], "array<record Payload, 1986>");
    }
}
