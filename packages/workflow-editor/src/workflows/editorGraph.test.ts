import { describe, expect, it } from 'vitest';
import type { Edge, Node } from 'reactflow';
import { canConnect, graphIndex, reachable } from './editorGraph';

describe('graph connections', () => {
  it('checks a chain of branching and joining tasks without revisiting the joins', () => {
    const edges: Edge[] = [];
    const nodes: Node[] = [];
    const add = (id: string) => nodes.push({ id, data: {}, position: { x: 0, y: 0 } });
    add('extra');
    add('root');
    let previous = 'root';
    for (let i = 0; i < 32; i++) {
      const join = 'join' + i;
      add(join);
      for (const side of ['left', 'right']) {
        const branch = side + i;
        add(branch);
        edges.push({ id: previous + branch, source: previous, target: branch });
        edges.push({ id: branch + join, source: branch, target: join });
      }
      previous = join;
    }
    const { children, parents } = graphIndex(nodes, edges);
    const valid = (source: string, target: string) =>
      canConnect({ source, target, sourceHandle: null, targetHandle: null }, children);
    expect(valid('extra', 'root')).toBe(true);
    expect(valid(previous, 'root')).toBe(false);
    expect(valid('root', 'left0')).toBe(false);
    expect(valid('root', 'root')).toBe(false);
    expect(valid('root', 'missing')).toBe(false);
    expect(reachable([previous], parents).size).toBe(nodes.length - 2);
  });
});
