import { usePlayback } from './usePlayback';
import { useId, useMemo, useRef, useState } from 'react';
import { ArrowRight, CircleX, FlaskConical, RotateCcw, Route, SlidersHorizontal, Undo2 } from 'lucide-react';
import { buildRehearsal, type AppEdge, type AppNode, type WorkflowSpec } from '@tiphys/workflow-domain';
import { Button } from '@tiphys/ui-platform';
import { blockReason, RehearsalGraph, seconds, StateIcon, stateAt } from './RehearsalGraph';
import { RunTimeline } from './RunTimeline';

type RehearsalProps = {
  nodes: AppNode[];
  edges: AppEdge[];
  spec: WorkflowSpec;
  starter: boolean;
  initialFailure?: string;
  onOpen?: (node: AppNode) => void;
};

export function Rehearsal({ nodes, edges, spec, starter, initialFailure, onOpen }: RehearsalProps) {
  const [durations, setDurations] = useState(new Map<string, number>());
  const [failedId, setFailedId] = useState(() => nodes.find((node) => node.id === initialFailure)?.id);
  const source = spec.editorSource;
  const isDag = !source || source.entrypointKind === 'dag';
  const entry = source?.document.spec?.templates?.find((template: { name: string }) => template.name === spec.entrypoint);
  const initialFailFast = isDag && entry?.dag?.failFast !== false;
  const [failFast, setFailFast] = useState(initialFailFast);
  const initialLimit = Number(spec.parallelism) > 0 ? Number(spec.parallelism) : undefined;
  const [parallelism, setParallelism] = useState(initialLimit);
  const [selectedId, setSelectedId] = useState(failedId ?? nodes[0].id);
  const [showPath, setShowPath] = useState(false);
  const labels = useMemo(() => new Map(nodes.map((node) => [node.id, node.data.label])), [nodes]);
  const baseline = useMemo(
    () => buildRehearsal(nodes, edges, { parallelism: initialLimit }),
    [nodes, edges, initialLimit],
  );
  const changed = !!failedId || durations.size > 0 || parallelism !== initialLimit || failFast !== initialFailFast;
  const plan = useMemo(
    () => (changed ? buildRehearsal(nodes, edges, { durations, failedId, failFast, parallelism }) : baseline),
    [nodes, edges, durations, failedId, failFast, parallelism, baseline, changed],
  );
  const { time, playing, seek, toggle } = usePlayback(plan.duration);
  const selected = nodes.find((node) => node.id === selectedId) ?? nodes[0];
  const step = plan.steps.find((item) => item.id === selected.id)!;
  const original = baseline.steps.find((item) => item.id === selected.id)!;
  const duration = durations.get(selected.id) ?? original.duration;
  const delta = Number((plan.duration - baseline.duration).toFixed(3));
  const blocked = useMemo(() => plan.steps.filter((item) => item.outcome === 'blocked'), [plan]);
  const deadline = Number(spec.activeDeadlineSeconds);

  // Recompute the whole schedule. A faster branch can still wait at the same join.
  const shorter = Number((duration / 2).toFixed(3));
  const fasterStep = useMemo(() => {
    if (failedId || !shorter || shorter >= duration) return null;
    const test = new Map(durations).set(selected.id, shorter);
    return buildRehearsal(nodes, edges, { durations: test, parallelism });
  }, [nodes, edges, durations, selected.id, shorter, duration, failedId, parallelism]);
  const compareLimit = useMemo(() => {
    if (failedId) return null;
    const unlimited = parallelism ? buildRehearsal(nodes, edges, { durations }) : plan;
    if (unlimited.peak === 1) return null;
    return plan.duration > unlimited.duration
      ? { limit: undefined, duration: unlimited.duration }
      : { limit: 1, duration: plan.steps.reduce((total, item) => total + item.duration, 0) };
  }, [nodes, edges, durations, plan, failedId, parallelism]);

  function changeDuration(value?: number) {
    seek(null);
    const next = new Map(durations);
    if (value && value !== original.duration) next.set(selected.id, value);
    else next.delete(selected.id);
    setDurations(next);
  }

  function changeLimit(value?: number) {
    seek(null);
    setParallelism(value);
  }

  function changeFailure(id?: string) {
    seek(null);
    setFailedId(id);
  }

  function reset() {
    seek(null);
    setFailedId(undefined);
    setDurations(new Map());
    setParallelism(initialLimit);
    setFailFast(initialFailFast);
    setShowPath(false);
  }

  return (
    <div className="rh-workspace rh-theme custom-scrollbar">
      <div className="rh-stage">
        <header className="rh-header">
          <div>
            <h2>
              <FlaskConical size={17} />
              {starter ? 'Starter rehearsal' : 'Local rehearsal'}
            </h2>
            <p>Tiphys estimates timing in your browser. No tasks run on Argo.</p>
          </div>
          <Button size="sm" variant="outline" aria-pressed={showPath} onClick={() => setShowPath(!showPath)}>
            <Route size={14} /> Critical path
          </Button>
        </header>
        <div className="rh-canvas">
          <RehearsalGraph
            nodes={nodes}
            edges={edges}
            plan={plan}
            time={time}
            selectedId={selected.id}
            onSelect={setSelectedId}
            showPath={showPath}
          />
        </div>
        <RunTimeline
          {...{ plan, baseline, time, playing, labels, showPath }}
          selectedId={selected.id}
          onSelect={setSelectedId}
          onSeek={seek}
          onToggle={toggle}
        />
      </div>

      <aside className="rh-inspector custom-scrollbar" aria-label="Rehearsal settings">
        <div className="rh-heading">
          <h3>
            <SlidersHorizontal size={15} /> Scenario
          </h3>
          <Button
            size="sm"
            variant="ghost"
            aria-label="Reset scenario"
            disabled={!changed && !showPath}
            onClick={reset}
          >
            <RotateCcw size={13} />
            Reset
          </Button>
        </div>
        <section className="rh-section">
          <div className="rh-result" aria-live="polite">
            <span>Estimated time</span>
            <div>
              <output aria-label="Scenario duration">{seconds(plan.duration)}</output>
              {failedId ? (
                <span className="rh-failure">Simulated failure</span>
              ) : (
                delta !== 0 && (
                  <span>
                    {seconds(Math.abs(delta))} {delta > 0 ? 'slower' : 'faster'}
                  </span>
                )
              )}
            </div>
            <p>
              Baseline {seconds(baseline.duration)} · Peak of {plan.peak} {plan.peak === 1 ? 'step' : 'parallel steps'}
            </p>
            {failedId ? (
              <p className="rh-failure">
                {blocked.length === 0
                  ? `No other steps depend on ${labels.get(failedId)}.`
                  : blocked.length === 1
                    ? `A failure in ${labels.get(failedId)} blocks ${labels.get(blocked[0].id)}.`
                    : `A failure in ${labels.get(failedId)} blocks ${blocked.length} steps.`}
              </p>
            ) : (
              deadline > 0 && (
                <p className={plan.duration > deadline ? 'rh-failure' : ''}>
                  {seconds(Math.abs(deadline - plan.duration))} {plan.duration > deadline ? 'over' : 'before'} the{' '}
                  {seconds(deadline)} deadline
                </p>
              )
            )}
          </div>
          <NumberField label="Parallel steps" value={parallelism} placeholder="Unlimited" onChange={changeLimit} />
          {failedId && isDag && (
            <>
              <label className="mt-4 flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={failFast}
                  onChange={(event) => {
                    seek(null);
                    setFailFast(event.target.checked);
                  }}
                />
                Fail fast
              </label>
              <p>{failFast ? 'Running tasks finish. No new tasks start.' : 'Independent branches can start new tasks.'}</p>
              {failFast !== initialFailFast && (
                <p>The workflow has fail fast {initialFailFast ? 'on' : 'off'}. This change only affects the rehearsal.</p>
              )}
            </>
          )}
          {compareLimit && (
            <Comparison
              label={compareLimit.limit === 1 ? 'Try one at a time' : 'Try unlimited'}
              onClick={() => changeLimit(compareLimit.limit)}
              delta={compareLimit.duration - plan.duration}
            />
          )}
        </section>

        <section className="rh-section" aria-label="Selected step">
          <div className="rh-step-title" data-state={stateAt(step, time)}>
            <StateIcon state={stateAt(step, time)} size={17} />
            <h3>{selected.data.label}</h3>
          </div>
          <p>
            {step.blockedBy
              ? `${blockReason(step, labels)}.`
              : `Starts at ${seconds(step.start)}. ${step.outcome === 'failed' ? 'Fails' : 'Ends'} at ${seconds(step.end)}.`}
          </p>
          <NumberField
            key={selected.id}
            label="Duration in seconds"
            value={duration}
            placeholder={String(original.duration)}
            fractional
            disabled={step.outcome === 'blocked'}
            onChange={changeDuration}
          />
          {fasterStep && (
            <Comparison
              label={`Try ${seconds(shorter)}`}
              onClick={() => changeDuration(shorter)}
              delta={fasterStep.duration - plan.duration}
            />
          )}
          <Button
            variant="outline"
            className="mt-4 w-full"
            onClick={() => changeFailure(selected.id === failedId ? undefined : selected.id)}
          >
            {selected.id === failedId ? (
              <>
                <Undo2 size={14} />
                Restore step
              </>
            ) : (
              <>
                <CircleX size={14} className="rh-failure" />
                Fail step
              </>
            )}
          </Button>
          {failedId && selected.id !== failedId && (
            <p className="mt-2">
              This replaces the failure at {labels.get(failedId)}.{' '}
              <button type="button" className="rh-restore" onClick={() => changeFailure()}>
                Restore {labels.get(failedId)}
              </button>
            </p>
          )}
        </section>

        <section className="rh-section rh-notes">
          {showPath && <p>Highlighted steps determine the finish time. Tiphys shows one path if several tie.</p>}
          {(blocked.length > 0 || delta !== 0 || durations.size > 0) && <p>Dashed bars show the original schedule.</p>}
          <p>Leaving the rehearsal clears your changes. Your draft stays intact.</p>
          <details>
            <summary>How estimates work</summary>
            <p>Each step runs once after all its dependencies succeed.</p>
            <p>
              Tiphys uses sample durations by step type and any fixed suspension times. It skips retries, loops,
              conditions and Argo scheduling rules. Deadlines only affect the comparison.
            </p>
            <p>Tiphys uses the graph in the editor. Apply any YAML edits before you rehearse them.</p>
          </details>
        </section>
        {onOpen && (
          <div className="rh-open">
            <Button className="w-full" variant={starter ? 'default' : 'outline'} onClick={() => onOpen(selected)}>
              {starter ? 'Try starter pipeline' : 'Open step in editor'} <ArrowRight size={14} />
            </Button>
          </div>
        )}
      </aside>
    </div>
  );
}

function Comparison({ label, onClick, delta }: { label: string; onClick: () => void; delta: number }) {
  const change = Math.round(delta * 1000) / 1000;
  return (
    <button type="button" className="rh-compare" onClick={onClick}>
      <span>{label}</span>
      <span>
        {change === 0 ? 'Same finish time' : `${seconds(Math.abs(change))} ${change < 0 ? 'faster' : 'slower'} overall`}
      </span>
    </button>
  );
}

// Allow a temporarily blank field while the user replaces a number.
function NumberField({
  label,
  value,
  placeholder,
  fractional,
  disabled,
  onChange,
}: {
  label: string;
  value?: number;
  placeholder: string;
  fractional?: boolean;
  disabled?: boolean;
  onChange: (value?: number) => void;
}) {
  const errorId = useId();
  const previous = useRef(value);
  const [input, setInput] = useState<string>();
  const [invalid, setInvalid] = useState(false);

  return (
    <>
      <label className="rh-field">
        {label}
        <input
          type="number"
          disabled={disabled}
          min={fractional ? 0.001 : 1}
          max={Number.MAX_SAFE_INTEGER}
          step={fractional ? 0.001 : 1}
          value={input ?? value ?? ''}
          placeholder={placeholder}
          aria-invalid={invalid}
          aria-describedby={invalid ? errorId : undefined}
          onFocus={() => { previous.current = value; }}
          onBlur={() => {
            setInput(undefined);
            setInvalid(false);
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            onChange(previous.current);
            setInput(undefined);
            setInvalid(false);
          }}
          onChange={(event) => {
            const field = event.currentTarget;
            setInput(field.value);
            setInvalid(!field.validity.valid);
            if (field.validity.valid) onChange(field.value === '' ? undefined : field.valueAsNumber);
          }}
        />
      </label>
      {invalid && (
        <p id={errorId} role="alert" className="rh-failure">
          {fractional ? 'Enter at least 0.001 seconds with up to three decimal places.' : 'Enter a whole number of 1 or more.'}
        </p>
      )}
    </>
  );
}
