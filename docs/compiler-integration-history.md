# Compiler integration history

These notes describe what earlier integrations introduced. They do not describe
the current desktop release or establish the version deployed on a given date.

The v0.0.8-alpha.1 integration added Option-returning collection lookups and generic MapKey examples. Browser compatibility requires exact-head native, WASM and three-engine CI. Native release packages are not used for browser execution.

The [v0.0.7-alpha.5 integration candidate](compiler-v007-alpha5.md) adds source tensors, automatic differentiation, checked fixed-width integers and last-use retirement coverage. The published compiler is pinned, but browser support is not established until exact-head CI passes. Numerical allocations share the existing 2 MiB cumulative payload quota; the browser does not emit native executables or run file-backed BigInt CLI commands.

The [v0.0.7-alpha.4 integration](compiler-v007-alpha4.md) covers contextual nested generics, recursive calls, nested aggregate values and bounded BigInt operations in the interpreter. Native ELF64 and file-backed BigInt CLI operations remain host-only. Existing browser quotas are unchanged.

The [v0.0.7-alpha.3 integration](compiler-v007-alpha3.md) adds interpreter coverage for generic functions, contextual inference, generic Option and Result payloads, and bounded string operators. Native object emission remains outside the browser.

The v0.0.7-alpha.2 integration follows the published interpreter source. Native direct calls, checked native value layouts, and the experimental ELF64 object CLI are host-only; this browser does not emit native objects, link kernels, or execute machine code directly. See [v0.0.7-alpha.2 integration](compiler-v007-alpha2.md).

The v0.0.7-alpha.1 integration adds fixed-array concatenation, variadic integer
GCD/HCF/LCM, and stable vector softplus. The browser continues to enforce
its existing worker, source, input, output, and logical allocation limits.
Native ELF64 and project CLI features remain host-only. See
[v0.0.7-alpha.1 integration](compiler-v007-alpha1.md).

Scarp alpha.1 introduced numerical RMS and compiler-backed source
navigation. Alpha.2 added opt-in Rust caching APIs; this disposable-Worker
browser preview does **not** activate or persist those caches. Alpha.3 adds
pure, deterministic Top-K ranking and temperature-aware softmax helpers; the
Playground runs their published examples through the same interpreter.
Alpha.3's private scalar IR is not a browser native-code generator. The current development preview exposes **Go to definition** through
F12 and an accessible button, using the real Rust compiler's bounded symbol
index. It does not implement a full LSP; compiler-backed Find References is available
through Shift+F12, and conservative compiler-verified Rename through F2.

Alpha.4 publishes bounded sampled integration (`sample_area`), prefix area (`sample_cumulative_area`), secant slopes (`sample_slopes`) and finite `cosine_similarity`. Three new browser examples use official alpha.4 source and expected output. The Rust-only ELF64 object emitter is **not** exposed as a browser native compiler or CLI.

Alpha.5 adds deterministic Top-P nucleus ranking (`top_p`, `top_p_values`)
and centered Pearson correlation (`pearson_correlation`). Two new Playground
examples reproduce the official tagged source and exact stdout. These are
bounded, deterministic numerical helpers; Top-P does **not** sample random
results or run an AI model. The alpha.5 ELF64 improvement remains a narrow,
Rust host-only relocatable-object API, not a browser compiler or executable linker.

The Playground offers opt-in **buffered typed prompts**: enter input lines in
the browser's Program input panel, then enable **prompt functions with
supplied input**. The real compiler can run `input()`, `input_boolean()`,
`input_integer()` and other typed prompts with the pre-supplied lines.
This does **not** open a live terminal prompt: all prompt text is captured
locally and displayed only after a successful run. The option and input
are session-only, are never stored/shared, and cannot grant a host terminal.
See [buffered prompts](buffered-prompts.md).

Compiler output and diagnostics can be copied or downloaded locally without
attaching source files or ephemeral stdin. Review output before sharing it.
See [result export](output-export.md).
The output panel also reports local browser turnaround time and captured UTF-8
output sizes, with an expandable explanation of execution limits. These are
not compiler CPU or memory measurements; see [browser run details](browser-run-details.md).
Selected compiler limit and input diagnostics include browser-specific recovery
advice, with original compiler hints preserved. See [diagnostic guidance](browser-diagnostic-help.md).

Alpha.20 pins the published compiler source at `b1a9347f93540fdf95b0ddecba4adc55a3b4bb98` and adds
browser-executable exact base-ten `d` literals, persistent tuple element
updates, and lexicographic numeric tuple comparisons. Official tuple examples
and expected output are copied from the published tag. Decimals never coerce
implicitly to binary64 floats; the Playground still executes with Rust/WASM,
not the alpha.20 Linux ELF64 native host API. See
[alpha.20 integration](compiler-alpha20-integration.md).

Alpha.19 pins the published Scarp compiler source at `e534e73a81c9500e3aef9f3d51cafa0bc7bbcf75`.
The browser runs the exact upstream named-function boundary fixture alongside
alpha.17 fixed-array traversal and alpha.18 immutable array/Lifetime examples.
Alpha.19 adds Rust host-callable APIs, **not** source-level function values:
Playground cannot call those embedding APIs from Scarp source, and it does not
provide a terminal or native compiler. Rust, frontend and three-browser tests
cover the source-level execution contract. See
[alpha.19 integration](compiler-alpha19-integration.md).

Alpha.16 pins the published Scarp compiler source at `244f713b4fa48f02a98b8e3e3c11025363f35260`. Two
new browser examples reproduce the upstream compiler's exact source and stdout
for bounded finite-vector median/type-7 quantiles and Unicode/64-bit integer
utilities across imported modules. Monaco exposes verified completion hints and
syntax highlighting for these functions. Native bridge checks and real three-browser
WebAssembly tests cover the exact fixtures plus atomic errors. Rust-only
constant-cache retention controls and experimental ELF64 stack handling remain
**unavailable** in the Playground. See
[alpha.16 integration](compiler-alpha16-integration.md).

Alpha.15 pins the published compiler source at `a21b7b6d942bd1ca9abbbbb522f92f9c8e21e281`, preserving
the alpha.14 language, sample files, JSON diagnostic schema, and disposable
in-browser Web Worker execution. Equality and inequality of equal-length strings
now charge additional work for each started 64 UTF-8 bytes, including constant
evaluation; long comparisons can exhaust the Playground's 200,000-step limit
sooner. The upstream CLI's 1 MiB inspect-source limit, semantic-cache revision
checks, and experimental ELF64 shift kernels are **not new browser features**.
See [alpha.15 integration](compiler-alpha15-integration.md).

Alpha.14 upgrades the browser to the annotated Scarp compiler source at
`43627b74af5fccccc5e233e98207413983ebafc1`, retaining the existing language and JSON contracts.
Two new exact upstream fixtures cover nested nominal patterns and deterministic
string-map key/value projections. Their source and expected output are checked
by native bridge, TypeScript and real three-browser WebAssembly tests. The
improved nested destructuring punctuation diagnostics are checked for atomic
failure. Host-only adaptive compiler caches and checked ELF64 object emission
are **not** exposed by this browser preview. See
[alpha.14 integration](compiler-alpha14-integration.md).

Alpha.13 updates the Playground to the **published and annotated** Scarp
compiler source at `e755fda37cdaeed29434e848cb5dd41f2f2e7eb2`. It retains the alpha.12
language features and brings more efficient immutable Option/Result error
propagation. Four new executable examples reproduce the upstream compiler's
map/list snapshot regression fixtures, with byte-for-byte golden stdout tests.
The alpha.13 editor-generation and adaptive cache APIs are **host-side Rust
APIs**: this browser preview continues to compile each request in a fresh,
disposable Worker, with no persisted compiler graph or cache. See
[alpha.13 integration](compiler-alpha13-integration.md).

Alpha.12 adds source records, tagged variants, tuple/array destructuring,
`option<T>`, `result<T,E>` and explicit `?` propagation, immutable typed lists,
and deterministic sorted maps with pure snapshot operations. Six browser
examples reproduce released fixture source including a two-module task board.
The same pinned Rust interpreter handles Verify, Check, Run, imports and
source diagnostics; no native code generator or host filesystem is exposed.
List/map storage uses the existing logical **1 MiB aggregate/array allocation
budget**, and record/variant data shares the **1 MiB tuple payload budget**;
these do not cap physical browser memory. See
[alpha.12 browser integration](compiler-alpha12-structured-data.md).

Alpha.11 adds exact base-10 `decimal` arithmetic, explicit rounding and
typed module imports. The published compiler fixture executes in the real
Rust/WASM interpreter; `decimal(read_line())` uses explicit ephemeral stdin.
Host-only `input_decimal(prompt)` remains unavailable. See
[alpha.11 browser integration](compiler-alpha11-decimal.md).

Alpha.10 adds immutable fixed arrays, exact BigInt operations, and EOF-aware
buffered input through `try_read_line()` / `read_line_or()`. The browser uses
an additional **1 MiB fixed-array allocation budget**; examples exercise the
published compiler's array, number-theory and Unicode input fixtures. Native
CLI interactive prompts (`input`, `ask`, `ask_or`, `--interactive`) are **not
enabled** in the browser's noninteractive Worker. Only the explicit 16 KiB
ephemeral input box supplies stdin. See
[alpha.10 integration notes](compiler-alpha10-integration.md).

Alpha.9 adds exact signed `bigint` values with explicitly checked conversions,
signed arithmetic and comparisons. The Playground now embeds the released
interpreter for two real examples, including an imported typed function.
Browser execution clamps BigInt to **2,048 decimal digits** and a **256 KiB
cumulative limb reservation budget**, tighter than the native defaults.
Limits are logical accounting, not a browser process-memory cap. The new
native `scarp test --json=v2` report is a filesystem-backed CLI operation and
is **not** exposed through the Playground. See
[alpha.9 compatibility notes](compiler-alpha9-bigint.md).

Alpha.8 adds typed Boolean `assert(...)` statements with optional static
messages and source-located E0065 failures. The browser uses the released
assertions through the real WASM interpreter, with a compiler-owned runnable
example and end-to-end failure tests. Its **Check code** feature still evaluates
reachable code and can trigger an assertion; this differs from the compiler's
non-executing native `verify` CLI. Alpha.8 filesystem project manifests and
`scarp init`, `scarp test`, and `scarp project info` CLI commands are not
available in the browser. See [alpha.8 integration notes](compiler-alpha8-assertions.md).

Alpha.6 adds explicit buffered `read_line()` input, six scalar/text
conversion intrinsics, and structural heterogeneous tuples. The Playground
runs these through the pinned WebAssembly interpreter, including a separate
ephemeral **Program input (stdin)** text area with a **16 KiB** UTF-8 limit.
It never reads terminal stdin or displays interactive prompts. **Check code**
still evaluates and rejects a selected input read with E0054, as the upstream
compiler specifies. The input text is not shared, exported or autosaved.
Read [the alpha.6 browser integration notes](compiler-alpha6-input.md).

The earlier alpha.4 introduced offline `Scarp.project` CLI create/launch/verify
features. **Those host-filesystem commands are not available inside the
Playground:** the browser still runs Scarp modules exclusively through
`MemorySourceLoader` without OS or server filesystem access.
