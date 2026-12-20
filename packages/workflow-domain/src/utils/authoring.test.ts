import { describe, expect, it } from 'vitest';
import type { AppNode } from '../types';
import { nextStepLabel, generateYaml } from './workflowGenerator';
import { parseYamlToWorkflow } from './workflowParser';
import { validateWorkflowGraph } from './validation';

function step(label: string): AppNode {
  return { id: label, position: { x: 0, y: 0 }, data: { type: 'container', status: 'Pending', label, container: { image: 'alpine' } } };
}

const manifest = `kind: Workflow
spec:
  entrypoint: main
  templates:
  - name: main
    dag:
      tasks:
      - {name: Collect, template: job}
      - {name: collect, template: job, dependencies: [Collect]}
  - name: job
    container: {image: alpine}
`;

describe('task identities', () => {
  it('finds an unused Argo name even if an existing label uses punctuation', () => {
    expect(nextStepLabel('Container', [step('container'), step('Container-2')])).toEqual('Container 3');
  });

  it('blocks ambiguous task and template references before export', () => {
    const nodes = [step('Step A'), step('step-a')];
    const edges = [{ id: 'e', source: 'Step A', target: 'step-a' }];
    const spec = { entrypoint: 'main', templates: [] };
    expect(validateWorkflowGraph(nodes, edges, spec)).toEqual([expect.stringContaining('step-a')]);
    expect(() => generateYaml(nodes, edges, { name: 'test', namespace: 'default' }, spec)).toThrow(/Rename one/);
  });

  it('preserves imported task names even if their editor slugs coincide', () => {
    const { nodes, edges, metadata, spec } = parseYamlToWorkflow(manifest)!;
    expect(validateWorkflowGraph(nodes, edges, spec)).toEqual([]);
    expect(generateYaml(nodes, edges, metadata, spec)).toBe(manifest);
  });

  it('names both the referring task and its missing dependency', () => {
    const { nodes, edges, spec } = parseYamlToWorkflow(manifest.replace('[Collect]', '[Collect, gone]'))!;
    expect(validateWorkflowGraph(nodes, edges, spec)).toEqual([expect.stringMatching(/"collect".*"gone"/)]);
  });
});
