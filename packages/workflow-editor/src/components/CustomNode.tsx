import React, { memo, useLayoutEffect } from 'react';
import { Handle, Position, NodeProps, useReactFlow, useUpdateNodeInternals } from 'reactflow';
import {
  Box, FileJson, Check, X, Loader2,
  PauseCircle, Database, Globe, Layers, Split, Repeat,
  ChevronDown, ChevronRight, GitBranch
} from 'lucide-react';
import type { FlowNodeData } from '@tiphys/workflow-domain';

const StatusPill = ({ status }: { status?: string }) => {
  switch (status) {
    case 'Running':
      return (
        <span className="inline-flex items-center gap-1 rounded-[7px] border border-[rgb(var(--wb-node-blue-border))] bg-[rgb(var(--wb-node-blue-bg))] px-1.5 py-px text-[11px] font-medium leading-4 text-[rgb(var(--wb-node-blue-fg))] wb-shadow-control">
          <Loader2 className="h-2.5 w-2.5 animate-spin" />
          Running
        </span>
      );
    case 'Succeeded':
      return (
        <span className="inline-flex items-center gap-1 rounded-[7px] border border-[rgb(var(--wb-node-green-border))] bg-[rgb(var(--wb-node-green-bg))] px-1.5 py-px text-[11px] font-medium leading-4 text-[rgb(var(--wb-node-green-fg))] wb-shadow-control">
          <Check className="h-2.5 w-2.5 stroke-[2.5]" />
          Completed
        </span>
      );
    case 'Failed':
      return (
        <span className="inline-flex items-center gap-1 rounded-[7px] border border-[rgb(var(--wb-color-status-error)/0.3)] bg-[rgb(var(--wb-color-status-error)/0.12)] px-1.5 py-px text-[11px] font-medium leading-4 text-[rgb(var(--wb-color-status-error))] wb-shadow-control">
          <X className="h-2.5 w-2.5 stroke-[2.5]" />
          Failed
        </span>
      );
    default:
      return null;
  }
};

export const NodeIcon = ({ type, size = 13 }: { type: string; size?: number }) => {
  switch (type) {
    case 'script': return <FileJson size={size} />;
    case 'resource': return <Database size={size} />;
    case 'suspend': return <PauseCircle size={size} />;
    case 'http': return <Globe size={size} />;
    case 'container-set': return <Layers size={size} />;
    case 'sub-workflow': return <GitBranch size={size} />;
    default: return <Box size={size} />;
  }
};

/** Attio Workflows pastel-tinted icon tiles with matching hairline borders. */
export const getNodeIconTone = (type: string) => {
  switch (type) {
    case 'script':
      return 'border-[rgb(var(--wb-node-amber-border))] bg-[rgb(var(--wb-node-amber-bg))] text-[rgb(var(--wb-node-amber-fg))]';
    case 'resource':
      return 'border-[rgb(var(--wb-node-amber-border))] bg-[rgb(var(--wb-node-amber-bg))] text-[rgb(var(--wb-node-amber-fg))]';
    case 'suspend':
      return 'border-[rgb(var(--wb-node-slate-border))] bg-[rgb(var(--wb-node-slate-bg))] text-[rgb(var(--wb-node-slate-fg))]';
    case 'http':
      return 'border-[rgb(var(--wb-node-pink-border))] bg-[rgb(var(--wb-node-pink-bg))] text-[rgb(var(--wb-node-pink-fg))]';
    case 'container-set':
      return 'border-[rgb(var(--wb-node-cyan-border))] bg-[rgb(var(--wb-node-cyan-bg))] text-[rgb(var(--wb-node-cyan-fg))]';
    case 'sub-workflow':
      return 'border-[rgb(var(--wb-node-green-border))] bg-[rgb(var(--wb-node-green-bg))] text-[rgb(var(--wb-node-green-fg))]';
    default:
      return 'border-[rgb(var(--wb-node-blue-border))] bg-[rgb(var(--wb-node-blue-bg))] text-[rgb(var(--wb-node-blue-fg))]';
  }
};

const formatNodeType = (type: string) => {
  switch (type) {
    case 'http': return 'HTTP request';
    case 'container-set': return 'Container set';
    case 'sub-workflow': return 'Sub-workflow';
    case 'resource': return 'K8s resource';
    default: return type.charAt(0).toUpperCase() + type.slice(1).replace(/-/g, ' ');
  }
};

const CustomNode = ({ id, data, selected, targetPosition = Position.Left, sourcePosition = Position.Right }: NodeProps<FlowNodeData>) => {
  const { setNodes, getEdges } = useReactFlow();
  const updateNodeInternals = useUpdateNodeInternals();

  useLayoutEffect(() => {
    updateNodeInternals(id);
  }, [targetPosition, sourcePosition, id, updateNodeInternals]);

  const iconTone = getNodeIconTone(data.type);
  const isConditional = !!data.flowControl?.when;
  const isLoop = !!data.flowControl?.loop?.value;
  const displayImage = data.container?.image || data.script?.image;

  const edges = getEdges();
  const hasChildren = edges.some(e => e.source === id);
  const showStatusPill = data.status === 'Running' || data.status === 'Succeeded' || data.status === 'Failed';

  const toggleCollapse = (e: React.MouseEvent) => {
    e.stopPropagation();
    setNodes(nodes => nodes.map(n => {
      if (n.id === id) {
        return { ...n, data: { ...n.data, collapsed: !n.data.collapsed } };
      }
      return n;
    }));
  };

  const handleBorderClass =
    data.status === 'Succeeded'
      ? '!border-[rgb(var(--wb-color-status-success))]'
      : selected
        ? '!border-[rgb(var(--wb-color-accent-primary))]'
        : '!border-[rgb(var(--wb-color-border-strong))]';

  const handleClass =
    `!h-2.5 !w-2.5 !rounded-full !border-[1.5px] !bg-[rgb(var(--wb-color-bg-surface))] ${handleBorderClass} transition-colors hover:!border-[rgb(var(--wb-color-accent-primary))] hover:!bg-[rgb(var(--wb-color-accent-primary))] cursor-crosshair z-10`;

  const cardBorderClass = selected
    ? 'border-[rgb(var(--wb-color-accent-primary))] shadow-[0_0_0_2px_rgb(var(--wb-color-accent-primary)/0.16),0_4px_12px_rgba(38,109,240,0.1)]'
    : data.status === 'Succeeded'
      ? 'border-[rgb(var(--wb-color-status-success)/0.65)] wb-shadow-e1'
      : data.status === 'Failed'
        ? 'border-[rgb(var(--wb-color-status-error)/0.65)] wb-shadow-e1'
        : 'border-[rgb(var(--wb-color-border-subtle))] wb-shadow-e1 hover:border-[rgb(var(--wb-color-border-strong))]';

  const subtitleText =
    data.description?.trim() ||
    ((data.type === 'container' || data.type === 'script') && displayImage ? displayImage : null) ||
    (data.type === 'http' && data.http ? `${data.http.method} ${data.http.url}` : null) ||
    (data.type === 'sub-workflow' && data.subWorkflow ? (data.subWorkflow.workflowName || data.subWorkflow.workflowId || 'Select workflow…') : null) ||
    (data.type === 'suspend' ? (data.suspend?.duration || 'Forever') : null) ||
    formatNodeType(data.type);

  const isMonospaceSubtitle =
    !data.description?.trim() &&
    (((data.type === 'container' || data.type === 'script') && Boolean(displayImage)) ||
      (data.type === 'http' && Boolean(data.http)) ||
      (data.type === 'sub-workflow' && Boolean(data.subWorkflow?.workflowName || data.subWorkflow?.workflowId)) ||
      data.type === 'suspend');

  return (
    <div
      className={`group relative w-[232px] rounded-xl border bg-[rgb(var(--wb-color-bg-surface))] transition-[border-color,box-shadow] duration-150 ${cardBorderClass}`}
    >
      <Handle
        type="target"
        position={targetPosition}
        className={handleClass}
      />

      {showStatusPill && (
        <div className="pointer-events-none absolute -top-3 right-2.5 z-20 rounded-[7px] bg-[rgb(var(--wb-color-bg-surface))]">
          <StatusPill status={data.status} />
        </div>
      )}

      <div className="px-3 pb-2.5 pt-2.5">
        <div className="flex items-center gap-2">
          <div className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] border ${iconTone}`}>
            <NodeIcon type={data.type} size={13} />
          </div>
          <h3
            className="min-w-0 flex-1 truncate text-[13.5px] font-medium leading-[18px] tracking-[-0.01em] text-[rgb(var(--wb-color-text-primary))]"
            title={data.label}
          >
            {data.label}
          </h3>
          {hasChildren && (
            <button
              type="button"
              onClick={toggleCollapse}
              className="rounded-md p-0.5 text-[rgb(var(--wb-color-text-muted))] transition-colors hover:bg-[rgb(var(--wb-color-bg-surface-hover))] hover:text-[rgb(var(--wb-color-text-primary))]"
              title={data.collapsed ? "Expand children" : "Collapse children"}
            >
              {data.collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
            </button>
          )}
        </div>

        <p
          className={`mt-1.5 truncate text-[12px] leading-[16px] text-[rgb(var(--wb-color-text-muted))] ${isMonospaceSubtitle ? 'font-mono text-[11px]' : ''}`}
          title={subtitleText}
        >
          {data.type === 'http' && data.http && !data.description?.trim() ? (
            <span className="inline-flex max-w-full items-center gap-1.5 align-middle">
              <span className="shrink-0 rounded-[5px] border border-[rgb(var(--wb-node-pink-border))] bg-[rgb(var(--wb-node-pink-bg))] px-1 py-px font-sans text-[10px] font-semibold text-[rgb(var(--wb-node-pink-fg))]">
                {data.http.method}
              </span>
              <span className="truncate font-mono text-[11px]">{data.http.url}</span>
            </span>
          ) : (
            subtitleText
          )}
        </p>

        {(isConditional || isLoop || data.collapsed) && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-[rgb(var(--wb-color-border-hairline))] pt-2">
            {isConditional && (
              <span
                className="inline-flex items-center gap-1 rounded-[6px] border border-[rgb(var(--wb-node-amber-border))] bg-[rgb(var(--wb-node-amber-bg))] px-1.5 py-px text-[10.5px] font-medium text-[rgb(var(--wb-node-amber-fg))]"
                title={`Condition: ${data.flowControl?.when}`}
              >
                <Split size={10} />
                When
              </span>
            )}
            {isLoop && (
              <span
                className="inline-flex items-center gap-1 rounded-[6px] border border-[rgb(var(--wb-node-blue-border))] bg-[rgb(var(--wb-node-blue-bg))] px-1.5 py-px text-[10.5px] font-medium text-[rgb(var(--wb-node-blue-fg))]"
                title="Loop strategy active"
              >
                <Repeat size={10} />
                Loop
              </span>
            )}
            {data.collapsed && (
              <span className="inline-flex items-center rounded-[6px] border border-[rgb(var(--wb-node-slate-border))] bg-[rgb(var(--wb-node-slate-bg))] px-1.5 py-px text-[10.5px] font-medium text-[rgb(var(--wb-node-slate-fg))]">
                Collapsed
              </span>
            )}
          </div>
        )}
      </div>

      <Handle
        type="source"
        position={sourcePosition}
        className={handleClass}
      />
    </div>
  );
};

export default memo(CustomNode);
