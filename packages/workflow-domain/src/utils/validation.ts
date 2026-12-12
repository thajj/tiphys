import type { Edge, Node } from 'reactflow';
import type { AppNode, WorkflowSpec } from '../types';
import { validateStepNames } from './workflowGenerator';
import { buildDependencyGraph } from './dependencyGraph';

/** The editor requires one connected graph, even when multiple tasks can start together. */
export function validateGraphConnectivity(nodes: Node[], edges: Edge[]): string[] {
  if (nodes.length > 1 && edges.length === 0) {
    return ['Workflow has multiple steps but no connections.'];
  }

  let graph: ReturnType<typeof buildDependencyGraph>;
  try {
    graph = buildDependencyGraph(nodes, edges);
  } catch (error) {
    if (error instanceof Error) return [error.message];
    throw error;
  }
  if (!nodes.length) return [];

  const visited = new Set<string>();
  const stack = [nodes[0].id];
  while (stack.length) {
    const id = stack.pop()!;
    if (visited.has(id)) continue;
    visited.add(id);
    for (const parent of graph.parents.get(id)!) stack.push(parent);
    for (const child of graph.children.get(id)!) stack.push(child);
  }

  return visited.size === nodes.length
    ? []
    : ['Workflow is disconnected. All steps must be part of a single flow.'];
}

// The parser cannot draw an edge to a task that does not exist. Keep the
// imported YAML editable and report those references before a run or publish.
export function validateWorkflowGraph(nodes: AppNode[], edges: Edge[], spec: WorkflowSpec): string[] {
  const errors = validateGraphConnectivity(nodes, edges);
  const source = spec.editorSource;
  if (!source) return [...errors, ...validateStepNames(nodes)];
  if (source.entrypointKind !== 'dag') return errors;

  const tasks = source.document.spec.templates.find(
    (template: { name: string }) => template.name === source.imported.spec.entrypoint,
  )?.dag?.tasks ?? [];
  const names = new Set<string>();
  for (const task of tasks) {
    if (names.has(task.name)) errors.push(`The imported workflow repeats task "${task.name}". Use unique task names in YAML.`);
    names.add(task.name);
  }
  for (const node of nodes) {
    const taskIndex = source.nodes[node.id]?.taskPath?.at(-1);
    if (typeof taskIndex !== 'number') continue;
    const task = tasks[taskIndex];
    if (!Array.isArray(task?.dependencies)) continue;
    for (const dependency of task.dependencies) {
      if (!names.has(dependency)) errors.push(`Task "${task.name}" depends on missing task "${dependency}". Correct the dependency in YAML.`);
    }
  }
  return errors;
}
