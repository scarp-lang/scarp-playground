# Export compiler output locally

The **Output** panel offers **Copy result** and **Download result** after a
program produces stdout, stderr, or a compiler diagnostic. Downloads are UTF-8
text named scarp-result.txt; clipboard access requires an explicit click.

- One output stream is preserved byte-for-byte, including Unicode and line
  endings. When both stdout and stderr exist, each stream is labelled, not
  presented as a single chronological event log.
- Compiler failures, including compiler-backed navigation and rename failures,
  export the true operation name, diagnostic code, source location, message,
  hint, and any related diagnostic locations. The real compiler protocol
  atomically rejects failed results that contain partial stdout or stderr;
  the Playground does not promise partial output recovery after a failure.
- Silent successful Run, Check and Verify operations offer no export.
  Output actions are disabled while compiling and after clearing results.
- Exports contain no attached source files, workspace JSON, or saved stdin.

**Privacy:** Program output and compiler error messages can themselves include
sensitive strings. Review the result before sharing it. Neither copying nor
downloading sends it to a Playground server or writes it into local storage.
If clipboard permission is unavailable, use Download result instead.

## Intelligent output management

Open **Output management** for **Display limited output**, cancellation, and the
CLI fallback. Completed runs display the first 16 KiB and 200 lines per stream,
whichever boundary is reached first. Counts use UTF-8 bytes and logical lines
(LF, CRLF, or standalone CR); a preview never cuts a Unicode scalar or CRLF
pair. A limited display does not mean a limited capture. Search, compare, and
Copy result still use the full bounded capture. The browser cannot predict how
much output arbitrary code will generate.

- **Download result** exports the original, completed transcript. At up to
  64 KiB it requests a normal browser download. Above 64 KiB it uses the native
  file picker on compatible secure pages; one UTF-8 chunk is awaited at a time
  and the file only counts as saved after finalization. Cancelling before
  finalization requests an abort. If direct saving fails or is unavailable,
  the Playground does not silently copy, allocate a bigger Blob, or rerun.
- **Generate & Download TXT** cannot run with the pinned one-shot WASM
  compiler. It does not open a picker or execute source when selected.
  The compiler has a shared 1 MiB snapshot storage ceiling for stdout/stderr
  (including snapshot overhead) and separate print, work, and execution-time limits. A failed or cancelled run has no partial
  output. Use the Scarp CLI for output larger than browser capture limits.
- This feature does not measure the device's free disk space, assume access to
  arbitrary files, use origin storage quota as a proxy for disk, or make a
  browser result available in another session.

### Optional managed JSPI build

The normal published WASM remains buffered. A locally staged, exact matching
managed WASM asset enables **Run with output choices** only in a secure browser
with JSPI and the native file-picker API. The current experiment accepts one
UTF-8 source file at most 32 KiB, no input or prompts, 64 MiB maximum WASM
linear memory, 1,000,000 selected output statements, a finite work limit,
and an 8 MiB experimental file limit. The browser cannot prove
actual free disk space; a picker, destination, or write failure cannot report
a completed file.

At the bounded prefix threshold, the same Wasm execution pauses before its
next output statement. **Generate & Download TXT** selects the destination in
that action and writes the prefix from byte zero before resuming. Once a file
is selected, the worker batches consecutive statements from the same stream
into 32 KiB chunks (an individual complete statement can be up to 64 KiB),
with at most one chunk waiting for its write receipt. **Keep
limited preview** stops and labels the retained prefix incomplete. Standard
Run/Check/Verify continue to use the original pinned bridge.

For a private integration test, place the exact verified optional
`scarp-managed-proof.wasm` asset (7,154,280 bytes, SHA-256
`ebf45cee0250a5ea1013d1a19c01a2305ba740f418cb18abf894d45ffea2060d`)
in `public/compiler/` and use
`SCARP_TEST_JSPI=1` when running `managed-js-pi-output.spec.ts` under a
supported Chromium. Those tests use a real OPFS file handle behind a test-only
picker selector; the OS picker itself is not qualified by automation.
Production optimization and hosted deployment are separate.

See [streaming capability design](output-streaming-design.md) for the integration
gates that a genuinely incremental browser execution would need to pass.
