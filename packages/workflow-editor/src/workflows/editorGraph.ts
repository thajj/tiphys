import type { Connection, Edge, Node } from 'reactflow';

export function graphIndex(nodes: Node[], edges: Edge[]) {
  const parents = new Map<string, string[]>();
  const children = new Map<string, string[]>();
  for (const { id } of nodes) {
    parents.set(id, []);
    children.set(id, []);
  }
  for (const { source, target } of edges) {
    children.get(source)?.push(target);
    parents.get(target)?.push(source);
  }
  return { parents, children };
}

// Visit shared descendants once, even when many branches converge.
export function reachable(start: string[], neighbors: Map<string, string[]>) {
  const seen = new Set<string>();
  const stack = [...start];
  while (stack.length) {
    const id = stack.pop()!;
    for (const next of neighbors.get(id) ?? []) {
      if (seen.has(next)) continue;
      seen.add(next);
      stack.push(next);
    }
  }
  return seen;
}

export function canConnect({ source, target }: Connection, children: Map<string, string[]>) {
  if (!source || !target || source === target || !children.has(source) || !children.has(target)) return false;
  return !children.get(source)!.includes(target) && !reachable([target], children).has(source);
}
