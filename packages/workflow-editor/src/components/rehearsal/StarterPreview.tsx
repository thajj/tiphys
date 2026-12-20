import { useId, useMemo, type RefCallback } from 'react';
import { ArrowRight, FileUp, ChartGantt, GitBranch, Pause, Play, Plus, RotateCcw, Sparkles } from 'lucide-react';
import { buildRehearsal, type AppNode, type AppEdge } from '@tiphys/workflow-domain';
import { Button } from '@tiphys/ui-platform';
import { RehearsalGraph, seconds } from './RehearsalGraph';
import { usePlayback } from './usePlayback';
import './starter.css';

interface StarterProps {
  frameRef?: RefCallback<HTMLDivElement>;
  active: boolean;
  nodes: AppNode[];
  edges: AppEdge[];
  failedId?: string;
  onFail: (id?: string) => void;
  onRehearse: () => void;
  onLoad: () => void;
  onAdd: () => void;
  onImport: () => void;
  onDraft?: () => void;
}

export function StarterPreview({
  frameRef,
  active,
  nodes,
  edges,
  failedId,
  onFail,
  onRehearse,
  onLoad,
  onAdd,
  onImport,
  onDraft,
}: StarterProps) {
  const captionId = useId();
  const plan = useMemo(() => buildRehearsal(nodes, edges, { failedId }), [nodes, edges, failedId]);
  const { time, playing, seek, toggle } = usePlayback(plan.duration, active);
  const blocked = plan.steps.filter((step) => step.outcome === 'blocked').length;
  const clock = Math.floor(time);

  function changeFailure(id?: string) {
    seek(null);
    onFail(id === failedId ? undefined : id);
  }

  return (
    <section className="rh-launch rh-theme" data-testid="empty-canvas-launcher" aria-label="Start a workflow">
      <div className="wrap">
        <div className="hero-text">
          <div className="rh-intro">
            <div>
              <h1>Start a workflow</h1>
              <p>Drop a YAML file here or paste an Argo workflow.</p>
            </div>
            <div className="rh-actions">
              <Button variant="outline" onClick={onAdd}>
                <Plus size={15} /> Add step
              </Button>
              <Button variant="ghost" onClick={onImport}>
                <FileUp size={15} /> Import YAML
              </Button>
              {onDraft && (
                <Button variant="ghost" onClick={onDraft}>
                  <Sparkles size={15} /> Draft with AI
                </Button>
              )}
            </div>
          </div>
          <div role="group" className="rh-example frame" aria-labelledby={captionId}>
            <div className="rh-heading">
              <strong id={captionId}>
                <GitBranch size={16} />
                Starter pipeline
              </strong>
              <span className="rh-count">{nodes.length} steps</span>
              <div className="rh-guidance" aria-live="polite">
                {failedId ? (
                  <>
                    <span className="rh-failure">{blocked} blocked</span>
                    <Button size="sm" variant="ghost" onClick={() => changeFailure()}>
                      <RotateCcw size={14} /> Reset preview
                    </Button>
                  </>
                ) : 'Select a step to simulate a failure.'}
              </div>
            </div>
            <div className="rh-preview rh-canvas" ref={frameRef}
              data-moment={frameRef ? 'cursor-spotlight' : undefined}
              data-moment-opts={frameRef ? '{"radius":265,"grid":false,"rest":[0.5,0.5]}' : undefined}>
              <RehearsalGraph
                preview
                nodes={nodes}
                edges={edges}
                plan={plan}
                time={time}
                selectedId={failedId}
                onSelect={changeFailure}
              />
            </div>
            <div className="rh-example-footer">
              <div className="rh-playback">
                <Button variant="ghost" aria-label={playing ? 'Pause preview' : 'Play preview'} onClick={toggle}>
                  {playing ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
                </Button>
                <label>
                  <input
                    aria-label="Preview time"
                    type="range"
                    min={0}
                    max={plan.duration}
                    step={1}
                    value={clock}
                    style={{ backgroundSize: `${(100 * time) / plan.duration}% 4px` }}
                    aria-valuetext={`${clock} of ${plan.duration} seconds`}
                    onChange={(event) => seek(event.currentTarget.valueAsNumber)}
                  />
                  <span>{seconds(clock)} / {seconds(plan.duration)}</span>
                </label>
              </div>
              <div className="rh-actions">
                <Button variant="ghost" onClick={onRehearse}>
                  <ChartGantt size={14} /> View timeline
                </Button>
                <Button onClick={onLoad}>
                  Try starter pipeline <ArrowRight size={14} />
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
