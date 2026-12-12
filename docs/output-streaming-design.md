# Live-output capability design and gated local prototype

The Rust managed emitter and native CLI are not a browser transport. The
currently reviewed WASM bridge calls the synchronous one-shot compiler and
returns one JSON string, atomically discarding output on failure. A JavaScript
callback that merely calls `postMessage` from that run does not provide
backpressure: the worker cannot normally service acknowledgements or
cancellation while synchronous WASM occupies its event loop. Do not expose
Generate & Download as operational based only on an exported JS name or a
release/version string.

## Preferred: versioned resumable worker protocol

- Review a pinned compiler/bridge that can yield after bounded work and output
  bytes, resumes the same interpreter and input cursor, and has a deterministic
  disposal path. Test expensive no-print work, work limits, recursion,
  cancellation and diagnostic failure. Promise-aware WASM async integration is
  an alternative only after feature detection and browser/CSP testing; don't
  presume that an arbitrary synchronous Rust callback can await a Promise.
- Negotiate capabilities with a dedicated metadata-only worker request first,
  validate an exact protocol version and source identity, and refuse unknown
  capabilities before opening a picker or starting user code. With compatible
  support, ask for the file picker during the confirmation click, not after a
  worker await. If permission, available space, or writability cannot be
  established at the required policy boundary, refuse or stop with the real
  error. No implicit large Blob or repeated execution.
- Use a bounded frame per step: an execution ID, monotonically increasing
  sequence, stream tag, valid UTF-8/payload length, and typed status
  (`paused`, `complete`, `failed`, `cancelled`). Terminal completion must
  attest the exact byte counts and final sequence. Use a single in-flight
  chunk, append to the destination and await acknowledgement before producing
  another; reject duplicate/out-of-order frames without counting or writing
  them. Keep preview/progress separate from receipt and avoid loading the whole
  output or copying an arbitrarily long line into the DOM.
- At the display threshold, pause at a proven safe point. Keep the bounded
  output prefix until a confirmed destination acknowledges it and then resume
  the same execution. Before starting a run-to-file, choose a destination and
  stream from byte zero. Never reconstruct the prefix by rerunning code.
  Cancel cooperatively and hard-terminate an unresponsive worker. Failed or
  cancelled output must never look complete; any future explicit partial-file
  option requires visibly separate labeling and its own integrity policy.

## Alternative: private worker OPFS staging

A synchronous OPFS access handle can make writes naturally synchronous within
a dedicated worker, but writes into origin-private storage rather than a
user-selected file. Origin quota estimates are not actual free device space.
Before adopting it, validate real per-browser quota/error behavior, use
one bounded temporary file ID per run, and demonstrate cleanup after worker
termination, cancellation, reload, and concurrent tabs. Transfer to an explicit
user destination without ever creating a full Blob; do not claim user-visible
file completion until that transfer closes. A synchronous worker still needs a
real cancellation design; relying on SharedArrayBuffer/cross-origin isolation
would need separate deployment authorization and should not be assumed on
GitHub Pages.

The default production bridge only drains a **completed bounded capture**,
not ongoing compiler generation. The optional local path below is independent.

A gated local JSPI prototype implements suspension and resumption of a complete
managed output statement. It has no default WASM asset, does not change the
official compiler pin, and remains unavailable when the picker or JSPI is
missing. Production artifact construction, broader browser/native picker
qualification, multi-file workspace support, and additional scale qualification
are separate gates.
