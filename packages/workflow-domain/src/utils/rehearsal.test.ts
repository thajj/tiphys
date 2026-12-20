import { describe, expect, it } from 'vitest';
import type { AppEdge, AppNode, NodeType } from '../types';
import { buildRehearsal } from './rehearsal';
import { SimulationEngine } from './simulationEngine';
import { validateGraphConnectivity } from './validation';

function step(id: string, type: NodeType = 'script'): AppNode {
  return { id, position: { x: 0, y: 0 }, data: { label: id, type, status: 'Pending' } };
}

function edge(source: string, target: string): AppEdge {
  return { id: source + '-' + target, source, target };
}

describe('buildRehearsal', () => {
  it('has no duration, concurrency or critical path for an empty workflow', () => {
    expect(buildRehearsal([], [])).toEqual({ steps: [], duration: 0, peak: 0, criticalPath: [] });
  });

  it('uses stable defaults and ignores invalid timing overrides', () => {
    const types: NodeType[] = ['container', 'script', 'http', 'resource', 'suspend', 'container-set', 'sub-workflow'];
    const plan = buildRehearsal(
      types.map((type) => step(type, type)),
      [],
      {
        durations: new Map([
          ['container', -1],
          ['script', Infinity],
          ['http', NaN],
        ]),
      },
    );
    expect(plan.steps.map((s) => s.duration)).toEqual([10, 8, 3, 6, 15, 16, 20]);
    expect(plan.duration).toBe(20);
    expect(plan.peak).toBe(7);
  });

  it.each([
    ['10', 10],
    ['1h15m30.5s', 4530.5],
    ['250ms', 0.25],
    ['', 15],
    ['1m later', 15],
    ['-5', 15],
  ] as const)('interprets suspend duration "%s" in seconds', (duration, expected) => {
    const pause = step('pause', 'suspend');
    pause.data.suspend = { duration };
    expect(buildRehearsal([pause], []).duration).toBe(expected);
  });

  it('starts a dependent step before a longer parallel branch ends and waits at the join', () => {
    const nodes = [step('join'), step('fast'), step('slow'), step('next'), step('root')];
    const edges = [
      edge('root', 'slow'),
      edge('root', 'fast'),
      edge('fast', 'next'),
      edge('slow', 'join'),
      edge('next', 'join'),
    ];
    const plan = buildRehearsal(nodes, edges, {
      durations: new Map([
        ['fast', 2],
        ['slow', 12],
      ]),
    });
    expect(plan.steps.map((s) => [s.id, s.start, s.end])).toEqual([
      ['root', 0, 8],
      ['fast', 8, 10],
      ['slow', 8, 20],
      ['next', 10, 18],
      ['join', 20, 28],
    ]);
    expect(plan).toMatchObject({ duration: 28, peak: 2, criticalPath: ['root', 'slow', 'join'] });
    expect(new SimulationEngine(nodes, edges).getExecutionPlan()).toEqual([
      ['root'],
      ['fast', 'slow'],
      ['next'],
      ['join'],
    ]);
  });

  it('uses input order for ties and includes time spent waiting for a slot on the critical path', () => {
    const nodes = [step('root'), step('first'), step('second'), step('join')];
    const edges = [edge('root', 'second'), edge('root', 'first'), edge('second', 'join'), edge('first', 'join')];
    const parallel = buildRehearsal(nodes, edges);
    expect(parallel).toMatchObject({ duration: 24, peak: 2, criticalPath: ['root', 'first', 'join'] });
    const serial = buildRehearsal(nodes, edges, { parallelism: 1 });
    expect(serial).toMatchObject({ duration: 32, peak: 1, criticalPath: ['root', 'first', 'second', 'join'] });
    expect(serial.steps.map((s) => s.start)).toEqual([0, 8, 16, 24]);
  });

  it('schedules simultaneous fractional finishes as one event', () => {
    const nodes = [step('a'), step('b'), step('c'), step('join')];
    const plan = buildRehearsal(nodes, [edge('a', 'b'), edge('b', 'join'), edge('c', 'join')], {
      durations: new Map([
        ['a', 0.1],
        ['b', 0.2],
        ['c', 0.3],
      ]),
    });
    expect(plan.steps.find((item) => item.id === 'join')?.start).toBe(0.3);
    expect(plan.duration).toBe(8.3);
  });

  it('reuses the first free slot while another task keeps running', () => {
    const nodes = [step('a'), step('b'), step('c'), step('d')];
    const plan = buildRehearsal(nodes, [], {
      parallelism: 2,
      durations: new Map([
        ['a', 2],
        ['b', 6],
        ['c', 10],
      ]),
    });
    expect(plan.steps.map((s) => s.start)).toEqual([0, 0, 2, 6]);
    expect(plan).toMatchObject({ duration: 14, peak: 2, criticalPath: ['b', 'd'] });
  });

  it.each([2, 8])('stops queued and newly released tasks on failure at %is', (time) => {
    const nodes = ['fail', 'running', 'queued', 'next', 'join'].map((id) => step(id));
    const edges = [edge('running', 'next'), edge('queued', 'join'), edge('fail', 'join')];
    const options = { failedId: 'fail', parallelism: 2, durations: new Map([['fail', time]]) };
    const plan = buildRehearsal(nodes, edges, options);
    expect(plan.duration).toBe(8);
    expect(plan.steps.find((item) => item.id === 'running')?.outcome).toBe('succeeded');
    expect(plan.steps.filter((item) => item.blockedByFailFast).map((item) => item.id)).toEqual(['queued', 'next']);
    const join = plan.steps.find((item) => item.id === 'join')!;
    expect(join).toMatchObject({ blockedBy: 'fail', start: time, outcome: 'blocked' });
    expect(join.blockedByFailFast).toBeUndefined();

    const continued = buildRehearsal(nodes, edges, { ...options, failFast: false });
    expect(continued.duration).toBe(16);
    expect(continued.steps.filter((item) => item.outcome === 'blocked').map((item) => item.id)).toEqual(['join']);
  });

  it('blocks descendants at the failure time and continues an independent branch', () => {
    const nodes = [step('a'), step('b'), step('c'), step('d'), step('e')];
    const edges = [edge('a', 'c'), edge('b', 'd'), edge('c', 'd'), edge('d', 'e')];
    const snapshot = structuredClone({ nodes, edges });
    const plan = buildRehearsal(nodes, edges, { failedId: 'a', durations: new Map([['a', 2]]) });
    expect(plan.steps).toEqual([
      { id: 'a', start: 0, end: 2, duration: 2, outcome: 'failed' },
      { id: 'b', start: 0, end: 8, duration: 8, outcome: 'succeeded' },
      { id: 'c', start: 2, end: 2, duration: 0, outcome: 'blocked', blockedBy: 'a' },
      { id: 'd', start: 2, end: 2, duration: 0, outcome: 'blocked', blockedBy: 'c' },
      { id: 'e', start: 2, end: 2, duration: 0, outcome: 'blocked', blockedBy: 'd' },
    ]);
    expect(plan).toMatchObject({ duration: 8, peak: 2, criticalPath: ['b'] });
    expect({ nodes, edges }).toEqual(snapshot);
  });
});

describe('dependency validation', () => {
  it.each([
    [[edge('a', 'b'), edge('b', 'c'), edge('c', 'b')], /cycle/i],
    [[edge('a', 'a')], /cycle/i],
    [[edge('a', 'missing')], /missing step/i],
    [[edge('missing', 'b')], /missing step/i],
  ] as const)('rejects invalid dependencies in validation and both planners', (connections, error) => {
    const nodes = [step('a'), step('b'), step('c')];
    const edges = [...connections];
    expect(validateGraphConnectivity(nodes, edges)[0]).toMatch(error);
    expect(() => new SimulationEngine(nodes, edges).getExecutionPlan()).toThrow(error);
    expect(() => buildRehearsal(nodes, edges)).toThrow(error);
  });

  it('allows converging branches but reports disconnected steps', () => {
    const nodes = [step('a'), step('b'), step('c')];
    expect(validateGraphConnectivity(nodes, [edge('a', 'c'), edge('b', 'c')])).toEqual([]);
    expect(validateGraphConnectivity(nodes, [edge('a', 'c')])[0]).toMatch(/disconnected/i);
  });
});
