import { validPath } from './workspace';
import { completionContext } from './editor-lexical-context';

export type CompletionHint = {
  label: string;
  insertText: string;
  detail: string;
  kind: 'snippet' | 'file';
  replaceLength: number;
};

// Static, release-verified syntax only. These are NOT inferred user symbols,
// type-checking results or compiler-backed semantic completions.
const SNIPPETS: ReadonlyArray<Omit<CompletionHint, 'replaceLength'>> = [
  { label: 'bind', insertText: 'bind ${1:value} = ${2:0};', detail: 'Declare an immutable binding', kind: 'snippet' },
  { label: 'var', insertText: 'var ${1:counter} = ${2:0};', detail: 'Declare a mutable binding', kind: 'snippet' },
  { label: 'if', insertText: 'if ${1:true} {\n  $0\n}', detail: 'Conditional block', kind: 'snippet' },
  { label: 'assert', insertText: 'assert(${1:true}, "${2:reason}");', detail: 'Check a Boolean condition with an optional literal message', kind: 'snippet' },
  { label: 'while', insertText: 'while ${1:true} {\n  $0\n}', detail: 'Conditional loop (subject to interpreter work budget)', kind: 'snippet' },
  { label: 'repeat', insertText: 'repeat ${1:5} as ${2:index} {\n  $0\n}', detail: 'Counted loop', kind: 'snippet' },
  { label: 'funcra', insertText: 'funcra ${1:identity}(${2:value}: integer) -> integer {\n  return ${2:value};\n}', detail: 'Typed function declaration', kind: 'snippet' },
  { label: 'pure funcra', insertText: 'pure funcra ${1:identity}(${2:value}: integer) -> integer {\n  return ${2:value};\n}', detail: 'Pure typed function declaration', kind: 'snippet' },
  {"label":"funcra generic","insertText":"pure funcra ${1:identity}<${2:T}>(${3:value}: ${2:T}) -> ${2:T} {\n  return ${3:value};\n}","detail":"Generic identity function (v0.0.7-alpha.3)","kind":"snippet"},
  {"label":"funcra numeric","insertText":"pure funcra ${1:square}<${2:T}: Numeric>(${3:value}: ${2:T}) -> ${2:T} {\n  return ${3:value} * ${3:value};\n}","detail":"Numeric-constrained generic function (v0.0.7-alpha.3)","kind":"snippet"},
  {"label":"raw string","insertText":"r\"${1:text}\"","detail":"Raw literal without escape decoding (v0.0.7-alpha.3)","kind":"snippet"},
  {"label":"multiline string","insertText":"\"\"\"${1:first}\n${2:second}\"\"\"","detail":"Verbatim multiline literal (v0.0.7-alpha.3)","kind":"snippet"},
  { label: 'import', insertText: 'import "${1:lib/math.srp}" as ${2:math};', detail: 'Import another local .srp source', kind: 'snippet' },
  { label: 'input', insertText: 'input("${1:Name? }")', detail: 'Typed prompt from pre-supplied stdin (opt-in)', kind: 'snippet' },
  { label: 'input_integer', insertText: 'input_integer("${1:Integer? }")', detail: 'Prompt for a signed integer (opt-in)', kind: 'snippet' },
  { label: 'input_boolean', insertText: 'input_boolean("${1:true/false? }")', detail: 'Prompt for lowercase true or false (alpha.17, opt-in)', kind: 'snippet' },
  { label: 'input_float', insertText: 'input_float("${1:Float? }")', detail: 'Prompt for a finite binary64 value (opt-in)', kind: 'snippet' },
  { label: 'input_bigint', insertText: 'input_bigint("${1:BigInt? }")', detail: 'Prompt for a bounded exact BigInt (opt-in)', kind: 'snippet' },
  { label: 'input_decimal', insertText: 'input_decimal("${1:Decimal? }")', detail: 'Prompt for an exact decimal (alpha.11, opt-in)', kind: 'snippet' },
  { label: 'read_line', insertText: 'read_line()', detail: 'Read one line of explicitly supplied stdin', kind: 'snippet' },
  { label: 'read_line_or', insertText: 'read_line_or("${1:Guest}")', detail: 'Read or default at EOF (alpha.10)', kind: 'snippet' },
  { label: 'try_read_line', insertText: 'try_read_line()', detail: 'Return (has_line, text): empty line differs from EOF', kind: 'snippet' },
  { label: 'array literal', insertText: '[array: ${1:10}, ${2:20}]', detail: 'Immutable fixed-size array literal (alpha.10)', kind: 'snippet' },
  { label: 'array type', insertText: 'array<${1:integer}, ${2:2}>', detail: 'Fixed-size array type annotation (alpha.10)', kind: 'snippet' },
  { label: 'array_len', insertText: 'array_len(${1:values})', detail: 'Length of a fixed array (alpha.17)', kind: 'snippet' },
  { label: 'array_get_or', insertText: 'array_get_or(${1:values}, ${2:index}, ${3:fallback})', detail: 'Return a fixed-array value or same-typed fallback (alpha.17)', kind: 'snippet' },
  { label: 'array_get', insertText: 'array_get(${1:values}, ${2:index})', detail: 'Return a typed Option: Some when present, None when absent (v0.0.8-alpha.1)', kind: 'snippet' },
  { label: 'array_set', insertText: 'array_set(${1:values}, ${2:index}, ${3:replacement})', detail: 'Return a new immutable fixed-array snapshot (alpha.18)', kind: 'snippet' },
  { label: 'array_concat', insertText: 'array_concat(${1:left}, ${2:right})', detail: 'Join same-typed fixed arrays; inferred result length (v0.0.7-alpha.1)', kind: 'snippet' },
  { label: 'tuple', insertText: 'tuple<${1:integer}, ${2:string}>', detail: 'Structural tuple type annotation', kind: 'snippet' },
  { label: 'text_trim', insertText: 'text_trim(${1:text})', detail: 'Remove surrounding Unicode whitespace', kind: 'snippet' },
  { label: 'text_replace', insertText: 'text_replace(${1:text}, ${2:pattern}, ${3:replacement})', detail: 'Replace literal text matches', kind: 'snippet' },
  { label: 'text_to_integer', insertText: 'text_to_integer(${1:text})', detail: 'Parse checked i64 decimal', kind: 'snippet' },
  { label: 'text_to_float', insertText: 'text_to_float(${1:text})', detail: 'Parse finite binary64 decimal', kind: 'snippet' },
  { label: 'integer_to_text', insertText: 'integer_to_text(${1:value})', detail: 'Format an integer as text', kind: 'snippet' },
  { label: "decimal literal", insertText: "${1:0.1}d", detail: "Exact base-ten source literal (alpha.20; no implicit float mixing)", kind: 'snippet' },
  { label: "decimal", insertText: "decimal(\"${1:199.99}\")", detail: "Parse exact base-10 decimal (alpha.11)", kind: 'snippet' },
  { label: "decimal_from_integer", insertText: "decimal_from_integer(${1:value})", detail: "Exact integer to decimal", kind: 'snippet' },
  { label: "decimal_to_integer", insertText: "decimal_to_integer(${1:value})", detail: "Checked whole decimal to integer", kind: 'snippet' },
  { label: "decimal_to_text", insertText: "decimal_to_text(${1:value})", detail: "Canonical decimal text", kind: 'snippet' },
  { label: "decimal_abs", insertText: "decimal_abs(${1:value})", detail: "Absolute decimal", kind: 'snippet' },
  { label: "decimal_round", insertText: "decimal_round(${1:value}, ${2:2}, \"${3:half_even}\")", detail: "Round explicitly to a maximum scale", kind: 'snippet' },
  { label: "decimal_format", insertText: "decimal_format(${1:value}, ${2:2}, \"${3:half_even}\")", detail: "Format exactly N places", kind: 'snippet' },
  { label: "decimal_div_rounded", insertText: "decimal_div_rounded(${1:a}, ${2:b}, ${3:2}, \"${4:half_even}\")", detail: "Rounded decimal division", kind: 'snippet' },
  // This static syntax is supported by the published compiler alpha.12.
  { label: "record declaration", insertText: "record ${1:Task} {\\n  title: string,\\n  done: boolean,\\n}", detail: "Nominal record fields (alpha.12)", kind: 'snippet' },
  { label: "variant declaration", insertText: "variant ${1:Action} {\\n  Add(string),\\n  Complete(string),\\n}", detail: "Tagged variants (alpha.12)", kind: 'snippet' },
  { label: "new record", insertText: "new ${1:Task} { title: ${2:\"Draft\"}, done: ${3:false} }", detail: "Construct typed record value (alpha.12)", kind: 'snippet' },
  { label: "match on", insertText: "match on ${1:result} {\\n  case Ok(${2:value}) {\\n    $0\\n  }\\n  case Err(${3:message}) {\\n  }\\n}", detail: "Exhaustive tagged match for Result<T,E> (alpha.12)", kind: 'snippet' },
  { label: "destructure tuple", insertText: "bind (${1:first}, ${2:second}) = ${3:pair};", detail: "Destructure tuple binding (alpha.12)", kind: 'snippet' },
  { label: "list literal", insertText: "[list: ${1:1}, ${2:2}]", detail: "Immutable typed list literal (alpha.12)", kind: 'snippet' },
  { label: "list type", insertText: "list<${1:integer}>", detail: "Immutable list type (alpha.12)", kind: 'snippet' },
  { label: "map literal", insertText: "[map: \"${1:a}\": ${2:1}]", detail: "Canonical sorted immutable map (alpha.12)", kind: 'snippet' },
  { label: "map type", insertText: "map<${1:string}, ${2:integer}>", detail: "Typed ordered map (alpha.12)", kind: 'snippet' },
  { label: "option type", insertText: "option<${1:string}>", detail: "Checked optional value type (alpha.12)", kind: 'snippet' },
  { label: "result type", insertText: "result<${1:integer}, ${2:string}>", detail: "Checked Result<T,E> type (alpha.12)", kind: 'snippet' },
  { label: "option Some", insertText: "new option<${1:string}>::Some(${2:\"value\"})", detail: "Construct Option Some (alpha.12)", kind: 'snippet' },
  { label: "option None", insertText: "new option<${1:string}>::None()", detail: "Construct Option None (alpha.12)", kind: 'snippet' },
  { label: "result Ok", insertText: "new result<${1:integer}, ${2:string}>::Ok(${3:42})", detail: "Construct successful Result (alpha.12)", kind: 'snippet' },
  { label: "result Err", insertText: "new result<${1:integer}, ${2:string}>::Err(${3:\"failed\"})", detail: "Construct error Result (alpha.12)", kind: 'snippet' },
  { label: "list_len", insertText: "list_len(${1:items})", detail: "Get typed list length (alpha.12)", kind: 'snippet' },
  { label: 'list_get', insertText: 'list_get(${1:items}, ${2:index})', detail: 'Return a typed Option: Some when present, None when absent (v0.0.8-alpha.1)', kind: 'snippet' },
  { label: "list_push", insertText: "list_push(${1:items}, ${2:value})", detail: "Return a new list with an appended item (alpha.12)", kind: 'snippet' },
  { label: "list_set", insertText: "list_set(${1:items}, ${2:index}, ${3:value})", detail: "Return a list with one element replaced (alpha.12)", kind: 'snippet' },
  { label: "list_remove", insertText: "list_remove(${1:items}, ${2:index})", detail: "Return a list without the selected element (alpha.12)", kind: 'snippet' },
  { label: "map_len", insertText: "map_len(${1:items})", detail: "Get typed map length (alpha.12)", kind: 'snippet' },
  { label: "map_contains", insertText: "map_contains(${1:items}, ${2:key})", detail: "Check a typed map key (alpha.12)", kind: 'snippet' },
  { label: "map_get_or", insertText: "map_get_or(${1:items}, ${2:key}, ${3:fallback})", detail: "Read a key or provide a typed fallback (alpha.12)", kind: 'snippet' },
  { label: 'map_get', insertText: 'map_get(${1:items}, ${2:key})', detail: 'Return a typed Option: Some when present, None when absent (v0.0.8-alpha.1)', kind: 'snippet' },
  { label: "map_set", insertText: "map_set(${1:items}, ${2:key}, ${3:value})", detail: "Return a new map with one updated entry (alpha.12)", kind: 'snippet' },
  { label: "map_remove", insertText: "map_remove(${1:items}, ${2:key})", detail: "Return a new map without the selected key (alpha.12)", kind: 'snippet' },
  { label: "map_keys", insertText: "map_keys(${1:items})", detail: "Return canonically sorted map keys (alpha.12)", kind: 'snippet' },
  { label: "map_values", insertText: "map_values(${1:items})", detail: "Return map values in canonical key order (alpha.12)", kind: 'snippet' },
  { label: 'bigint', insertText: 'bigint("${1:12345678901234567890}")', detail: 'Parse a bounded exact decimal integer (alpha.9)', kind: 'snippet' },
  { label: 'bigint_from_integer', insertText: 'bigint_from_integer(${1:value})', detail: 'Convert signed i64 to exact bigint', kind: 'snippet' },
  { label: 'bigint_to_integer', insertText: 'bigint_to_integer(${1:value})', detail: 'Checked bigint to signed i64 conversion', kind: 'snippet' },
  { label: 'bigint_abs', insertText: 'bigint_abs(${1:value})', detail: 'Exact nonnegative bigint magnitude', kind: 'snippet' },
  { label: 'bigint_divmod', insertText: 'bigint_divmod(${1:a}, ${2:b})', detail: 'Exact quotient/remainder tuple (alpha.10)', kind: 'snippet' },
  { label: 'bigint_pow', insertText: 'bigint_pow(${1:value}, ${2:exponent})', detail: 'Exact power with integer exponent (alpha.10)', kind: 'snippet' },
  { label: 'bigint_pow_mod', insertText: 'bigint_pow_mod(${1:value}, ${2:exponent}, ${3:modulus})', detail: 'Bounded variable-time modular exponentiation (alpha.10)', kind: 'snippet' },
  { label: 'bigint_gcd', insertText: 'bigint_gcd(${1:a}, ${2:b})', detail: 'Exact greatest common divisor (alpha.10)', kind: 'snippet' },
  { label: 'bigint_lcm', insertText: 'bigint_lcm(${1:a}, ${2:b})', detail: 'Exact least common multiple (alpha.10)', kind: 'snippet' },
  { label: 'bigint_sqrt', insertText: 'bigint_sqrt(${1:value})', detail: 'Floor square root (alpha.10)', kind: 'snippet' },
  { label: 'bigint_bit_length', insertText: 'bigint_bit_length(${1:value})', detail: 'Magnitude bit length (alpha.10)', kind: 'snippet' },
  { label: 'bigint_from_radix', insertText: 'bigint_from_radix("${1:ff}", ${2:16})', detail: 'Parse signed base 2–36 (alpha.10)', kind: 'snippet' },
  {"label":"bigint_pow_big","insertText":"bigint_pow_big(${1:value}, ${2:exponent})","detail":"Exact power with nonnegative BigInt exponent; bounded result (v0.0.7-alpha.4)","kind":"snippet"},
  {"label":"bigint_pow_mod_big","insertText":"bigint_pow_mod_big(${1:value}, ${2:exponent}, ${3:modulus})","detail":"BigInt exponent, positive modulus; variable-time arithmetic (v0.0.7-alpha.4)","kind":"snippet"},
  {"label":"bigint_factorial","insertText":"bigint_factorial(${1:20})","detail":"Exact factorial of a nonnegative integer (v0.0.7-alpha.4)","kind":"snippet"},
  {"label":"bigint_fibonacci","insertText":"bigint_fibonacci(${1:100})","detail":"Exact Fibonacci number at a nonnegative integer index (v0.0.7-alpha.4)","kind":"snippet"},
  {"label":"bigint_binomial","insertText":"bigint_binomial(${1:10}, ${2:3})","detail":"Exact combinations for integer 0 <= k <= n (v0.0.7-alpha.4)","kind":"snippet"},
  {"label":"bigint_permutation","insertText":"bigint_permutation(${1:10}, ${2:3})","detail":"Exact ordered selections for integer 0 <= k <= n (v0.0.7-alpha.4)","kind":"snippet"},
  {"label":"bigint_next_prime","insertText":"bigint_next_prime(${1:value})","detail":"Smallest proven prime strictly greater than the BigInt; bounded work (v0.0.7-alpha.4)","kind":"snippet"},
  {"label":"bigint_is_perfect_square","insertText":"bigint_is_perfect_square(${1:value})","detail":"Test nonnegative perfect-square BigInt (v0.0.7-alpha.4)","kind":"snippet"},
  {"label":"bigint_is_power_of_two","insertText":"bigint_is_power_of_two(${1:value})","detail":"Test positive BigInt powers of two (v0.0.7-alpha.4)","kind":"snippet"},
  {"label":"bigint_reverse","insertText":"bigint_reverse(${1:value})","detail":"Reverse decimal magnitude digits and preserve sign (v0.0.7-alpha.4)","kind":"snippet"},
  {"label":"bigint_is_palindrome","insertText":"bigint_is_palindrome(${1:value})","detail":"Test nonnegative canonical decimal palindrome (v0.0.7-alpha.4)","kind":"snippet"},
  {"label":"bigint_min","insertText":"bigint_min(${1:a}, ${2:b})","detail":"Smaller signed BigInt (v0.0.7-alpha.4)","kind":"snippet"},
  {"label":"bigint_max","insertText":"bigint_max(${1:a}, ${2:b})","detail":"Larger signed BigInt (v0.0.7-alpha.4)","kind":"snippet"},
  {"label":"bigint_mod_inverse","insertText":"bigint_mod_inverse(${1:value}, ${2:modulus})","detail":"Least nonnegative inverse; coprime value and modulus > 1; variable-time arithmetic (v0.0.7-alpha.4)","kind":"snippet"},
  {"label":"bigint_is_prime","insertText":"bigint_is_prime(${1:value})","detail":"Exact primality on successful return; bounded work (v0.0.7-alpha.4)","kind":"snippet"},
  { label: 'bigint_to_radix', insertText: 'bigint_to_radix(${1:value}, ${2:16})', detail: 'Format BigInt in base 2–36 (alpha.10)', kind: 'snippet' },
  { label: "median", insertText: "median(${1:values})", detail: "Median of a finite vector or window (alpha.16)", kind: 'snippet' },
  { label: "quantile", insertText: "quantile(${1:values}, ${2:0.5})", detail: "Type-7 quantile at fraction 0..1 (alpha.16)", kind: 'snippet' },
  { label: "text_lower", insertText: "text_lower(${1:text})", detail: "Unicode lowercase, locale independent (alpha.16)", kind: 'snippet' },
  { label: "text_upper", insertText: "text_upper(${1:text})", detail: "Unicode uppercase, locale independent (alpha.16)", kind: 'snippet' },
  { label: "text_reverse", insertText: "text_reverse(${1:text})", detail: "Reverse Unicode scalars (alpha.16)", kind: 'snippet' },
  { label: "text_from_codepoint", insertText: "text_from_codepoint(${1:0x1f30d})", detail: "Construct one Unicode scalar (alpha.16)", kind: 'snippet' },
  { label: "text_rfind", insertText: "text_rfind(${1:text}, ${2:needle})", detail: "Last exact substring match, in scalar offsets (alpha.16)", kind: 'snippet' },
  { label: "text_count", insertText: "text_count(${1:text}, ${2:needle})", detail: "Count nonoverlapping exact substring matches (alpha.16)", kind: 'snippet' },
  { label: "bits_count_ones", insertText: "bits_count_ones(${1:value})", detail: "Count bits in an i64 pattern (alpha.16)", kind: 'snippet' },
  { label: "bits_leading_zeros", insertText: "bits_leading_zeros(${1:value})", detail: "Count leading zero bits (alpha.16)", kind: 'snippet' },
  { label: "bits_trailing_zeros", insertText: "bits_trailing_zeros(${1:value})", detail: "Count trailing zero bits (alpha.16)", kind: 'snippet' },
  { label: "bits_reverse", insertText: "bits_reverse(${1:value})", detail: "Reverse a 64-bit pattern (alpha.16)", kind: 'snippet' },
  { label: "bits_swap_bytes", insertText: "bits_swap_bytes(${1:value})", detail: "Reverse bytes in a 64-bit pattern (alpha.16)", kind: 'snippet' },
  { label: "bits_rotate_left", insertText: "bits_rotate_left(${1:value}, ${2:1})", detail: "Rotate left 0..63 bits (alpha.16)", kind: 'snippet' },
  { label: "bits_rotate_right", insertText: "bits_rotate_right(${1:value}, ${2:1})", detail: "Rotate right 0..63 bits (alpha.16)", kind: 'snippet' },
  { label: "integer_abs", insertText: "integer_abs(${1:value})", detail: "Checked signed i64 magnitude (alpha.16)", kind: 'snippet' },
  { label: "integer_sign", insertText: "integer_sign(${1:value})", detail: "Return -1, 0, or 1 (alpha.16)", kind: 'snippet' },
  { label: "integer_gcd", insertText: "integer_gcd(${1:a}, ${2:b})", detail: "Checked greatest common divisor of 2–1024 integers (v0.0.7-alpha.1)", kind: 'snippet' },
  { label: 'integer_hcf', insertText: 'integer_hcf(${1:a}, ${2:b})', detail: 'Alias of integer_gcd; 2–1024 integers (v0.0.7-alpha.1)', kind: 'snippet' },
  { label: 'softplus', insertText: 'softplus(${1:values})', detail: 'Stable finite vector softplus (v0.0.7-alpha.1)', kind: 'snippet' },
  { label: "integer_lcm", insertText: "integer_lcm(${1:a}, ${2:b})", detail: "Checked least common multiple of 2–1024 integers (v0.0.7-alpha.1)", kind: 'snippet' },
  { label: 'float_to_text', insertText: 'float_to_text(${1:value})', detail: 'Format finite float as text', kind: 'snippet' },
  { label: 'tensor type', insertText: 'tensor<float, ${1:2}, ${2:2}>', detail: 'Statically shaped float tensor (v0.0.7-alpha.5)', kind: 'snippet' },
  { label: 'tensor literal', insertText: '[tensor: <float, ${1:2}> [${2:1.0}, ${3:2.0}]]', detail: 'Explicit typed tensor literal', kind: 'snippet' },
  { label: 'matmul', insertText: 'matmul(${1:left}, ${2:right})', detail: 'Checked matrix multiplication with compatible shapes', kind: 'snippet' },
  { label: 'tensor_sum', insertText: 'tensor_sum(${1:value})', detail: 'Sum all finite tensor cells', kind: 'snippet' },
  { label: 'tensor_sum_axis', insertText: 'tensor_sum_axis(${1:value}, ${2:0})', detail: 'Reduce along a valid constant axis', kind: 'snippet' },
  { label: 'tensor_reshape', insertText: 'tensor_reshape(${1:value}, ${2:2}, ${3:1})', detail: 'Reshape with the same element count', kind: 'snippet' },
  { label: 'tensor_transpose', insertText: 'tensor_transpose(${1:value})', detail: 'Transpose a compatible tensor', kind: 'snippet' },
  { label: 'tensor_broadcast', insertText: 'tensor_broadcast(${1:value}, ${2:2}, ${3:2})', detail: 'Broadcast to a compatible constant shape', kind: 'snippet' },
  { label: 'tensor_concat', insertText: 'tensor_concat(${1:left}, ${2:right}, ${3:0})', detail: 'Join tensors along a compatible axis', kind: 'snippet' },
  { label: 'tensor_value_grad', insertText: 'tensor_value_grad(${1:weights}, ${2:tensor_sum(tensor_square(weights))})', detail: 'Value and gradient of a bounded scalar expression with a named tensor parameter', kind: 'snippet' },
  { label: 'value_grad', insertText: 'value_grad(${1:x}, ${2:x * x})', detail: 'Value and derivative of a supported scalar expression with a named float parameter', kind: 'snippet' },
  { label: 'tensor_sgd', insertText: 'tensor_sgd(${1:weights}, ${2:gradient}, ${3:0.01})', detail: 'Return a checked immutable SGD weight update', kind: 'snippet' },
  { label: 'to_i128', insertText: 'to_i128(${1:value})', detail: 'Checked conversion to signed 128-bit integer', kind: 'snippet' },
  { label: 'to_u128', insertText: 'to_u128(${1:value})', detail: 'Checked conversion to unsigned 128-bit integer', kind: 'snippet' },
  { label: 'wrapping_add', insertText: 'wrapping_add(${1:left}, ${2:right})', detail: 'Explicit wrapping fixed-width addition', kind: 'snippet' },
  { label: 'saturating_add', insertText: 'saturating_add(${1:left}, ${2:right})', detail: 'Explicit saturating fixed-width addition', kind: 'snippet' },
  { label: 'overflowing_add', insertText: 'overflowing_add(${1:left}, ${2:right})', detail: 'Return fixed-width result and overflow Boolean', kind: 'snippet' },
  { label: 'print', insertText: 'print(${1:value});', detail: 'Print values and a newline', kind: 'snippet' },
  { label: 'println', insertText: 'println(${1:value});', detail: 'Print values and a newline', kind: 'snippet' },
  { label: 'write', insertText: 'write(${1:value});', detail: 'Write output without a final newline', kind: 'snippet' },
  { label: 'eprint', insertText: 'eprint(${1:value});', detail: 'Print values to stderr', kind: 'snippet' },
  { label: 'ewrite', insertText: 'ewrite(${1:value});', detail: 'Write to stderr without a newline', kind: 'snippet' },
];

// A shared platform-neutral path is resolved relative to the importing file.
// The compiler's in-memory module loader is responsible for final validation.
export function relativeImportPath(importer: string, target: string): string {
  const from = importer.split('/').slice(0, -1);
  const to = target.split('/');
  let common = 0;
  while (common < from.length && common < to.length && from[common] === to[common]) common++;
  return [...from.slice(common).map(() => '..'), ...to.slice(common)].join('/');
}

/** Pure editor hints: never execute source or synthesize unknown identifiers. */
export function editorCompletionHints(
  linePrefix: string,
  currentFile: string,
  files: Record<string, string>,
  precedingSource = '',
): CompletionHint[] {
  // Import hints are the sole string-context exception, and only when this
  // line begins outside a preceding multiline literal.
  const importString = /^\s*import\s+"([^"\r\n]*)$/.exec(linePrefix);
  if (importString && completionContext(precedingSource) === 'code' && validPath(currentFile)) {
    const typed = importString[1];
    return Object.keys(files)
      .filter((file) => file !== currentFile && validPath(file))
      .map((file) => relativeImportPath(currentFile, file))
      .filter((path) => path.startsWith(typed))
      .sort()
      .map((path) => ({
        label: path,
        insertText: path,
        detail: 'Local project module',
        kind: 'file' as const,
        replaceLength: typed.length,
      }));
  }
  if (completionContext(precedingSource + linePrefix) !== 'code') return [];
  const word = /[A-Za-z_][A-Za-z0-9_]*$/.exec(linePrefix)?.[0] ?? '';
  return SNIPPETS.filter((hint) => hint.label.startsWith(word))
    .map((hint) => ({
      ...hint,
      // If the user already typed the purity modifier, do not insert it twice.
      insertText: /\bpure\s+funcra$/.test(linePrefix) && hint.insertText.startsWith('pure funcra ')
        ? hint.insertText.slice('pure '.length) : hint.insertText,
      replaceLength: word.length,
    }));
}
