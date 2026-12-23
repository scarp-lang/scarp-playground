import { useState } from 'react';
import { MAX_PROGRAM_INPUT_BYTES } from '../runner/limits';
import { measureUtf8 } from '../utf8';
import {
  addScenarioCase, appendTemplatedScenarios, comparisonPolicyLabels, isScenarioPolicy,
  MAX_SCENARIO_INPUT_TOTAL_BYTES, MAX_SCENARIO_LABEL_BYTES, MAX_SCENARIO_NOTE_BYTES,
  MAX_SCENARIO_ROWS, MAX_SCENARIO_TEMPLATE_VALUES_BYTES, MAX_SCENARIO_TITLE_BYTES,
  moveScenarioRow, SCENARIO_VALUE_MARKER, scenarioBudget, validateScenarioCatalog,
  type ScenarioCase, type ScenarioCatalog,
} from './catalog';

type Props = {
  catalog: ScenarioCatalog;
  selected: readonly string[];
  busy: boolean;
  currentInput: string;
  currentPrompts: boolean;
  onCatalog: (catalog: ScenarioCatalog) => void;
  onSelection: (ids: string[]) => void;
};

function byteLabel(value: string, max: number): string {
  const size = measureUtf8(value, max);
  if (size.ok) return size.bytes + ' / ' + max + ' UTF-8 bytes';
  return size.reason === 'invalid-unicode' ? 'Invalid text encoding' : 'Over ' + max + ' UTF-8 bytes';
}

function describePolicy(policy: ScenarioCatalog['policy']): string {
  if (policy === 'stdout-only') {
    return 'Compare successful standard output exactly. Ignore standard error only for successful runs.';
  }
  if (policy === 'outcome-only') {
    return 'Compare success versus compiler diagnostic and diagnostic codes. Ignore successful output.';
  }
  return 'Compare both successful streams exactly, including CRLF, whitespace, and the final newline.';
}

export function ScenarioDraftEditor({
  catalog, selected, busy, currentInput, currentPrompts, onCatalog, onSelection,
}: Props) {
  const [templateVisible,setTemplateVisible] = useState(false);
  const [prefix,setPrefix] = useState('Value');
  const [template,setTemplate] = useState(SCENARIO_VALUE_MARKER + '\n');
  const [values,setValues] = useState('');
  const [templatePrompts,setTemplatePrompts] = useState(false);
  const [message,setMessage] = useState('');

  const checked = validateScenarioCatalog(catalog);
  const footprint = checked.ok ? scenarioBudget(checked.value) : null;
  const rows = catalog.cases;
  const ids = new Set(selected);
  const selectedRows = rows.filter(row=>ids.has(row.id));
  const allSelected = selectedRows.length === rows.length;
  const capacity = MAX_SCENARIO_ROWS - rows.length;

  function updateRow(id: string, patch: Partial<Pick<ScenarioCase, 'label' | 'stdin' | 'prompts'>>) {
    if (busy) return;
    onCatalog({ ...catalog, cases: rows.map(row=>row.id === id ? { ...row, ...patch } : row) });
    setMessage('');
  }

  function add(copyInput: boolean) {
    if (busy) return;
    const out = addScenarioCase(catalog,copyInput ? {stdin:currentInput,prompts:currentPrompts} : undefined);
    if (!out.ok) {
      setMessage(out.error);
      return;
    }
    const row = out.value.cases.at(-1)!;
    onCatalog(out.value);
    onSelection([...selected, row.id]);
    setMessage(copyInput ? 'Added the current buffered input as an explicit scenario.' : 'Added a blank scenario.');
  }

  function remove(id: string) {
    if (busy || rows.length < 2) return;
    onCatalog({ ...catalog, cases: rows.filter(row=>row.id !== id) });
    onSelection(selected.filter(value=>value !== id));
    setMessage('Removed that scenario from the draft.');
  }

  function move(id: string, offset: -1 | 1) {
    if (busy) return;
    const out = moveScenarioRow(catalog,id,offset);
    if (!out.ok) setMessage(out.error);
    else {
      onCatalog(out.value);
      setMessage('Changed execution order without changing case identities.');
    }
  }

  function generate() {
    if (busy) return;
    const out = appendTemplatedScenarios(catalog, {
      labelPrefix: prefix, stdinTemplate: template, values, prompts: templatePrompts,
    });
    if (!out.ok) {
      setMessage(out.error);
      return;
    }
    const existing = new Set(rows.map(row=>row.id));
    const fresh = out.value.cases.filter(row=>!existing.has(row.id));
    onCatalog(out.value);
    onSelection([...selected,...fresh.map(row=>row.id)]);
    setMessage('Added ' + fresh.length + ' buffered-input rows. No source files were rewritten.');
  }

  return (
    <section className="scenario-card" aria-label="Draft input scenarios">
      <header className="scenario-card-heading">
        <div>
          <h3>Draft input scenarios</h3>
          <p>Inputs and prompt flags are given separately to each run. No terminal or host access is granted.</p>
        </div>
        <span className="scenario-badge">{rows.length} / {MAX_SCENARIO_ROWS} cases</span>
      </header>
      <fieldset className="scenario-basic" disabled={busy}>
        <legend>Comparison policy</legend>
        <div className="scenario-fields">
          <label className="scenario-field">Catalog title
            <input value={catalog.title} maxLength={MAX_SCENARIO_TITLE_BYTES}
              onChange={e=>onCatalog({...catalog,title:e.target.value})} />
          </label>
          <label className="scenario-field">Compare
            <select value={catalog.policy} onChange={e=>{
              if (isScenarioPolicy(e.target.value)) onCatalog({...catalog,policy:e.target.value});
            }}>
              {Object.entries(comparisonPolicyLabels).map(([id,label])=><option key={id} value={id}>{label}</option>)}
            </select>
          </label>
        </div>
        <label className="scenario-field">Optional local catalog note
          <textarea rows={2} value={catalog.note} maxLength={MAX_SCENARIO_NOTE_BYTES}
            onChange={e=>onCatalog({...catalog,note:e.target.value})} />
        </label>
        <p className="scenario-help">{describePolicy(catalog.policy)}
          {' '}Compiler errors compare by code where available. Worker failures are inconclusive.</p>
      </fieldset>
      <div className="scenario-actions">
        <button type="button" disabled={busy || capacity <= 0} onClick={()=>add(false)}>Add blank case</button>
        <button type="button" disabled={busy || capacity <= 0} onClick={()=>add(true)}>Add current input</button>
        <button type="button" disabled={busy} aria-expanded={templateVisible}
          onClick={()=>setTemplateVisible(!templateVisible)}>
          {templateVisible ? 'Hide template entry' : 'Generate buffered-input cases'}
        </button>
        <button type="button" disabled={busy} onClick={()=>onSelection(allSelected ? [] : rows.map(row=>row.id))}>
          {allSelected ? 'Clear selection' : 'Select every case'}
        </button>
      </div>
      {templateVisible && (
        <fieldset className="scenario-template" disabled={busy}>
          <legend>Expand one literal value per line</legend>
          <p>Use exactly one {SCENARIO_VALUE_MARKER} marker in stdin. Each nonempty value line becomes one
            scenario. Space, quotes and dollar signs are literal. No Scarp source is interpolated.</p>
          <div className="scenario-fields">
            <label className="scenario-field">Generated label prefix
              <input value={prefix} maxLength={MAX_SCENARIO_LABEL_BYTES - 4}
                onChange={e=>setPrefix(e.target.value)} />
            </label>
            <label className="scenario-inline-check">
              <input type="checkbox" checked={templatePrompts} onChange={e=>setTemplatePrompts(e.target.checked)} />
              Enable buffered prompts in generated cases
            </label>
            <label className="scenario-field">Buffered input template
              <textarea rows={3} value={template} maxLength={MAX_PROGRAM_INPUT_BYTES}
                onChange={e=>setTemplate(e.target.value)} spellCheck={false} />
            </label>
            <label className="scenario-field">Values, one per line
              <textarea rows={3} value={values} maxLength={MAX_SCENARIO_TEMPLATE_VALUES_BYTES}
                onChange={e=>setValues(e.target.value)} spellCheck={false} />
            </label>
          </div>
          <p>Remaining case capacity: {capacity}.</p>
          <button type="button" disabled={capacity <= 0} onClick={generate}>Append generated cases</button>
        </fieldset>
      )}
      <ol className="scenario-drafts">
        {rows.map((row,index) => (
          <li key={row.id}>
            <fieldset disabled={busy} className="scenario-row">
              <legend>Case {index + 1}</legend>
              <div className="scenario-actions">
                <label className="scenario-inline-check">
                  <input type="checkbox" checked={ids.has(row.id)}
                    onChange={e=>onSelection(e.target.checked ? [...selected,row.id] : selected.filter(id=>id!==row.id))} />
                  Include this case
                </label>
                <button type="button" disabled={index === 0}
                  aria-label={'Move case ' + (index+1) + ' earlier'} onClick={()=>move(row.id,-1)}>Earlier</button>
                <button type="button" disabled={index + 1 === rows.length}
                  aria-label={'Move case ' + (index+1) + ' later'} onClick={()=>move(row.id,1)}>Later</button>
                <button type="button" disabled={rows.length < 2}
                  aria-label={'Remove case ' + (index+1)} onClick={()=>remove(row.id)}>Remove</button>
              </div>
              <div className="scenario-fields">
                <label className="scenario-field">Case label
                  <input value={row.label} maxLength={MAX_SCENARIO_LABEL_BYTES}
                    onChange={e=>updateRow(row.id,{label:e.target.value})} />
                </label>
                <label className="scenario-inline-check">
                  <input type="checkbox" checked={row.prompts}
                    onChange={e=>updateRow(row.id,{prompts:e.target.checked})} />
                  Allow buffered prompts
                </label>
              </div>
              <label className="scenario-field">Buffered stdin
                <textarea rows={2} value={row.stdin} maxLength={MAX_PROGRAM_INPUT_BYTES}
                  spellCheck={false} onChange={e=>updateRow(row.id,{stdin:e.target.value})} />
              </label>
              <p className="scenario-help">{byteLabel(row.stdin, MAX_PROGRAM_INPUT_BYTES)}.</p>
            </fieldset>
          </li>
        ))}
      </ol>
      {footprint ? (
        <p>{selectedRows.length} selected case(s), up to {selectedRows.length * 2} serial worker runs.
          {' '}{footprint.inputBytes} / {MAX_SCENARIO_INPUT_TOTAL_BYTES} total input bytes across the catalog.</p>
      ) : <p role="status">{checked.ok ? '' : checked.error}</p>}
      <p className="scenario-status" role="status">{message}</p>
    </section>
  );
}
