import type { AppNode, AppEdge } from '../types';
import { buildDependencyGraph } from './dependencyGraph';
import { buildRehearsal } from './rehearsal';

export type DryRunPhase = 'Running' | 'Succeeded';
const MAX_PLAYBACK_MS = 8000;

export class SimulationEngine {
  constructor(private readonly nodes: AppNode[], private readonly edges: AppEdge[]) {}

  public getExecutionPlan(): string[][] {
    return buildDependencyGraph(this.nodes, this.edges).levels;
  }

  /** Play the baseline rehearsal schedule. Only playback time is compressed. */
  public async play(
    parallelism: number | undefined,
    signal: AbortSignal,
    onProgress: (phases: ReadonlyMap<string, DryRunPhase>, lines: string[]) => void,
  ) {
    const plan = buildRehearsal(this.nodes, this.edges, { parallelism });
    const nodes = new Map(this.nodes.map(node => [node.id, node]));
    const phases = new Map<string, DryRunPhase>();
    const events = plan.steps.flatMap(step => [
      { time: step.start, step, start: true },
      { time: step.end, step, start: false },
    ]).sort((a, b) => a.time - b.time || Number(a.start) - Number(b.start));

    const active = new Map<string, ReturnType<typeof SimulationEngine.simulateNode>>();
    const scale = Math.min(1000, MAX_PLAYBACK_MS / plan.duration);
    const startedAt = performance.now();
    let cursor = 0;
    while (cursor < events.length && !signal.aborted) {
      const time = events[cursor].time;
      const lines: string[] = [];
      // Finish all steps at this instant before starting their dependents.
      while (cursor < events.length && events[cursor].time === time) {
        const { start, step } = events[cursor++];
        const node = nodes.get(step.id)!;
        if (start) {
          const delay = Math.max(0, startedAt + step.end * scale - performance.now());
          active.set(step.id, SimulationEngine.simulateNode(node, delay, signal));
          phases.set(step.id, 'Running');
          lines.push(`[${time}s] Simulating ${node.data.label} for ${step.duration}s.`);
        } else {
          const result = await active.get(step.id)!;
          if (signal.aborted) return;
          active.delete(step.id);
          phases.set(step.id, 'Succeeded');
          lines.push(...result.logs.map(line => `[${time}s] ${line}`));
        }
      }
      onProgress(new Map(phases), lines);
    }
  }

  public static async simulateNode(
    node: AppNode,
    playbackMs = buildRehearsal([node], []).duration * 1000,
    signal?: AbortSignal,
  ): Promise<{ logs: string[]; duration: number }> {
    const duration = Math.min(MAX_PLAYBACK_MS, playbackMs);
    if (duration > 0 && !signal?.aborted) {
      await new Promise<void>(resolve => {
        const finish = () => {
          clearTimeout(timer);
          signal?.removeEventListener('abort', finish);
          resolve();
        };
        const timer = setTimeout(finish, duration);
        signal?.addEventListener('abort', finish, { once: true });
      });
    }
    if (signal?.aborted) return { logs: [], duration: 0 };
    return { logs: [`Simulation of ${node.data.label} completed.`], duration };
  }
}
