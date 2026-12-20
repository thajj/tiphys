import type { AppEdge, AppNode, NodeType } from '../types';
import { buildDependencyGraph } from './dependencyGraph';

export interface RehearsalStep {
  id: string;
  start: number;
  end: number;
  duration: number;
  outcome: 'succeeded' | 'failed' | 'blocked';
  blockedBy?: string;
  blockedByFailFast?: boolean;
}

export interface RehearsalPlan {
  steps: RehearsalStep[];
  duration: number;
  peak: number;
  criticalPath: string[];
}

interface RehearsalOptions {
  durations?: ReadonlyMap<string, number>;
  failedId?: string;
  failFast?: boolean;
  parallelism?: number;
}

const defaultSeconds: Record<NodeType, number> = {
  container: 10,
  script: 8,
  http: 3,
  resource: 6,
  suspend: 15,
  'container-set': 16,
  'sub-workflow': 20,
};

const secondsPerUnit: Record<string, number> = { h: 3600, m: 60, s: 1, ms: 0.001 };

function suspendSeconds(value?: string) {
  const text = String(value ?? '').trim();
  if (/^\d+(?:\.\d+)?$/.test(text)) return Number(text);

  // Require every character to belong to a duration such as "1m30s" or "250ms".
  const parts = /(\d+(?:\.\d+)?)(ms|s|m|h)/gy;
  let total = 0;
  while (parts.lastIndex < text.length) {
    const part = parts.exec(text);
    if (!part) return 0;
    total += Number(part[1]) * secondsPerUnit[part[2]];
  }
  return total;
}

function stepSeconds(node: AppNode, override = 0) {
  if (Number.isFinite(override) && override > 0) return override;
  if (node.data.type === 'suspend') {
    const seconds = suspendSeconds(node.data.suspend?.duration);
    if (Number.isFinite(seconds) && seconds > 0) return seconds;
  }
  const seconds = defaultSeconds[node.data.type];
  if (!Number.isFinite(seconds)) throw new Error('A step has an unknown type.');
  return seconds;
}

/**
 * Estimate a schedule in seconds. Each edge requires its parent to succeed.
 * The schedule ignores runtime conditions, retries and loop expansion.
 */
export function buildRehearsal(
  nodes: AppNode[],
  edges: AppEdge[],
  { durations, failedId, failFast = true, parallelism = 0 }: RehearsalOptions = {},
): RehearsalPlan {
  const { parents, children, levels, byInputOrder } = buildDependencyGraph(nodes, edges);
  const limit = Number.isInteger(parallelism) && parallelism > 0 ? parallelism : Infinity;
  const remaining = new Map(nodes.map(({ id }) => [id, parents.get(id)!.length]));
  // Compare finish times at millisecond precision so 0.1s + 0.2s ties with 0.3s.
  const seconds = new Map(
    nodes.map((node) => {
      const value = stepSeconds(node, durations?.get(node.id));
      return [node.id, Math.max(0.001, Number(value.toFixed(3)))];
    }),
  );
  const scheduled = new Map<string, RehearsalStep>();
  const predecessor = new Map<string, string>();
  const ready = [...(levels[0] ?? [])];
  let next = 0;
  let running: RehearsalStep[] = [];
  let finished: string[] = [];
  let now = 0;
  let peak = 0;

  // Start each task as soon as its last dependency finishes and a slot is free.
  // Tasks that became ready together compete for slots in input order.
  while (next < ready.length || running.length) {
    let slot = 0;
    while (next < ready.length && running.length < limit) {
      const id = ready[next++];
      const duration = seconds.get(id)!;
      const step: RehearsalStep = {
        id,
        start: now,
        end: Number((now + duration).toFixed(3)),
        duration,
        outcome: id === failedId ? 'failed' : 'succeeded',
      };
      const parent = parents.get(id)!.find((parentId) => scheduled.get(parentId)!.end === now);
      // A task that waited for capacity depends on the task that freed its slot.
      const previous = parent ?? finished[slot++];
      if (previous !== undefined) predecessor.set(id, previous);
      scheduled.set(id, step);
      running.push(step);
    }
    peak = Math.max(peak, running.length);
    now = running.reduce((earliest, step) => Math.min(earliest, step.end), Infinity);
    finished = running
      .filter((step) => step.end === now)
      .map((step) => step.id)
      .sort(byInputOrder);
    running = running.filter((step) => step.end !== now);

    // A failure takes precedence over tasks released at the same time.
    if (failFast && failedId !== undefined && (scheduled.get(failedId)?.end ?? Infinity) <= now) {
      next = ready.length;
      continue;
    }

    const released: string[] = [];
    for (const id of finished) {
      if (id === failedId) continue;
      for (const child of children.get(id)!) {
        const count = remaining.get(child)! - 1;
        remaining.set(child, count);
        if (count === 0) released.push(child);
      }
    }
    for (const id of released.sort(byInputOrder)) ready.push(id);
  }

  const criticalPath: string[] = [];
  for (let id: string | undefined = finished[0]; id !== undefined; id = predecessor.get(id)) {
    criticalPath.push(id);
  }
  criticalPath.reverse();

  // Prefer a failed dependency at joins, even if another parent never started.
  const dependencyFailures = new Set([failedId]);
  const steps = levels.flat().map((id) => {
    const step = scheduled.get(id);
    if (step) return step;
    const blockedBy = parents.get(id)!.find((parentId) => dependencyFailures.has(parentId));
    const time = scheduled.get(failedId!)!.end;
    const blocked = { id, start: time, end: time, duration: 0, outcome: 'blocked' as const };
    if (blockedBy === undefined) return { ...blocked, blockedBy: failedId, blockedByFailFast: true };
    dependencyFailures.add(id);
    return { ...blocked, blockedBy };
  });
  return { steps, duration: now, peak, criticalPath };
}
