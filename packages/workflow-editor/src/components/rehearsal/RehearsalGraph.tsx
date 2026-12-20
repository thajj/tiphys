import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownToLine, ArrowUpFromLine, Ban, Circle, CircleCheck, CircleX, ListChecks, Shuffle, Timer } from 'lucide-react';
import {
  getLayoutedElements,
  type AppEdge,
  type AppNode,
  type RehearsalPlan,
  type RehearsalStep,
} from '@tiphys/workflow-domain';
import './rehearsal.css';

export type StepState = RehearsalStep['outcome'] | 'pending' | 'running';

export function blockReason(step: RehearsalStep, labels: Map<string, string>) {
  const label = labels.get(step.blockedBy!);
  return step.blockedByFailFast ? `Fail fast stopped new tasks when ${label} failed` : `Blocked by ${label}`;
}

export function stateAt(step: RehearsalStep, time: number): StepState {
  if (time >= step.end) return step.outcome;
  return time < step.start ? 'pending' : 'running';
}

export function StateIcon({ state, size = 15 }: { state: StepState; size?: number }) {
  const Icon = { succeeded: CircleCheck, failed: CircleX, blocked: Ban, running: Timer, pending: Circle }[state];
  return <Icon aria-hidden size={size} className="rh-icon" />;
}

export function seconds(n: number) {
  return `${Number(n.toFixed(3))}s`;
}

interface GraphProps {
  nodes: AppNode[];
  edges: AppEdge[];
  plan: RehearsalPlan;
  time: number;
  selectedId?: string;
  onSelect: (id: string) => void;
  preview?: boolean;
  showPath?: boolean;
}

const starterIcons = new Map([
  ['collect', ArrowDownToLine],
  ['validate', ListChecks],
  ['transform', Shuffle],
  ['publish', ArrowUpFromLine],
]);

// Fixed presets keep resizing and playback from rerunning Dagre within a layout.
interface GraphLayout {
  vertical: boolean;
  w: number;
  h: number;
  spacing?: { node: number; rank: number };
}

const layouts = {
  horizontal: { vertical: false, w: 174, h: 70 },
  vertical: { vertical: true, w: 136, h: 60 },
  compact: { vertical: true, w: 104, h: 54, spacing: { node: 10, rank: 22 } },
  phone: { vertical: true, w: 136, h: 60, spacing: { node: 12, rank: 34 } },
  portrait: { vertical: true, w: 174, h: 70, spacing: { node: 80, rank: 78 } },
  wide: { vertical: false, w: 174, h: 70, spacing: { node: 78, rank: 186 } },
} satisfies Record<string, GraphLayout>;

function chooseLayout(width: number, height: number, preview?: boolean) {
  if (!preview) return width < 550 ? layouts.vertical : layouts.horizontal;
  if (width < 290) return layouts.compact;
  if (width >= 500 && width < 840 && height >= 390) return layouts.portrait;
  if (width < 590) return layouts.phone;
  return width >= 990 ? layouts.wide : layouts.horizontal;
}

function graphLayout(nodes: AppNode[], edges: AppEdge[], { vertical, w, h, spacing }: GraphLayout) {
  // Dagre's recursive layout can exceed the stack on deep workflows.
  if (nodes.length > 500) return null;
  let layout: ReturnType<typeof getLayoutedElements>;
  try {
    layout = getLayoutedElements(
      nodes.map((node) => ({ ...node, width: w, height: h })),
      edges,
      vertical ? 'TB' : 'LR',
      true,
      spacing,
    );
  } catch {
    return null;
  }
  const positions = new Map(layout.nodes.map((node) => [node.id, node.position]));
  let left = Math.min(...layout.nodes.map((node) => node.position.x));
  let top = Math.min(...layout.nodes.map((node) => node.position.y));
  let right = Math.max(...layout.nodes.map((node) => node.position.x + w));
  let bottom = Math.max(...layout.nodes.map((node) => node.position.y + h));
  for (const points of layout.routes!.values()) {
    for (const point of points) {
      left = Math.min(left, point.x);
      top = Math.min(top, point.y);
      right = Math.max(right, point.x);
      bottom = Math.max(bottom, point.y);
    }
  }
  const items = layout.nodes.map((node) => ({
    id: node.id,
    label: node.data.label,
    x: node.position.x - left,
    y: node.position.y - top,
  }));
  const links = edges.map((edge) => {
    const source = positions.get(edge.source)!;
    const target = positions.get(edge.target)!;
    const x1 = source.x - left + (vertical ? w / 2 : w);
    const y1 = source.y - top + (vertical ? h : h / 2);
    const x2 = target.x - left + (vertical ? w / 2 : 0);
    const y2 = target.y - top + (vertical ? 0 : h / 2);
    const middle = vertical ? (y1 + y2) / 2 : (x1 + x2) / 2;
    const curve = vertical ? `${x1},${middle} ${x2},${middle}` : `${middle},${y1} ${middle},${y2}`;
    // A direct curve would cross intermediate tasks on an edge that skips ranks.
    const points = layout.routes!.get(edge.id)!;
    const route =
      points.length > 3
        ? points
            .slice(1, -1)
            .map((p) => `L${p.x - left},${p.y - top}`)
            .join(' ') + ' L'
        : `C${curve} `;
    return { ...edge, x1, x2, y1, y2, path: `M${x1},${y1} ${route}${x2},${y2}` };
  });
  return { items, links, w, h, width: right - left, height: bottom - top };
}

export function RehearsalGraph({ nodes, edges, plan, selectedId, onSelect, time, preview, showPath }: GraphProps) {
  const frame = useRef<HTMLDivElement>(null);
  const selected = useRef<HTMLButtonElement>(null);
  const [size, setSize] = useState({ width: 800, height: 300 });
  useLayoutEffect(() => {
    if (!frame.current) return;
    const observer = new ResizeObserver(([entry]) => setSize(entry.contentRect));
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);
  const preset = chooseLayout(size.width, size.height, preview);
  const { vertical } = preset;
  const compact = preset === layouts.compact;
  const layout = useMemo(() => graphLayout(nodes, edges, preset), [nodes, edges, preset]);
  const scale = layout
    ? Math.max(
        vertical ? 0.72 : 0.8,
        Math.min((size.width - 28) / layout.width, (size.height - 24) / layout.height, preview ? 1 : 1.12),
      )
    : 1;
  useLayoutEffect(() => {
    if (preview || !selected.current || !frame.current) return;
    const box = selected.current.getBoundingClientRect();
    const area = frame.current.getBoundingClientRect();
    if (box.left < area.left || box.right > area.right || box.top < area.top || box.bottom > area.bottom) {
      frame.current.scrollLeft += box.left + box.width / 2 - area.left - area.width / 2;
      frame.current.scrollTop += box.top + box.height / 2 - area.top - area.height / 2;
    }
  }, [selectedId, preview, layout, scale]);

  const steps = useMemo(() => new Map(plan.steps.map((step) => [step.id, step])), [plan]);
  const path = useMemo(() => new Map(plan.criticalPath.map((id, index) => [id, plan.criticalPath[index + 1]])), [plan]);
  return (
    <div
      ref={frame}
      className="rh-graph custom-scrollbar"
      data-vertical={vertical}
      data-compact={compact}
      role="group"
      aria-label="Step dependencies"
    >
      {!layout ? (
        <p className="m-auto max-w-sm p-4 text-center">
          Tiphys cannot draw this graph. Select a step in the timeline to inspect it.
        </p>
      ) : (
        <div style={{ width: layout.width * scale, height: layout.height * scale }} className="rh-bounds">
          <div
            style={{ transform: `scale(${scale})`, width: layout.width, height: layout.height }}
            className="rh-plane"
          >
            <svg width={layout.width} height={layout.height} aria-hidden>
              {layout.links.map((link) => {
                const source = stateAt(steps.get(link.source)!, time);
                const target = stateAt(steps.get(link.target)!, time);
                const state = source === 'failed' || source === 'blocked' ? 'blocked' : target;
                return (
                  <g
                    key={link.id}
                    data-state={state}
                    className="rh-link"
                    opacity={showPath && path.get(link.source) !== link.target ? 0.25 : 1}
                  >
                    <path d={link.path} fill="none" strokeWidth="1.8" />
                    <circle cx={link.x1} cy={link.y1} r={3.2} />
                    <circle cx={link.x2} cy={link.y2} r={3.2} />
                  </g>
                );
              })}
            </svg>
            {layout.items.map(({ id, label, x, y }) => {
              const step = steps.get(id)!;
              const state = stateAt(step, time);
              const isSelected = id === selectedId;
              const Icon = preview && starterIcons.get(label);
              return (
                <button
                  key={id}
                  type="button"
                  ref={isSelected ? selected : undefined}
                  aria-pressed={isSelected}
                  aria-label={preview ? `${isSelected ? 'Restore' : 'Fail'} ${label}` : `Select ${label}, ${state}`}
                  aria-description={state}
                  title={preview ? (isSelected ? 'Restore this step' : 'Simulate a failure here') : label}
                  data-state={state}
                  data-dim={showPath && !path.has(id)}
                  style={{ left: x, top: y, width: layout.w, height: layout.h }}
                  className="rh-node"
                  onClick={() => onSelect(id)}
                >
                  <span className="rh-symbol" data-operation={preview ? label : undefined}>
                    {Icon ? <Icon aria-hidden size={18} /> : <StateIcon state={state} size={19} />}
                  </span>
                  <span className="min-w-0">
                    <strong>{label}</strong>
                    <span className="rh-caption">
                      <span>{state}</span>
                      {!compact && step.duration > 0 && <span>{seconds(step.duration)}</span>}
                    </span>
                  </span>
                  {state === 'running' && (
                    <span
                      className="rh-progress"
                      style={{ width: `${(100 * (time - step.start)) / step.duration}%` }}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
