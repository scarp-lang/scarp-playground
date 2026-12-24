# Desktop compiler versions and the browser Playground

The Playground runs its own pinned Rust interpreter as WebAssembly. A compiler tag on GitHub, or changing the compiler installed on your computer, does not change the running browser build. See the [pin and build instructions](../README.md#compiler-compatibility) for the current browser target.

[Scarp v0.0.8-alpha.7](https://github.com/scarp-lang/scarp/releases/tag/v0.0.8-alpha.7) is the published desktop comparison point. The [alpha.8 package candidate](https://github.com/scarp-lang/scarp/pull/501) does not change the Playground pin. Its ELF/PE packaging checks concern desktop output, not WebAssembly execution.

## Reproduce a difference before reporting it

1. Save the smallest program and expected stdout. For a project, save the entry and each imported file with its workspace-relative name.
2. State where it ran: a fresh Playground worker or `scarp exec` with the full desktop compiler version. A reproducible report includes separate stdout and stderr if present.
3. Compare the same inputs and source before inferring a regression. Do not use a Windows-native binary as a browser test or expect the browser to expose the native filesystem.
4. Capture any diagnostic span plus the exact code. Older compiler pins may report missing syntax differently; a discrepancy is not evidence that the Playground silently selected an installed compiler.

A future pin update must show the browser worker can load, run, cancel, and recover from a syntax failure with the new WASM. Desktop package CI alone does not meet that gate.
