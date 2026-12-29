# Playground diagnostic guidance

The pinned Scarp compiler owns its diagnostic code, message, help and source ranges. Some published help strings describe native CLI switches or Rust embedding controls that are not available in the browser.

The Playground adds a separate local recovery paragraph for selected exact diagnostic codes. The original compiler hint is preserved in an expandable disclosure and in exported failure reports; unknown codes retain their existing rendering. The browser does not infer a quota from free-form compiler text, claim that allocation failures prove a configured limit was exceeded, or change any interpreter behavior.

For example, E0052 explains the current 2,048 decimal digit and 256 KiB cumulative BigInt limb limits. Either allowance may be reached, and other work or allocation limits still apply. E0053 remains distinct as a reservation/capacity failure. E0054 explains the different input semantics of Check and Run, including buffered prompts. Static Verify is non-executing.

The code mapping was reviewed against Scarp v0.0.7-alpha.1 at 996bd5b83c8cb26e98637563729f67bdacc61cd4 and the browser bridge configuration. Revisit the mapping when updating compiler versions or browser budgets. No user code, input or telemetry is collected by this feature.

## Generic diagnostics (v0.0.7-alpha.3)

The released compiler adds E0085 (generic definition), E0086 (generic arguments)
and E0087 (generic specialization limit). The Playground explains distinct type
parameters, explicit `::<type>` calls, contextual inference and constraints.
Generic specialization limits are compile-time limits; lowering browser runtime
work does not resolve them. The code alone does not identify which compiler
budget failed. This mapping is checked against the published compiler commit
`44a3bb0a91e67570e46ce058a3f6211f8e5db0f5`.

## Comparing browser and desktop diagnostics

The Playground's embedded compiler is still pinned by [compiler-compatibility.json](../compiler-compatibility.json). The [desktop alpha.9 prerelease](https://github.com/scarp-lang/scarp/releases/tag/v0.0.8-alpha.9) is a separate download; published CLI output does not prove the browser bundle has changed.

1. In the browser, run **Check** to isolate a parse or type error. Use **Run** to reproduce a runtime condition with the same input.
2. Keep the first error code and the relevant source. In desktop alpha.9, use `scarp verify --diagnostic-format=json file.srp` for the static check or `scarp exec --diagnostic-format=json file.srp` for the run.
3. Compare the code and the cited source range, not the visual excerpt. Terminal color, excerpt formatting, CLI options, filesystem access and the exact compiler build may differ.
4. For a report, include the Playground compiler pin, desktop `scarp --version`, minimal source, and mode. Remove private paths and input before sharing.

Matching error codes are useful evidence, not proof of complete cross-version parity.
