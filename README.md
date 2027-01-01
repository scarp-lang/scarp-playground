# Scarp Playground

**The official experimental browser playground for the Scarp Programming Language.**

Write Scarp with Monaco syntax highlighting, work on multiple .srp files, inspect
real diagnostics, and run programs using the **official Rust Scarp interpreter
compiled into WebAssembly**. The application is a React/Vite/TypeScript static
site; no application server evaluates user source.

> **Latest release:** [v0.0.2 alpha](https://github.com/scarp-lang/scarp-playground/releases/tag/v0.0.2),
> published on 4 November 2026 with a verified static archive and SHA-256 checksum.
> The live experimental browser preview at https://scarp-lang.github.io/scarp-playground/
> follows `main` and may contain changes after the tagged release. The earlier
> [v0.0.1 alpha](https://github.com/scarp-lang/scarp-playground/releases/tag/v0.0.1)
> is preserved separately. **Neither release is stable or a hardened sandbox.**

The [learning challenges](docs/learning-challenges.md) provide compiler-backed practice with public cases, hints and reference solutions.

## Compiler compatibility

| Component | Target |
| --- | --- |
| Playground live website | Unreleased development preview from `main` |
| Latest published Playground tag | **v0.0.2** (alpha pre-release) |
| Browser compiler (Rust/WASM) | **v0.0.8-alpha.1** (pinned source) |
| Desktop release reference (28 Dec 2026) | [**v0.0.9-alpha.2**](https://github.com/scarp-lang/scarp/releases/tag/v0.0.9-alpha.2); not the browser pin |
| Pinned compiler revision | `1fb543716cdac3ecf99d271a071c3129cfc6ab86` |
| Execution mode | Browser Rust/WebAssembly in a disposable Web Worker |
| Source format | UTF-8 .srp, in-memory imports relative to the file |
| Native compilation | **Not supported** by this preview |
| Backend execution service | **None** |

Use the browser version to interpret a Playground diagnostic. Use the desktop
release to try features added after the browser compiler's pin. The browser
Worker uses neither the desktop executable nor its release archive.

### Try the same program on both

1. Under **Example Programs**, select **Safe integer division**, then choose
   **Load example**.
2. Click **Run code**. The supplied input defaults to 20 and 4; after the
   prompts, the output ends in `5`.
3. Replace the second input line with 0 and run again. The output ends in
   `Cannot divide by zero.`. The zero guard skips the division. The other
   branch converts the quotient with `integer_to_text()` so both return text.
4. To compare with desktop Scarp, download the source as `divide.srp` and run
   `scarp run --interactive divide.srp` locally. Supply the same integers when
   prompted. Compare the result, not prompt timing: browser prompts
   use supplied input and are displayed after a successful run.

**Verify code** type-checks without consuming input. **Check code** evaluates
reachable paths, and does not enable interactive prompt functions. **Run code**
evaluates with the supplied input and captures output. See
[buffered prompts](docs/buffered-prompts.md),
[static verification](docs/static-verification.md), and
[compiler integration history](docs/compiler-integration-history.md).
The [diagnostics guide](docs/browser-diagnostic-help.md) explains browser-specific
recovery advice, while [run details](docs/browser-run-details.md) explains local
turnaround time and captured output sizes.

Do not change the compiler Git revision without rerunning the real interpreter
tests and updating this compatibility table. The live compatibility badge and
Playwright boot test share `compiler-compatibility.json`; lock verification
independently checks the exact version, immutable source revision and release URL
to prevent silent version drift. The original Playground `v0.0.1` alpha archive embeds compiler alpha.3,
whereas the separately tagged `v0.0.2` alpha archive embeds compiler alpha.4.
Updating `main` does not modify either historical release.

## Local development

Requires Node.js 22+, a current stable Rust toolchain, the
`wasm32-unknown-unknown` target and `wasm-pack`.

```sh
npm ci
rustup target add wasm32-unknown-unknown
cargo install wasm-pack --locked
cargo test --locked --manifest-path bridge/Cargo.toml
CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUSTFLAGS="-C link-arg=--max-memory=536870912" \
  wasm-pack build bridge --release --target web --out-dir ../public/compiler --locked
npm run verify:wasm-memory
npm run lint
npm run typecheck
npm run test
npm run build
npx playwright install chromium firefox webkit
npm run test:e2e
npm run dev
```

On PowerShell, set `$env:CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUSTFLAGS = '-C link-arg=--max-memory=536870912'`,
then run the `wasm-pack build` command without the shell variable prefix.

Open the local URL printed by Vite. `npm run build` builds the static site.
The WebAssembly bundle is generated into `public/compiler` and is deliberately
not committed as an opaque binary; the CI builds it from a pinned compiler commit.
If `public/compiler` is absent, the editor renders but Run reports a genuine
load failure — it never fakes a successful program result.

## Current development preview capabilities

- **Compact example picker** searches the official catalogue and uses a native dropdown with a separate Load example action; selecting an option never replaces editor source by itself.

- **Program test cases** runs up to eight independent input/output or diagnostic-code assertions sequentially against the real WASM interpreter. See [test cases](docs/program-test-cases.md).

- **Source checkpoint** captures a temporary source-only workspace, compares bounded line changes and restores the exact snapshot with undo. See [source checkpoints](docs/source-checkpoints.md).

- **Compiler inspection** exposes the real resolved module inventory, signatures and constant dependency sites with validated editor navigation. See [compiler inspection](docs/compiler-module-inspection.md).

- **Source outline** inspects actual declaration tokens from the real Scarp parser with verified editor coordinates and filters, without executing code. See [source outline](docs/source-outline.md).

- **Local project library** stores up to six explicitly named source-only snapshots in transactional browser storage. See [project library](docs/project-library.md).

- **Import sources ZIP** restores canonical uncompressed Playground source exports with strict byte validation and entrypoint review. See [source archive](docs/source-archive.md).

- **Source explorer** offers nested folder navigation, literal path filtering, source byte counts and validated undoable module creation. See [source explorer](docs/source-explorer.md).

- **Move folder** atomically relocates nested modules with complete import rewrites, entrypoint preservation and bulk undo. See [folder moves](docs/folder-move.md).

- **Import source folder** previews nested local .srp files, ignores non-source files without reading them, lets you choose an entrypoint and confirms replacement without overwriting an existing saved browser copy. See [folder import](docs/import-source-folder.md).

- **Download sources ZIP** exports every validated .srp file with nested relative paths and exact UTF-8 bytes. It excludes session input and results; use project JSON to preserve the selected entrypoint. See [source archive](docs/source-archive.md).

- **Module dependencies** gives a local, bounded import overview with entry reachability, missing targets, cycle members and clickable source locations. This lexical navigation aid is not compiler verification. See [module dependencies](docs/module-dependencies.md).

- React + Vite with TypeScript and Tailwind CSS, adaptive dark/light interface.
- Monaco editor with a Scarp-specific tokenizer, separate text models per
  source file (preserving per-file undo/view history), and selectable entrypoint.
- **Quick open** (Ctrl+P / Cmd+P) switches between virtual Scarp modules via
  an offline, case-insensitive filename/path search with keyboard navigation
  and mobile support. Add `:line[:column]` to a filename to jump to source,
  or use **Ctrl+G / Cmd+G** for the active file. The accessible **Go to line**
  button offers the same behavior on mobile. See [Quick Open](docs/quick-open.md).
- **Ctrl+/** (Cmd+/ on macOS) toggles Scarp `//` comments for the active line
  or selected lines. A visible **Comment / uncomment** button supports mouse
  and touch editing. Standard Monaco undo/redo, balanced-delimiter pairing,
  and a visual **word-wrap toggle** are supported without running source.
  See [editor shortcuts](docs/editor-shortcuts.md).
- **Copy source**, **Download .srp** and active-file line/UTF-8 byte counters
  provide direct module-level export and editor feedback without a server.
  See [source file operations](docs/source-file-operations.md).
- Compiler schema-v1 errors underline their real source ranges in Monaco and
  open the originating file, including imported modules. Related-source
  locations are navigable; UTF-8/Unicode-scalar positions are converted to
  Monaco UTF-16 positions rather than guessed.
- Multiple virtual `.srp` files and relative imports through the official
  `MemorySourceLoader`; not an operating-system filesystem.
- **Rename file** safely moves or renames a virtual module with a complete
  nonexecuting import-path preview, preserves relative import targets when
  changing directories, updates the project entrypoint, and supports one-step
  multi-file undo. See [file rename and move](docs/module-file-move.md).
- **Duplicate file** previews an independent copy of an active `.srp` module,
  safely rebases the copy's relative imports when changing directories, and
  supports one-step undo without touching the original sources. See
  [module duplication](docs/module-file-duplication.md).
- **Remove file** performs a nonexecuting import-dependency check before
  deleting a virtual module, refuses removal when other modules import it,
  previews entrypoint changes and supports one-step undo. See
  [safe file removal](docs/module-file-removal.md).
- **Opt-in browser-local saving:** Save locally keeps a versioned, size-limited
  multi-file workspace and selected editor tab across reloads, with automatic
  local updates while enabled. Forget saved copy removes the browser snapshot.
  No code is uploaded. Browser storage is not encrypted; do not store secrets.
  Shared URLs, imported projects and newly selected built-in examples open
  temporarily without overwriting a saved project. Choose **Save locally**
  again to explicitly replace the existing browser copy.
- Actual interpreter stdout, stderr and schema-1 compiler diagnostics.
- **Verify code** statically compiles and type-checks the module graph using the
  official Rust compiler, without running program statements or consuming input.
  It may still evaluate bounded compile-time constants; it is not a runtime
  safety proof. See [static verification](docs/static-verification.md).
- **Check code** validates the entire virtual module graph and evaluates selected
  paths under the same work, print, call, capture and allocation budgets as Run,
  but never returns program stdout or stderr. The real compiler reports source
  diagnostics, including imported-module locations. Check is not a syntax-only
  parser or an external remote service.
- Numerical RMS, available in the pinned WebAssembly interpreter.
- **Deterministic Top-K and temperature softmax** from Scarp alpha.3, with official exact-output examples verified through native Rust and real browser WASM regression tests. These are finite vector functions, not an AI model runtime or random sampling.
- **Top-P nucleus ranking and Pearson correlation** from Scarp alpha.5, with byte-exact
  official example outputs plus domain-error and Worker-recovery tests in
  the real browser interpreter. These do not provide stochastic sampling,
  model training, GPU computation or native executable generation.
- **Scarp alpha.16 statistics and scalar utilities:** `median`, `quantile`,
  Unicode transformations and searches, checked 64-bit bit patterns and
  integer GCD/LCM execute in the pinned Rust WebAssembly interpreter,
  not JavaScript approximations. The example browser has two exact
  upstream fixtures, including a two-file import graph.
- **Scarp alpha.11 exact decimals:** the real interpreter handles exact base-10
  operations, typed imports and explicit rounding; ephemeral stdin is supported,
  but native interactive prompts remain disabled in the browser.
- **Scarp alpha.8 assertions:** use the official Rust `assert` statement for
  typed Boolean invariants; failures return source-located E0065 errors and
  suppress buffered partial stdout, including across imported modules.
- **Scarp alpha.7 expressions:** select one typed value with `if`/`elif`/`else` and
  decode `\\u{HEX}` Unicode escapes inside strings. The built-in example uses
  the published compiler fixture and runs in browser WebAssembly; these are not
  BigInt, native executable, or installed-package capabilities.
- **Rename symbol (F2 and toolbar):** inspect a complete per-file
  before/after changed-line diff and navigate to affected sources, then
  explicitly apply only after a nonexecuting recompile succeeds. The browser
  independently replays and checks all compiler-owned UTF-8 edit spans.
  Unused names, 120-site limit, no builtins, snapshot cancellation and
  restricted ASCII names are intentional safeguards.
  See [rename scope and safety](docs/symbol-rename.md).
- **Go to Definition (F12 and toolbar button)** uses the official Rust compiler's bounded, nonexecuting
  symbol index. Navigates across virtual .srp modules, preserves editor undo
  history, and translates Monaco UTF-16 cursor coordinates to Scarp's UTF-8
  offsets and Unicode-scalar source positions. Builtins have no source location.
- Ready-to-load source examples from the compiler and embedding documentation.
- Ctrl/Command+Enter execution, source-size caps and 12-second Worker timeout.
- **Revision-scoped execution:** Changing source, entrypoint, examples or imported
  project cancels the old disposable worker and prevents stale compiler output
  and error markers from appearing on updated code. **Stop run** cancels an
  ongoing execution; the next run uses the current source snapshot.
- **Portable project import/export:** Download a versioned JSON file with all .srp
  sources, entrypoint and selected tab, or import one after an explicit replace
  confirmation. Imported files are type/path/byte validated before use and
  do not replace a previously saved browser copy until **Save locally** is selected.
  Import/export uses only local browser file APIs; no code is uploaded.
- Share **complete multi-file projects** with a source-only URL fragment (8 KiB URL limit), preserving the entrypoint and selected tab. Short one-file `#code=` links remain compatible; larger projects use **Export project**.
- A production-only, restrictive browser Content Security Policy for GitHub
  Pages, allowing real Rust/WebAssembly and Monaco without permitting inline
  JavaScript, remote scripts or cross-origin fetches. See the
  [CSP review](docs/content-security-policy.md) for exceptions and limits.
- Bounded resource-pressure regression tests for the real interpreter:
  selected-output counts, buffered output, recursion, source imports and
  numerical/text stress, plus worker construction and timeout recovery. These
  are not physical process-memory limits. See
  [resource-pressure test coverage](docs/resource-pressure.md).
- Version-controlled npm and Cargo lockfiles, GitHub Actions typechecking,
  linting, JavaScript and native Rust tests, comprehensive Chromium end-to-end
  tests plus Firefox/WebKit compatibility smoke tests, WebAssembly compilation
  and gated GitHub Pages deployment from `main`.

Limitations: No installed packages, native executable generation, networking
from source, host filesystem, or production sandbox guarantee. If a module graph is missing an imported file, the real compiler
reports an error. Multi-file projects persist across browser reloads only after the user
explicitly clicks **Save locally**; there is no cloud sync. The published v0.0.2 alpha includes local workspace saving, Monaco
optimization and the bounded compiler-worker protocol. The original v0.0.1
alpha predates these features.

## Safety model

All compilation and execution happens inside a short-lived Web Worker, not
the React main thread. The bridge restricts file count, source bytes, imports,
logical interpreter work, calls, output capture, numeric allocations and
text allocations. The calling page terminates the worker after 12 seconds. The browser validates
workspace structure and resource ceilings before creating a Worker, and each
one-shot Worker independently validates its message before loading WASM.
Unknown operation modes are refused instead of falling back to execution;
Run failures cannot expose partial stdout/stderr, and Check/Verify cannot
return program output. See [Worker boundary tests](docs/worker-request-boundary.md).

**These controls are not a hardened sandbox**. The linked WASM module has a 512 MiB linear-memory maximum;
this is not a browser process-memory limit. Browser resource exhaustion is still possible. Do not paste secrets. Never add a remote execution endpoint
without a separate security design and independent review.

## Deploy and release

The `Playground CI and Pages` workflow builds real WebAssembly and runs
Chromium tests against the built interpreter on every pull request and
main-branch push. After the workflow succeeds on `main`, the same
workflow deploys the static site using GitHub Pages Actions. The Pages source
must be configured to **GitHub Actions**, not branch-based publishing.

Both published alphas have separate immutable tags and static website archives
with SHA-256 checksum files: [v0.0.1](https://github.com/scarp-lang/scarp-playground/releases/tag/v0.0.1)
and [v0.0.2](https://github.com/scarp-lang/scarp-playground/releases/tag/v0.0.2).
The v0.0.2 prerelease passed independent locked JavaScript/Rust checks,
WebAssembly compilation, real Chromium tests and archive checksum verification
in [the publishing workflow](https://github.com/scarp-lang/scarp-playground/actions/runs/41817109297).
The one-time automatic intent trigger is retired after publication. The guarded
release workflow is manual-only and refuses previously published tags.
No stable release automation exists.

**Critical gate:** Do not publish v1.0.0 stable until the compiler has its
first official stable release **and** Playground passes its own security,
compatibility, accessibility and quality review. Compiler stability alone
does not authorize a Playground stable release.

For architecture and next milestones see [docs/architecture.md](docs/architecture.md).
For locked npm and Cargo dependency provenance, live npm vulnerability
auditing and the limitations of this gate, see
[dependency security](docs/dependency-security.md).
For the additional fresh RustSec advisory gate on the immutable Cargo graph,
see [RustSec dependency auditing](docs/rustsec-advisory-gate.md).
For the real Chromium/Firefox/WebKit execution, CSP and recovery smoke gate see
[real-browser compatibility](docs/browser-compatibility.md).
For reproducible fixed-seed native compiler input mutations, raw JSON edge
cases and browser smoke recovery, see [compiler regression fuzzing](docs/deterministic-fuzzing.md). These tests do not
certify browser process-memory safety.
For observed Chromium process RSS, main-page JavaScript heap and real Worker
termination under bounded pressure, see [browser memory-pressure telemetry](docs/browser-memory-pressure.md).
These observations do not establish a hard memory cap.
For the portable source-only JSON format and its import threat model see
[docs/portable-workspaces.md](docs/portable-workspaces.md).

Start with compiler-verified conditionals, while/repeat loops, typed functions and
output examples in the Playground's **Example Programs** section. See
[docs/beginner-examples.md](docs/beginner-examples.md).
See the [alpha.7 compiler integration notes](docs/compiler-alpha7-conditional-unicode.md),
[historical alpha.6 input and tuple integration](docs/compiler-alpha6-input.md),
[historical alpha.5 integration gate](docs/compiler-alpha6-5-check.md),
[historical alpha.4 integration](docs/compiler-alpha6-4-check.md) and
[historical alpha.3 audit](docs/compiler-alpha6-3-check.md)
and [Go to Definition contract](docs/go-to-definition.md) for the precise
pin, safety constraints and location-mapping protocol. The
[alpha.4 integration audit](docs/compiler-integration.md) is retained as a
historical record; its compiler pin does not describe the current live preview.
A future Scarp prerelease does not automatically update Playground's engine.

## Support development

Scarp Playground remains free to use. Optional [GitHub sponsorship](https://github.com/sponsors/sanskarIN) helps support compiler integration, browser testing, documentation, and maintenance; sponsorship does not unlock execution or editor features.

## Community

[Scarp documentation](https://scarp-lang.github.io/scarp-docs/) ·
[Scarp by Example](https://github.com/scarp-lang/scarp-by-example) ·
[Compiler](https://github.com/scarp-lang/scarp) ·
[Issues](https://github.com/scarp-lang/scarp-playground/issues)

Licensed under [Apache-2.0](LICENSE).


Use **Find in project** (Ctrl+Shift+F) for bounded local text search across
all virtual `.srp` files, including clickable, Unicode-aware source locations.
See [docs/project-search.md](docs/project-search.md).

For complete preview-before-apply **literal text replacement** across open files,
use **Replace with** inside Find in project. Unlike F2 symbol renaming, this can
change comments and strings. A 120-site safety cap prevents partial changes.
See [docs/project-replace.md](docs/project-replace.md).

After applying a whole-project replacement or a compiler-verified symbol rename,
**Undo bulk change** restores the previous complete workspace while it remains
unchanged. See [docs/bulk-undo.md](docs/bulk-undo.md).


Use **Shift+F12** or **Find references** to query compiler-owned symbol uses
across imported modules; unlike text search, this resolves symbol identity.
See [docs/find-references.md](docs/find-references.md).

Use **F2** or **Rename symbol** to review complete, compiler-validated
before/after changed lines across indexed `.srp` modules, then explicitly
apply the verified edits.
See [docs/symbol-rename.md](docs/symbol-rename.md).
