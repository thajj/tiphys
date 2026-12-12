import { useLayoutEffect, useMemo, useRef, type KeyboardEvent } from 'react';
import { Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { Button } from '@tiphys/ui-platform';
import type { RehearsalPlan } from '@tiphys/workflow-domain';
import { seconds, StateIcon, stateAt } from './RehearsalGraph';

type TimelineProps = {
  labels: Map<string, string>;
  baseline: RehearsalPlan;
  plan: RehearsalPlan;
  selectedId: string;
  onSelect: (id: string) => void;
  time: number;
  onSeek: (time: number) => void;
  playing: boolean;
  onToggle: () => void;
  showPath: boolean;
};

export function RunTimeline({
  labels,
  baseline,
  plan,
  selectedId,
  onSelect,
  time,
  playing,
  onSeek,
  onToggle,
  showPath,
}: TimelineProps) {
  const total = Math.max(plan.duration, baseline.duration);
  const pct = (s: number) => `${(100 * s) / total}%`;
  const original = useMemo(() => new Map(baseline.steps.map((step) => [step.id, step])), [baseline]);
  const path = useMemo(() => new Set(plan.criticalPath), [plan]);
  const stops = useMemo(() => [...new Set(plan.steps.map((step) => step.end))].sort((a, b) => a - b), [plan]);
  const rows = useRef<HTMLDivElement>(null);
  const selected = useRef<HTMLButtonElement>(null);

  // A graph selection can fall outside the visible timeline. Only scroll the
  // rows, so selecting a graph step keeps the graph in view on small screens.
  useLayoutEffect(() => {
    if (!rows.current || !selected.current) return;
    const list = rows.current.getBoundingClientRect();
    const row = selected.current.getBoundingClientRect();
    if (row.top < list.top) rows.current.scrollTop += row.top - list.top;
    else if (row.bottom > list.bottom) rows.current.scrollTop += row.bottom - list.bottom;
  }, [selectedId, plan]);

  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    let next: number;
    switch (event.key) {
      case 'ArrowUp': next = index - 1; break;
      case 'ArrowDown': next = index + 1; break;
      case 'Home': next = 0; break;
      case 'End': next = plan.steps.length - 1; break;
      default: return;
    }
    event.preventDefault();
    const target = rows.current?.children[next];
    if (target instanceof HTMLButtonElement) {
      target.focus({ preventScroll: true });
      onSelect(plan.steps[next].id);
    }
  }

  return (
    <section className="rh-timeline" aria-label="Run timeline">
      <div className="rh-transport">
        <h3>Run timeline</h3>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Previous event"
          disabled={time <= 0}
          onClick={() => onSeek(stops.filter((t) => t < time).pop() ?? 0)}
        >
          <SkipBack size={14} fill="currentColor" />
        </Button>
        <Button size="icon" aria-label={playing ? 'Pause rehearsal' : 'Play rehearsal'} onClick={onToggle}>
          {playing ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Next event"
          disabled={time >= plan.duration}
          onClick={() => onSeek(stops.find((t) => t > time) ?? plan.duration)}
        >
          <SkipForward size={14} fill="currentColor" />
        </Button>
        <span className="rh-clock">
          {seconds(playing && plan.duration >= 1 ? Math.floor(time * 10) / 10 : time)} / {seconds(plan.duration)}
        </span>
        <span className="rh-speed">Playback takes 8 seconds</span>
      </div>
      <div className="rh-axis custom-scrollbar">
        <div>Step</div>
        <div className="rh-ruler">
          {[0, 1, 2, 3, 4].map((i) => (
            <span key={i} style={{ left: `${25 * i}%` }}>{seconds((i * total) / 4)}</span>
          ))}
          <input
            type="range"
            aria-label="Playback position"
            min={0}
            max={plan.duration}
            step="any"
            style={{ width: `calc(${pct(plan.duration)} + 12px)` }}
            value={time}
            aria-valuetext={`${seconds(time)} of ${seconds(plan.duration)}`}
            onChange={(event) => onSeek(event.target.valueAsNumber)}
          />
        </div>
        <div>Time</div>
      </div>
      <div
        ref={rows}
        className="rh-rows custom-scrollbar"
        role="group"
        aria-label="Timeline steps"
        aria-description="Use the up and down arrow keys to select a step."
      >
        {plan.steps.map((step, index) => {
          const state = stateAt(step, time);
          const label = labels.get(step.id);
          const before = original.get(step.id)!;
          const blocked = step.outcome === 'blocked';
          const changed = blocked || before.start !== step.start || before.end !== step.end;
          const active = step.id === selectedId;
          const details = blocked
            ? `Blocked by ${labels.get(step.blockedBy!)}`
            : `${state}, ${seconds(step.duration)}${showPath && path.has(step.id) ? ', critical path' : ''}`;
          return (
            <button
              type="button"
              key={step.id}
              ref={active ? selected : undefined}
              tabIndex={active ? 0 : -1}
              aria-label={`Inspect ${label}`}
              title={`${label}, ${details}`}
              aria-description={details}
              aria-pressed={active}
              onClick={() => onSelect(step.id)}
              onKeyDown={event => navigate(event, index)}
              className="rh-row"
              data-state={state}
              data-dim={showPath && !path.has(step.id)}
            >
              <span className="rh-row-label">
                <StateIcon state={state} />
                <span className="truncate">{label}</span>
              </span>
              <span className="rh-track">
                {changed && (
                  <span className="rh-original" style={{ left: pct(before.start), width: pct(before.duration) }} />
                )}
                {!blocked && (
                  <span className="rh-bar" style={{ left: pct(step.start), width: pct(step.duration) }}>
                    {state === 'running' && <span style={{ width: pctInStep(time, step.start, step.duration) }} />}
                  </span>
                )}
                <span className="rh-cursor" style={{ left: pct(time) }} />
              </span>
              <span className="rh-length">{blocked ? 'Blocked' : seconds(step.duration)}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function pctInStep(time: number, start: number, duration: number) {
  return `${(100 * (time - start)) / duration}%`;
}
