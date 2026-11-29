# Scarp v0.0.7-alpha.5 browser integration candidate

Upstream published 29 November 2026. [Release](https://github.com/scarp-lang/scarp/releases/tag/v0.0.7-alpha.5), source commit `e36ad4164244742bdfea65465783e274686dacda`.

This change pins the released compiler source. It remains a candidate until native bridge tests, the production WebAssembly build, and the exact-head Chromium, Firefox and WebKit suites pass. It must not be merged merely because source metadata agrees.

## Supported surface to verify

- Statically shaped float tensors, compatible matrix multiplication, reductions, reshaping and immutable views.
- Bounded scalar and tensor automatic differentiation and a checked SGD weight update. These are small interpreter examples, not a hosted AI training service.
- Explicit signed and unsigned fixed-width values through 128 bits. Results remain compiler-produced text, not JavaScript Number values.
- Last-use retirement and shared immutable snapshots; retirement is not a guarantee about process memory or a refund of cumulative allocation charges.

Five small fixture workspaces are available in the existing compact example dropdown. The upstream tensor-learning fixture uses the tagged source and stdout; the other examples exercise independently selected boundary cases. The virtual module example preserves the source-module boundary and does not access the host filesystem.

## Safety and release gate

Existing browser quotas remain unchanged: 200,000 steps, 1,000 selected output statements, 2 MiB cumulative numerical payload shared by vectors, tiles and tensors, and the existing source, input, BigInt, aggregate and output limits. The 12-second Worker deadline remains separate. The integration branch's Wasm32 linear-memory gate must also pass; a maximum linear-memory declaration is not a browser process-memory ceiling.

Check evaluates reachable code without publishing output; Verify is static. Exact compiler diagnostics E0088–E0091 must survive the real Worker protocol, failed operations must leave both output streams empty, and a fresh Worker must recover. The native executable emitter, file-backed BigInt CLI, native filesystem and OS integration remain unavailable in the browser.

Do not publish a Playground release or mark this integration ready until every exact-head check passes. Existing historical Playground release archives remain unchanged.
