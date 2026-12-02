import { useEffect, useRef } from 'react';
// Editor-only Monaco: do not register unrelated language packs.
import 'monaco-editor/esm/vs/editor/editor.all.js';
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js';
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import { diagnosticLocations, sourceLocationToEditorRange } from './diagnostics';
import { editorCompletionHints } from './editor-completions';
import { SCARP_NUMBER_TOKEN } from './scarp-number-token';
import { referenceDecorationsForFile } from './navigation/reference-view';
import type { ReferenceSite } from './navigation/references';
import type { CompilerDiagnostic } from './runner/types';
import { editorViewOptions, editorModelOptions, type EditorPreferences } from './editor-preferences';

const environment = globalThis as typeof globalThis & {
  MonacoEnvironment?: { getWorker: () => Worker };
};
environment.MonacoEnvironment = { getWorker: () => new EditorWorker() };

monaco.languages.register({ id: 'scarp' });
// Monaco's native line-comment command requires the language's comment syntax.
// Scarp alpha.8 supports // comments, but not /* ... */ block comments.
monaco.languages.setLanguageConfiguration('scarp', {
  comments: { lineComment: '//' },
  brackets: [['{', '}'], ['[', ']'], ['(', ')']],
  autoClosingPairs: [
    { open: '{', close: '}' },
    { open: '[', close: ']' },
    { open: '(', close: ')' },
    { open: '"', close: '"', notIn: ['string', 'comment'] },
  ],
  surroundingPairs: [
    { open: '{', close: '}' },
    { open: '[', close: ']' },
    { open: '(', close: ')' },
    { open: '"', close: '"' },
  ],
});
monaco.languages.setMonarchTokensProvider('scarp', {
  keywords: [
    'bind', 'var', 'funcra', 'pure', 'pub', 'return', 'if', 'elif', 'else', 'while',
    'repeat', 'as', 'break', 'continue', 'import', 'and', 'or', 'not', 'true',
    'false', 'assert', 'integer', 'float', 'boolean', 'string', 'unit', 'vector', 'tile',
    'tensor', 'i8', 'u8', 'i16', 'u16', 'i32', 'u32', 'i64', 'u64', 'i128', 'u128',
    'isize', 'usize', 'Integral', 'Bitwise', 'Numeric', 'Comparable',
    'to_i8', 'to_u8', 'to_i16', 'to_u16', 'to_i32', 'to_u32', 'to_i64', 'to_u64',
    'to_i128', 'to_u128', 'to_isize', 'to_usize', 'to_integer',
    'wrapping_add', 'wrapping_sub', 'wrapping_mul', 'saturating_add', 'saturating_sub', 'saturating_mul',
    'overflowing_add', 'overflowing_sub', 'overflowing_mul',
    'matmul', 'tensor_sum', 'tensor_sum_axis', 'tensor_reshape', 'tensor_transpose',
    'tensor_broadcast', 'tensor_concat', 'tensor_item', 'tensor_square', 'tensor_value_grad',
    'tensor_sgd', 'tensor_tanh', 'tensor_sigmoid', 'tensor_sigmoid_backward',
    'tensor_tanh_backward', 'tensor_matmul_backward', 'value_grad', 'scalar_square', 'scalar_exp',
    'needs', 'ensures', 'tuple', 'bigint', 'bigint_from_integer',
    'bigint_to_integer', 'bigint_abs', 'read_line', 'text_to_integer', 'text_to_float',
    'integer_to_text', 'float_to_text', 'text_trim', 'text_replace',
    'println', 'print', 'write', 'eprint', 'ewrite',
    'try_read_line', 'read_line_or', 'input', 'ask', 'ask_or',
    'input_integer', 'input_float', 'input_bigint', 'flush_stdout', 'flush_stderr',
    'bigint_pow', 'bigint_gcd', 'bigint_lcm', 'bigint_sqrt', 'bigint_bit_length',
    'bigint_to_text', 'bigint_from_radix', 'bigint_to_radix', 'bigint_and',
    'bigint_or', 'bigint_xor', 'bigint_not', 'bigint_shl', 'bigint_shr',
    'bigint_pow_mod', 'bigint_divmod',
    'bigint_pow_big', 'bigint_pow_mod_big', 'bigint_factorial',
    'bigint_fibonacci', 'bigint_binomial', 'bigint_permutation',
    'bigint_next_prime', 'bigint_is_perfect_square', 'bigint_is_power_of_two',
    'bigint_reverse', 'bigint_is_palindrome', 'bigint_min',
    'bigint_max', 'bigint_mod_inverse', 'bigint_is_prime',

    'decimal', 'decimal_abs', 'decimal_from_integer', 'decimal_to_integer',
    'decimal_to_text', 'decimal_round', 'decimal_format', 'decimal_div_rounded',
    'input_decimal',
    'record', 'variant', 'new', 'match', 'on', 'case', 'option', 'result',
    'list', 'map', 'list_len', 'list_push', 'list_set', 'list_remove',
    'map_len', 'map_contains', 'map_get_or', 'map_set', 'map_remove',
    'map_keys', 'map_values',
    'median', 'quantile', 'text_lower', 'text_upper', 'text_reverse',
    'text_from_codepoint', 'text_rfind', 'text_count',
    'bits_count_ones', 'bits_leading_zeros', 'bits_trailing_zeros',
    'bits_reverse', 'bits_swap_bytes', 'bits_rotate_left', 'bits_rotate_right',
    'integer_abs', 'integer_sign', 'integer_gcd', 'integer_hcf', 'integer_lcm',
    'array', 'array_len', 'array_get_or', 'array_set', 'array_concat', 'softplus',
  ],
  tokenizer: {
    root: [
      [/\/\/.*$/, 'comment'],
      [/"""/, 'string', '@multiline'],
      [/r"[^"]*"/, 'string'],
      [/r"[^"]*$/, 'string'],
      [/"([^"\\]|\\.)*"/, 'string'],
      [/"([^"\\]|\\.)*\\?$/, 'string'],
      [SCARP_NUMBER_TOKEN, 'number'],
      [/[a-zA-Z_][\w]*/, { cases: { '@keywords': 'keyword', '@default': 'identifier' } }],
      [/[{}()[\]]/, '@brackets'],
      [new RegExp('[+*/%=<>!&|:?-]+'), 'operator'],
    ],
    multiline: [
      [/"""/, 'string', '@pop'],
      [/[^"]+/, 'string'],
      [/"/, 'string'],
    ],
  },
});

const MARKER_OWNER = 'scarp-compiler';

function modelUri(path: string): monaco.Uri {
  // Validated relative .srp paths have no traversal. These are virtual files.
  return monaco.Uri.from({ scheme: 'inmemory', authority: 'scarp', path: '/' + path });
}

interface Props {
  path: string;
  files: Record<string, string>;
  dark: boolean;
  diagnostic: CompilerDiagnostic | null | undefined;
  onChange: (path: string, source: string) => void;
  onCursorMove?: (path: string, line: number, column: number) => void;
  onNavigate: (path: string, line: number, column: number, source: string) => void;
  onFindReferences: (path: string, line: number, column: number, source: string) => void;
  onRename: (path: string, line: number, column: number, source: string) => void;
  navigationTarget: { path: string; line: number; column: number; sequence: number } | null;
  navigationTrigger: number;
  referenceTrigger: number;
  renameTrigger: number;
  commentTrigger: number;
  preferences: EditorPreferences;
  referenceSites: ReadonlyArray<ReferenceSite> | null;
  selectedReferenceIndex: number;
}

export function ScarpEditor({ path, files, dark, diagnostic, onChange, onNavigate, onFindReferences, navigationTarget, navigationTrigger, referenceTrigger, renameTrigger, commentTrigger, preferences, referenceSites, selectedReferenceIndex, onRename, onCursorMove }: Props) {
  const container = useRef<HTMLDivElement | null>(null);
  const editor = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const models = useRef(new Map<string, monaco.editor.ITextModel>());
  const views = useRef(new Map<string, monaco.editor.ICodeEditorViewState | null>());
  const referenceDecorations = useRef<monaco.editor.IEditorDecorationsCollection | null>(null);
  const activePath = useRef(path);
  const filesRef = useRef(files);
  filesRef.current = files;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onCursorMoveRef = useRef(onCursorMove);
  onCursorMoveRef.current = onCursorMove;
  const lastNavigationTrigger = useRef(navigationTrigger);
  const lastReferenceTrigger = useRef(referenceTrigger);
  const lastRenameTrigger = useRef(renameTrigger);
  const lastCommentTrigger = useRef(commentTrigger);
  const onFindReferencesRef = useRef(onFindReferences);
  onFindReferencesRef.current = onFindReferences;
  const onRenameRef = useRef(onRename);
  onRenameRef.current = onRename;
  const onNavigateRef = useRef(onNavigate);
  onNavigateRef.current = onNavigate;

  useEffect(() => {
    if (!container.current) return;
    const initial = monaco.editor.createModel(files[path] ?? '', 'scarp', modelUri(path));
    initial.updateOptions(editorModelOptions(preferences));
    models.current.set(path, initial);
    activePath.current = path;
    const instance = monaco.editor.create(container.current, {
      model: initial,
      theme: dark ? 'vs-dark' : 'vs',
      ...editorViewOptions(preferences),
      detectIndentation: false,
      scrollBeyondLastLine: false,
      automaticLayout: true,
      ...editorModelOptions(preferences),
      padding: { top: 18 },
      fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace',
    });
    editor.current = instance;
    referenceDecorations.current = instance.createDecorationsCollection();
    // Compiler-backed definition lookup, never a Monaco regex or JS symbol guess.
    instance.addCommand(monaco.KeyCode.F12, () => {
      const position = instance.getPosition();
      if (position) onNavigateRef.current(
        activePath.current, position.lineNumber, position.column, instance.getValue(),
      );
    });
    instance.addCommand(monaco.KeyMod.Shift | monaco.KeyCode.F12, () => {
      const position = instance.getPosition();
      if (position) onFindReferencesRef.current(
        activePath.current, position.lineNumber, position.column, instance.getValue(),
      );
    });
    // Ctrl+/ (Cmd+/ on macOS) toggles the current or selected lines using
    // Monaco's native undoable comment action. This preserves indentation,
    // selection, and per-module undo history rather than rewriting source in React.
    instance.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Slash, () => {
      void instance.getAction('editor.action.commentLine')?.run();
    });
    // F2 resolves the selected token with the Rust compiler before any edit.
    instance.addCommand(monaco.KeyCode.F2, () => {
      const position = instance.getPosition();
      if (position) onRenameRef.current(
        activePath.current, position.lineNumber, position.column, instance.getValue(),
      );
    });
    const completionProvider = monaco.languages.registerCompletionItemProvider('scarp', {
      triggerCharacters: ['"', '/', '.'],
      provideCompletionItems: (model, position) => {
        // Only suggest source files belonging to this mounted Playground editor.
        if (model.uri.scheme !== 'inmemory' || model.uri.authority !== 'scarp' ||
            model.uri.path !== '/' + activePath.current ||
            !Object.hasOwn(filesRef.current, activePath.current)) {
          return { suggestions: [] };
        }
        const prefix = model.getLineContent(position.lineNumber).slice(0, position.column - 1);
        const precedingSource = model.getValueInRange({
          startLineNumber: 1, startColumn: 1,
          endLineNumber: position.lineNumber, endColumn: 1,
        });
        const hints = editorCompletionHints(prefix, activePath.current, filesRef.current, precedingSource);
        return {
          suggestions: hints.map((hint) => ({
            label: hint.label,
            kind: hint.kind === 'file'
              ? monaco.languages.CompletionItemKind.File
              : monaco.languages.CompletionItemKind.Snippet,
            insertText: hint.insertText,
            insertTextRules: hint.kind === 'snippet'
              ? monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet
              : undefined,
            detail: hint.detail,
            range: new monaco.Range(
              position.lineNumber, position.column - hint.replaceLength,
              position.lineNumber, position.column,
            ),
          })),
        };
      },
    });
    const cursorListener = instance.onDidChangeCursorPosition(event => {
      onCursorMoveRef.current?.(activePath.current, event.position.lineNumber, event.position.column);
    });
    const initialPosition = instance.getPosition();
    if (initialPosition) onCursorMoveRef.current?.(
      activePath.current, initialPosition.lineNumber, initialPosition.column,
    );
    const listener = instance.onDidChangeModelContent(() => {
      // Immediately hide stale symbol locations before React commits the edit.
      referenceDecorations.current?.clear();
      const currentFile = activePath.current;
      onChangeRef.current(currentFile, instance.getValue());
    });
    return () => {
      listener.dispose();
      cursorListener.dispose();
      completionProvider.dispose();
      referenceDecorations.current?.clear();
      referenceDecorations.current = null;
      instance.dispose();
      for (const model of models.current.values()) {
        monaco.editor.setModelMarkers(model, MARKER_OWNER, []);
        model.dispose();
      }
      models.current.clear();
      views.current.clear();
      editor.current = null;
    };
    // Models and editor are intentionally owned for the entire mounted workspace.
  }, []);

  useEffect(() => {
    const instance = editor.current;
    if (!instance) return;

    // New tabs become independent Monaco text models (and independent undo stacks).
    for (const [file, source] of Object.entries(files)) {
      if (!models.current.has(file)) {
        const model = monaco.editor.createModel(source, 'scarp', modelUri(file));
        model.updateOptions(editorModelOptions(preferences));
        models.current.set(file, model);
      }
    }

    // Existing models own live text and undo history. React state commits can
    // arrive after a later Monaco keystroke; feeding an older source prop into
    // model.setValue here would destroy undo history and can overwrite edits.
    // New files are created above. External workspace replacements intentionally
    // remount this component via its key in App.tsx.

    const next = models.current.get(path);
    if (next && instance.getModel() !== next) {
      views.current.set(activePath.current, instance.saveViewState());
      instance.setModel(next);
      const saved = views.current.get(path);
      if (saved) instance.restoreViewState(saved);
    }
    activePath.current = path;
    const position = instance.getPosition();
    if (position) onCursorMoveRef.current?.(path, position.lineNumber, position.column);

    // Removed workspaces/modules must not leave Monaco models or decorations alive.
    for (const [file, model] of models.current) {
      if (Object.hasOwn(files, file)) continue;
      if (instance.getModel() === model) instance.setModel(null);
      monaco.editor.setModelMarkers(model, MARKER_OWNER, []);
      model.dispose();
      models.current.delete(file);
      views.current.delete(file);
    }
  }, [files, path, preferences]);

  useEffect(() => {
    const collection = referenceDecorations.current;
    if (!collection) return;
    const source = files[path];
    // Only the currently visible editor model receives decorations. Tab switches
    // rebuild from immutable compiler locations; no stale model decoration IDs.
    if (source === undefined) {
      collection.clear();
      return;
    }
    const matches = referenceDecorationsForFile(
      referenceSites, path, source, selectedReferenceIndex,
    );
    collection.set(matches.map(({ range, active, kind }) => ({
      range: new monaco.Range(
        range.startLineNumber, range.startColumn,
        range.endLineNumber, range.endColumn,
      ),
      options: {
        inlineClassName: active ? 'scarp-reference-current' : 'scarp-reference-match',
        hoverMessage: { value: active ? 'Selected Scarp ' + kind : 'Scarp ' + kind },
      },
    })));
  }, [referenceSites, selectedReferenceIndex, files, path]);

  useEffect(() => {
    const locations = diagnosticLocations(diagnostic);
    for (const [file, model] of models.current) {
      const source = files[file];
      const markers: monaco.editor.IMarkerData[] = [];
      if (source !== undefined) {
        for (const item of locations) {
          if (item.location.path !== file) continue;
          const range = sourceLocationToEditorRange(source, item.location);
          if (!range) continue;
          markers.push({
            ...range,
            message: item.message,
            severity: item.isPrimary ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Info,
            source: 'Scarp compiler',
            code: item.isPrimary ? diagnostic?.code ?? undefined : undefined,
          });
        }
      }
      monaco.editor.setModelMarkers(model, MARKER_OWNER, markers);
    }

    const primary = diagnostic?.primary;
    const instance = editor.current;
    if (primary && primary.path === path && instance) {
      const range = sourceLocationToEditorRange(files[path] ?? '', primary);
      if (range) instance.revealRangeInCenter(new monaco.Range(
        range.startLineNumber, range.startColumn, range.endLineNumber, range.endColumn,
      ));
    }
  }, [diagnostic, files, path]);

  useEffect(() => {
    if (navigationTrigger === lastNavigationTrigger.current) return;
    lastNavigationTrigger.current = navigationTrigger;
    const instance = editor.current;
    const position = instance?.getPosition();
    if (instance && position) onNavigateRef.current(
      activePath.current, position.lineNumber, position.column, instance.getValue(),
    );
  }, [navigationTrigger]);

  useEffect(() => {
    if (referenceTrigger === lastReferenceTrigger.current) return;
    lastReferenceTrigger.current = referenceTrigger;
    const instance = editor.current;
    const position = instance?.getPosition();
    if (instance && position) onFindReferencesRef.current(
      activePath.current, position.lineNumber, position.column, instance.getValue(),
    );
  }, [referenceTrigger]);

  useEffect(() => {
    if (commentTrigger === lastCommentTrigger.current) return;
    lastCommentTrigger.current = commentTrigger;
    const instance = editor.current;
    if (!instance || !instance.getModel()) return;
    void instance.getAction('editor.action.commentLine')?.run().then(() => {
      if (editor.current === instance) instance.focus();
    });
  }, [commentTrigger]);

  useEffect(() => {
    editor.current?.updateOptions(editorViewOptions(preferences));
    for (const model of models.current.values()) model.updateOptions(editorModelOptions(preferences));
  }, [preferences]);

  useEffect(() => {
    if (renameTrigger === lastRenameTrigger.current) return;
    lastRenameTrigger.current = renameTrigger;
    const instance = editor.current;
    const position = instance?.getPosition();
    if (instance && position) onRenameRef.current(
      activePath.current, position.lineNumber, position.column, instance.getValue(),
    );
  }, [renameTrigger]);

  useEffect(() => {
    const instance = editor.current;
    if (!instance || !navigationTarget || navigationTarget.path !== path) return;
    instance.setPosition({ lineNumber: navigationTarget.line, column: navigationTarget.column });
    instance.revealPositionInCenter({ lineNumber: navigationTarget.line, column: navigationTarget.column });
    instance.focus();
  }, [navigationTarget, path]);

  useEffect(() => {
    monaco.editor.setTheme(dark ? 'vs-dark' : 'vs');
  }, [dark]);

  return <div ref={container} className="h-full min-h-[300px] w-full" aria-label={'Code editor: ' + path} />;
}
