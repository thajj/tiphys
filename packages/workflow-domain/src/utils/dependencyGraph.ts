import type { Edge, Node } from 'reactflow';

/** Build the dependency lists and reject any graph that cannot be scheduled in full. */
export function buildDependencyGraph(nodes: Node[], edges: Edge[]) {
  const parents = new Map<string, string[]>();
  const children = new Map<string, string[]>();
  const order = new Map(nodes.map(({ id }, index) => [id, index]));
  const byInputOrder = (a: string, b: string) => order.get(a)! - order.get(b)!;

  for (const { id } of nodes) {
    if (parents.has(id)) throw new Error('Workflow steps must have unique IDs.');
    parents.set(id, []);
    children.set(id, []);
  }
  for (const { source, target } of edges) {
    if (!children.has(source) || !parents.has(target)) {
      throw new Error('A connection refers to a missing step. Remove it or reconnect the steps.');
    }
    children.get(source)!.push(target);
    parents.get(target)!.push(source);
  }

  const levels: string[][] = [];
  const remaining = new Map<string, number>();
  let ready: string[] = [];
  for (const [id, dependencies] of parents) {
    dependencies.sort(byInputOrder);
    remaining.set(id, dependencies.length);
    if (!dependencies.length) ready.push(id);
  }
  let visited = 0;
  while (ready.length) {
    const level = ready.sort(byInputOrder);
    levels.push(level);
    visited += level.length;
    ready = [];
    for (const id of level) {
      for (const child of children.get(id)!) {
        const count = remaining.get(child)! - 1;
        remaining.set(child, count);
        if (count === 0) ready.push(child);
      }
    }
  }
  if (visited !== nodes.length) throw new Error('Workflow dependencies contain a cycle.');
  return { parents, children, levels, byInputOrder };
}
