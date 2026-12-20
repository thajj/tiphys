import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppNode } from '../types';
import { SimulationEngine, type DryRunPhase } from './simulationEngine';

function pause(id: string, duration: string): AppNode {
  return {
    id,
    position: { x: 0, y: 0 },
    data: { label: id, type: 'suspend', status: 'Pending', suspend: { duration } },
  };
}

describe('local dry run playback', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('respects the workflow limit and compresses two minutes into eight seconds', async () => {
    const engine = new SimulationEngine([pause('a', '1m'), pause('b', '60s')], []);
    const changes: Array<ReadonlyMap<string, DryRunPhase>> = [];
    const logs: string[] = [];
    const completion = engine.play(1, new AbortController().signal, (phases, lines) => {
      changes.push(phases);
      logs.push(...lines);
    });

    expect(changes[0]).toEqual(new Map([['a', 'Running']]));
    await vi.advanceTimersByTimeAsync(4000);
    expect(changes[1]).toEqual(new Map([['a', 'Succeeded'], ['b', 'Running']]));
    await vi.advanceTimersByTimeAsync(4000);
    await completion;
    expect(changes[2]).toEqual(new Map([['a', 'Succeeded'], ['b', 'Succeeded']]));
    expect(logs).toContain('[60s] Simulating b for 60s.');
    expect(logs).toContain('[120s] Simulation of b completed.');
  });

  it('starts children while an unrelated longer branch is still playing', async () => {
    const engine = new SimulationEngine(
      [pause('short', '250ms'), pause('long', '3s'), pause('child', '1s')],
      [{ id: 'edge', source: 'short', target: 'child' }],
    );
    const controller = new AbortController();
    const report = vi.fn();
    const completion = engine.play(undefined, controller.signal, report);
    await vi.advanceTimersByTimeAsync(249);
    expect(report).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    expect(report.mock.calls[1][0]).toEqual(
      new Map([['short', 'Succeeded'], ['long', 'Running'], ['child', 'Running']]),
    );

    controller.abort();
    await completion;
    expect(vi.getTimerCount()).toBe(0);
    expect(report).toHaveBeenCalledTimes(2);
  });
});
