# Scarp v0.0.8-alpha.2 browser integration

This candidate pins the Playground's Rust bridge to the exact
[published v0.0.8-alpha.2 compiler](https://github.com/scarp-lang/scarp/releases/tag/v0.0.8-alpha.2)
commit `65dd873ef80347ca31b29b2e0e7b3d798337a568`. The browser receives
WebAssembly compiled from that source with the existing bridge, not any
native release executable. The reviewed pin, resolved compiler lock
entry and compatibility badge change together. No dependency is added.

## What to try

- **Tiny sampled areas** compares the one-interval area and prefix
  integral on a subnormal trapezoid. Exact area is 5/8 of the minimum
  subnormal and rounds to one unit. The example reflects the release
  [sampled calculus fixes](https://github.com/scarp-lang/scarp/pull/456).
- **Tiny median and quantile midpoints** demonstrates that a tie between
  one and two subnormal units rounds to the even result. The example
  reflects the release [midpoint fixes](https://github.com/scarp-lang/scarp/pull/457).
- Browser coverage also checks the [nominal annotation complexity fix](https://github.com/scarp-lang/scarp/pull/458):
  E0047 identifies an oversized layout and neither output stream is
  published on failure. A later valid Run starts normally.

Each numerical example is the same small source fixture for the library
entry and native bridge tests. Verify and Check stay silent, while Run
checks exact output. The older examples and host-only boundaries are
unchanged: this does not expose project manifest discovery, terminal
prompts, native code generation, or persistent semantic caches.

The existing worker, payload, and linked-Wasm memory limits still apply.
Qualify author changes with locked Rust tests, actual compiled WebAssembly,
the bundle check, and the configured browser jobs. A native CLI pass
does not establish browser compatibility. No hosted Pages deployment is
implied by changing the pinned source locally.
