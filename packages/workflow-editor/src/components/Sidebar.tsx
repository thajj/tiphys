import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Box, FileJson, Globe, Layers, Database, PauseCircle, Split,
  Repeat, Search, LayoutTemplate, Plus,
  ChevronLeft, RefreshCw, AlertCircle, Loader2,
  FileCode2, Table, TrendingUp, X,
} from 'lucide-react';
import { cn } from '@tiphys/ui-platform';
import { argoService } from '../services/argoService';
import { getNodeIconTone } from './CustomNode';

// ─── Types ────────────────────────────────────────────────────────────────────

interface SidebarItem {
  label: string;
  desc: string;
  icon: React.ReactNode;
  toneKey?: string;
  data: any;
}

interface RemoteTemplate {
  metadata: { name: string; namespace: string; creationTimestamp?: string };
  spec?: { entrypoint?: string; templates?: any[] };
}

export interface SidebarProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  canEdit?: boolean;
  onAddNode?: (payload: any) => void;
  onAddPattern?: (payload: any) => void;
  onAddTemplate?: (payload: { name: string; namespace: string; rawTemplate: RemoteTemplate }) => void;
}

const getTemplateErrorMessage = (error: unknown) => {
  if (error instanceof Error) {
    const message = error.message.trim();
    if (message) {
      return message;
    }
  }

  return 'Unable to load templates from Argo.';
};

// ─── Drag helper ──────────────────────────────────────────────────────────────

const onDragStart = (event: React.DragEvent, nodeType: string, payload: any) => {
  event.dataTransfer.setData('application/reactflow', nodeType);
  event.dataTransfer.setData('application/payload', JSON.stringify(payload));
  event.dataTransfer.effectAllowed = 'move';
};

// ─── Section label ────────────────────────────────────────────────────────────

const SectionLabel = ({ label }: { label: string }) => (
  <p className="mb-1.5 mt-1 px-1 text-[11.5px] font-medium tracking-[-0.01em] text-[rgb(var(--wb-color-text-muted))]">
    {label}
  </p>
);

const cardChromeClass =
  'rounded-[9px] border border-transparent bg-transparent transition-[background-color,border-color] duration-150 hover:border-[rgb(var(--wb-color-border-hairline))] hover:bg-[rgb(var(--wb-color-bg-surface-hover))]';
const searchInputClass =
  'h-7 w-full rounded-[7px] border border-[rgb(var(--wb-color-border-subtle))] bg-[rgb(var(--wb-color-bg-base))] pl-7 pr-6 text-[12px] text-[rgb(var(--wb-color-text-primary))] outline-none transition-colors placeholder:text-[rgb(var(--wb-color-text-muted))] hover:border-[rgb(var(--wb-color-border-strong))] focus-visible:border-[rgb(var(--wb-color-accent-primary))] focus-visible:bg-[rgb(var(--wb-color-bg-surface))] focus-visible:ring-2 focus-visible:ring-[rgb(var(--wb-color-accent-primary)/0.2)]';

// ─── Node card ────────────────────────────────────────────────────────────────

const NodeCard: React.FC<{
  item: SidebarItem;
  type: 'custom' | 'pattern';
  payload?: any;
  canEdit: boolean;
  onAdd?: (payload: any) => void;
}> = ({ item, type, payload, canEdit, onAdd }) => {
  const colorClass = getNodeIconTone(item.toneKey || item.data?.type || type);
  const dragPayload = payload ?? item.data;
  const clickable = canEdit && Boolean(onAdd);
  const draggingRef = useRef(false);

  return (
    <div
      className={cn(
        'group flex items-center gap-2.5 px-2 py-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgb(var(--wb-color-accent-primary))]',
        canEdit ? 'cursor-grab active:cursor-grabbing' : 'cursor-default opacity-65',
        cardChromeClass,
      )}
      draggable={canEdit}
      role={clickable ? 'button' : undefined}
      tabIndex={clickable ? 0 : undefined}
      aria-label={clickable ? `Add ${item.label} step` : undefined}
      onDragStart={e => {
        if (!canEdit) return;
        draggingRef.current = true;
        onDragStart(e, type, dragPayload);
      }}
      onDragEnd={() => {
        draggingRef.current = false;
      }}
      onClick={() => {
        if (!clickable || draggingRef.current) return;
        onAdd?.(dragPayload);
      }}
      onKeyDown={e => {
        if (!clickable) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onAdd?.(dragPayload);
        }
      }}
      title={clickable ? `${item.desc} — Click or drag to canvas` : item.desc}
    >
      <div className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] border ${colorClass}`}>
        {item.icon}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[12.5px] font-medium leading-tight tracking-[-0.01em] text-[rgb(var(--wb-color-text-primary))]">{item.label}</p>
        <p className="truncate text-[11px] leading-tight text-[rgb(var(--wb-color-text-muted))]">{item.desc}</p>
      </div>
      {clickable ? (
        <Plus
          size={13}
          aria-hidden="true"
          className="shrink-0 text-[rgb(var(--wb-color-text-muted))] opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
        />
      ) : null}
    </div>
  );
};

// ─── Pattern card ─────────────────────────────────────────────────────────────

const PatternCard: React.FC<{
  item: any;
  canEdit: boolean;
  onAdd?: (payload: any) => void;
}> = ({ item, canEdit, onAdd }) => {
  const patternPayload = { ...item.payload, name: item.label };
  const clickable = canEdit && Boolean(onAdd);
  const draggingRef = useRef(false);

  return (
    <div
      className={cn(
        'group flex items-center gap-2.5 px-2 py-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgb(var(--wb-color-accent-primary))]',
        canEdit ? 'cursor-grab active:cursor-grabbing' : 'cursor-default opacity-65',
        cardChromeClass,
      )}
      draggable={canEdit}
      role={clickable ? 'button' : undefined}
      tabIndex={clickable ? 0 : undefined}
      aria-label={clickable ? `Add ${item.label} pattern` : undefined}
      onDragStart={e => {
        if (!canEdit) return;
        draggingRef.current = true;
        onDragStart(e, 'pattern', patternPayload);
      }}
      onDragEnd={() => {
        draggingRef.current = false;
      }}
      onClick={() => {
        if (!clickable || draggingRef.current) return;
        onAdd?.(patternPayload);
      }}
      onKeyDown={e => {
        if (!clickable) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onAdd?.(patternPayload);
        }
      }}
      title={clickable ? `${item.desc} — Click or drag to canvas` : item.desc}
    >
      <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] border border-[rgb(var(--wb-node-cyan-border))] bg-[rgb(var(--wb-node-cyan-bg))] text-[rgb(var(--wb-node-cyan-fg))]">
        {item.icon}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-1">
          <p className="truncate text-[12.5px] font-medium leading-tight tracking-[-0.01em] text-[rgb(var(--wb-color-text-primary))]">{item.label}</p>
          <span className="shrink-0 rounded-[5px] border border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-surface-subtle))] px-1 text-[10px] font-medium tabular-nums text-[rgb(var(--wb-color-text-muted))]">
            {item.payload.nodes.length}
          </span>
        </div>
        <p className="truncate text-[11px] leading-tight text-[rgb(var(--wb-color-text-muted))]">{item.desc}</p>
      </div>
    </div>
  );
};

// ─── Template card ────────────────────────────────────────────────────────────

const TemplateCard: React.FC<{
  tmpl: RemoteTemplate;
  canEdit: boolean;
  onAdd?: (payload: { name: string; namespace: string; rawTemplate: RemoteTemplate }) => void;
}> = ({ tmpl, canEdit, onAdd }) => {
  const name = tmpl.metadata?.name || 'Unknown';
  const ns   = tmpl.metadata?.namespace || 'default';
  const ct   = tmpl.spec?.templates?.length ?? 0;

  // Pass the full raw template so onDrop can expand it into individual nodes
  const payload = { name, namespace: ns, rawTemplate: tmpl };
  const clickable = canEdit && Boolean(onAdd);
  const draggingRef = useRef(false);

  return (
    <div
      className={cn(
        'group flex items-center gap-2.5 px-2 py-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgb(var(--wb-color-accent-primary))]',
        canEdit ? 'cursor-grab active:cursor-grabbing' : 'cursor-default opacity-65',
        cardChromeClass,
      )}
      draggable={canEdit}
      role={clickable ? 'button' : undefined}
      tabIndex={clickable ? 0 : undefined}
      aria-label={clickable ? `Add template ${name}` : undefined}
      onDragStart={e => {
        if (!canEdit) return;
        draggingRef.current = true;
        onDragStart(e, 'workflow-template', payload);
      }}
      onDragEnd={() => {
        draggingRef.current = false;
      }}
      onClick={() => {
        if (!clickable || draggingRef.current) return;
        onAdd?.(payload);
      }}
      onKeyDown={e => {
        if (!clickable) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onAdd?.(payload);
        }
      }}
      title={
        clickable
          ? `${name} (${ns}) — Click or drag to expand ${ct} step${ct !== 1 ? 's' : ''}`
          : `${name} (${ns}) — ${ct} step${ct !== 1 ? 's' : ''}`
      }
    >
      <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] border border-[rgb(var(--wb-node-green-border))] bg-[rgb(var(--wb-node-green-bg))] text-[rgb(var(--wb-node-green-fg))]">
        <FileCode2 size={13} />
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[12.5px] font-medium leading-tight tracking-[-0.01em] text-[rgb(var(--wb-color-text-primary))]">{name}</p>
        <p className="truncate text-[11px] leading-tight text-[rgb(var(--wb-color-text-muted))]">{ns} · {ct} step{ct !== 1 ? 's' : ''}</p>
      </div>
    </div>
  );
};

// ─── Main Sidebar ─────────────────────────────────────────────────────────────

const Sidebar: React.FC<SidebarProps> = ({
  open,
  onOpenChange,
  canEdit = true,
  onAddNode,
  onAddPattern,
  onAddTemplate,
}) => {
  const [internalOpen, setInternalOpen] = useState(false);
  const panelOpen = open ?? internalOpen;
  const setPanelOpen = useCallback((next: boolean) => {
    if (open === undefined) {
      setInternalOpen(next);
    }
    onOpenChange?.(next);
  }, [open, onOpenChange]);
  const [activeTab, setActiveTab] = useState<'library' | 'templates'>('library');
  const [search, setSearch] = useState('');

  // Remote templates
  const [templates, setTemplates]         = useState<RemoteTemplate[]>([]);
  const [templatesLoading, setLoading]    = useState(false);
  const [templatesError, setError]        = useState<string | null>(null);

  const fetchTemplates = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      setTemplates(await argoService.listWorkflowTemplates() || []);
    } catch (error) {
      setTemplates([]);
      setError(getTemplateErrorMessage(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { if (activeTab === 'templates') fetchTemplates(); }, [activeTab, fetchTemplates]);

  // ── Library data ──────────────────────────────────────────────────────────

  const primitives: SidebarItem[] = [
    { label: 'Container',     desc: 'Docker image step',       icon: <Box size={13} />,        data: { type: 'container',     label: 'Container',     container: { image: 'alpine:latest', command: 'echo hello' } } },
    { label: 'Script',        desc: 'Python / Bash inline',    icon: <FileJson size={13} />,   data: { type: 'script',        label: 'Script',        script: { image: 'python:3.9', source: 'print("hello")' } } },
    { label: 'HTTP Request',  desc: 'Call an external API',    icon: <Globe size={13} />,      data: { type: 'http',          label: 'HTTP Req',      http: { method: 'GET', url: 'https://api.example.com' } } },
    { label: 'Container Set', desc: 'Multi-container sidecar', icon: <Layers size={13} />,     data: { type: 'container-set', label: 'Sidecars',      containerSet: { containers: [{ image: 'nginx', name: 'main' }, { image: 'redis', name: 'cache' }] } } },
    { label: 'K8s Resource',  desc: 'Create / Delete K8s obj', icon: <Database size={13} />,   data: { type: 'resource',      label: 'K8s Resource',  resource: { action: 'create', manifest: 'apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: my-config' } } },
    { label: 'Suspend',       desc: 'Pause / await approval',  icon: <PauseCircle size={13} />,data: { type: 'suspend',       label: 'Pause',         suspend: { duration: '60s' } } },
  ];

  const flowControl: SidebarItem[] = [
    { label: 'Conditional', desc: 'Run if condition matches',  icon: <Split size={13} />,  toneKey: 'http',      data: { type: 'container', label: 'If Matches',  container: { image: 'alpine', command: 'echo matched' }, flowControl: { when: "{{tasks.prev.outputs.result}} == true" } } },
    { label: 'Loop (Map)',  desc: 'Fan-out over a list',       icon: <Repeat size={13} />, toneKey: 'container', data: { type: 'container', label: 'Process Item', container: { image: 'alpine', command: 'echo {{item}}' }, flowControl: { loop: { type: 'withItems', value: '["a","b","c"]' } } } },
  ];

  const patterns = [
    { label: 'ETL (GCS→BQ)',         desc: 'Extract Transform Load',     icon: <Table size={13} />,      payload: { type:'pattern', nodes:[{id:'p1',type:'custom',data:{type:'container',label:'Extract GCS',container:{image:'google/cloud-sdk:slim',command:'gsutil cp gs://{{inputs.parameters.bucket}}/{{inputs.parameters.file}} /tmp/data.csv'},outputs:{artifacts:[{name:'data',path:'/tmp/data.csv'}]}},position:{x:0,y:0}},{id:'p2',type:'custom',data:{type:'script',label:'Transform',script:{image:'python:3.9',source:'import pandas as pd\ndf=pd.read_csv("/tmp/data.csv")\ndf.dropna(inplace=True)\ndf.to_csv("/tmp/clean.csv",index=False)'},inputs:{artifacts:[{name:'input-data',path:'/tmp/data.csv',from:'{{tasks.extract-gcs.outputs.artifacts.data}}'}]},outputs:{artifacts:[{name:'clean',path:'/tmp/clean.csv'}]}},position:{x:300,y:0}},{id:'p3',type:'custom',data:{type:'container',label:'Load BigQuery',container:{image:'google/cloud-sdk:slim',command:'bq load --source_format=CSV mydataset.mytable /tmp/clean.csv'},inputs:{artifacts:[{name:'clean-data',path:'/tmp/clean.csv',from:'{{tasks.transform.outputs.artifacts.clean}}'}]}},position:{x:600,y:0}}], edges:[{id:'e1',source:'p1',target:'p2',type:'smoothstep'},{id:'e2',source:'p2',target:'p3',type:'smoothstep'}] } },
    { label: 'Monte Carlo Sim',       desc: 'Fan-out financial calc',     icon: <TrendingUp size={13} />, payload: { type:'pattern', nodes:[{id:'mc1',type:'custom',data:{type:'script',label:'Gen Scenarios',script:{image:'python:3.9',source:'import json,random\nscenarios=[{"id":i,"vol":random.uniform(0.1,0.5)} for i in range(100)]\nprint(json.dumps(scenarios))'},outputs:{parameters:[{name:'scenarios',valueFrom:{path:'/tmp/output'}}]}},position:{x:0,y:0}},{id:'mc2',type:'custom',data:{type:'script',label:'Simulate',script:{image:'python:numpy',source:'import numpy as np\nprint("Sim complete")'},flowControl:{loop:{type:'withParam',value:'{{tasks.gen-scenarios.outputs.parameters.scenarios}}'}}},position:{x:300,y:0}},{id:'mc3',type:'custom',data:{type:'script',label:'Aggregate',script:{image:'python:pandas',source:'print("Aggregating results...")'}},position:{x:600,y:0}}], edges:[{id:'emc1',source:'mc1',target:'mc2',type:'smoothstep'},{id:'emc2',source:'mc2',target:'mc3',type:'smoothstep'}] } },
  ];

  // ── Filter ────────────────────────────────────────────────────────────────

  const q = search.toLowerCase();
  const f = <T extends { label: string; desc: string }>(arr: T[]) =>
    q ? arr.filter(i => i.label.toLowerCase().includes(q) || i.desc.toLowerCase().includes(q)) : arr;

  const filteredTemplates = templates.filter(t => !q || t.metadata?.name?.toLowerCase().includes(q));

  const handleTabClick = (tab: 'library' | 'templates') => {
    if (panelOpen && activeTab === tab) {
      setPanelOpen(false);
      return;
    }
    setActiveTab(tab);
    setPanelOpen(true);
  };

  const tabToggle = (
    <div className="flex items-center rounded-[9px] border border-[rgb(var(--wb-color-border-subtle))] bg-[rgb(var(--wb-color-bg-surface-subtle))] p-0.5 wb-shadow-control">
      <button
        type="button"
        title="Library"
        aria-expanded={panelOpen && activeTab === 'library'}
        onClick={() => handleTabClick('library')}
        className={cn(
          'h-[26px] flex-1 rounded-[7px] px-3 text-[12.5px] font-medium tracking-[-0.01em] transition-[background-color,color,box-shadow] duration-150',
          panelOpen && activeTab === 'library'
            ? 'bg-[rgb(var(--wb-color-bg-surface))] text-[rgb(var(--wb-color-text-primary))] wb-shadow-control'
            : 'text-[rgb(var(--wb-color-text-secondary))] hover:text-[rgb(var(--wb-color-text-primary))]',
        )}
      >
        Library
      </button>
      <button
        type="button"
        title="Templates"
        aria-expanded={panelOpen && activeTab === 'templates'}
        onClick={() => handleTabClick('templates')}
        className={cn(
          'h-[26px] flex-1 rounded-[7px] px-3 text-[12.5px] font-medium tracking-[-0.01em] transition-[background-color,color,box-shadow] duration-150',
          panelOpen && activeTab === 'templates'
            ? 'bg-[rgb(var(--wb-color-bg-surface))] text-[rgb(var(--wb-color-text-primary))] wb-shadow-control'
            : 'text-[rgb(var(--wb-color-text-secondary))] hover:text-[rgb(var(--wb-color-text-primary))]',
        )}
      >
        Templates
      </button>
    </div>
  );

  // ── Render (always overlays canvas — never takes layout width) ────────────

  return (
    <div className="pointer-events-none absolute left-3 top-3 z-20 flex max-h-[calc(100%-1.5rem)] w-[224px] flex-col gap-2">
      <div className="pointer-events-auto shrink-0">
        {tabToggle}
      </div>

      {panelOpen ? (
        <div
          id="sidebar-panel"
          className="pointer-events-auto flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-[rgb(var(--wb-color-border-subtle))] bg-[rgb(var(--wb-color-bg-surface))] wb-shadow-popover"
        >
          <div className="flex shrink-0 items-center gap-1 border-b border-[rgb(var(--wb-color-border-hairline))] px-2 py-2">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[rgb(var(--wb-color-text-muted))]" />
              <input
                type="text"
                aria-label={activeTab === 'library' ? 'Search steps' : 'Filter templates'}
                placeholder={activeTab === 'library' ? 'Search steps…' : 'Filter templates…'}
                className={cn(searchInputClass, activeTab === 'templates' && 'pr-12')}
                value={search}
                onChange={e => setSearch(e.target.value)}
              />
              {search ? (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear search"
                  className={cn(
                    'absolute top-1/2 -translate-y-1/2 rounded p-0.5 text-[rgb(var(--wb-color-text-muted))] hover:text-[rgb(var(--wb-color-text-primary))]',
                    activeTab === 'templates' ? 'right-6' : 'right-1.5',
                  )}
                >
                  <X size={11} />
                </button>
              ) : null}
              {activeTab === 'templates' ? (
                <button
                  type="button"
                  onClick={fetchTemplates}
                  className="absolute right-1 top-1/2 -translate-y-1/2 rounded p-1 text-[rgb(var(--wb-color-text-muted))] transition hover:bg-[rgb(var(--wb-color-bg-surface-hover))] hover:text-[rgb(var(--wb-color-text-primary))]"
                  title="Refresh"
                >
                  <RefreshCw size={11} className={templatesLoading ? 'animate-spin' : ''} />
                </button>
              ) : null}
            </div>
            <button
              type="button"
              title="Collapse panel"
              onClick={() => setPanelOpen(false)}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] text-[rgb(var(--wb-color-text-muted))] transition-colors hover:bg-[rgb(var(--wb-color-bg-surface-hover))] hover:text-[rgb(var(--wb-color-text-primary))]"
            >
              <ChevronLeft size={14} />
            </button>
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto px-2 pb-3 pt-2 custom-scrollbar">
            {activeTab === 'library' && (
              <>
                {f(primitives).length > 0 && (
                  <div>
                    <SectionLabel label="Primitives" />
                    <div className="space-y-0.5">
                      {f(primitives).map(item => (
                        <NodeCard
                          key={item.label}
                          item={item}
                          type="custom"
                          canEdit={canEdit}
                          onAdd={onAddNode}
                        />
                      ))}
                    </div>
                  </div>
                )}
                {f(flowControl).length > 0 && (
                  <div>
                    <SectionLabel label="Flow control" />
                    <div className="space-y-0.5">
                      {f(flowControl).map(item => (
                        <NodeCard
                          key={item.label}
                          item={item}
                          type="custom"
                          canEdit={canEdit}
                          onAdd={onAddNode}
                        />
                      ))}
                    </div>
                  </div>
                )}
                {f(patterns).length > 0 && (
                  <div>
                    <SectionLabel label="Patterns" />
                    <div className="space-y-0.5">
                      {f(patterns).map(item => (
                        <PatternCard
                          key={item.label}
                          item={item}
                          canEdit={canEdit}
                          onAdd={onAddPattern}
                        />
                      ))}
                    </div>
                  </div>
                )}
                {f(primitives).length === 0 && f(flowControl).length === 0 && f(patterns).length === 0 && (
                  <p className="py-6 text-center text-[12px] text-[rgb(var(--wb-color-text-muted))]">No results for &ldquo;{search}&rdquo;</p>
                )}
              </>
            )}

            {activeTab === 'templates' && (
              <>
                {templatesLoading && (
                  <div className="flex flex-col items-center gap-2 py-8 text-[rgb(var(--wb-color-text-muted))]">
                    <Loader2 size={18} className="animate-spin" />
                    <span className="text-[12px]">Connecting…</span>
                  </div>
                )}
                {!templatesLoading && templatesError && (
                  <div className="mx-0.5 mt-1 flex flex-col items-center gap-1.5 rounded-lg border border-[rgb(var(--wb-node-amber-border))] bg-[rgb(var(--wb-node-amber-bg))] p-3 text-center">
                    <AlertCircle size={16} className="text-[rgb(var(--wb-node-amber-fg))]" />
                    <p className="text-[12px] font-semibold text-[rgb(var(--wb-color-text-primary))]">Templates Unavailable</p>
                    <p className="text-[11px] leading-relaxed text-[rgb(var(--wb-color-text-secondary))]">{templatesError}</p>
                    <button onClick={fetchTemplates} className="mt-0.5 text-[11.5px] font-medium text-[rgb(var(--wb-node-amber-fg))] underline underline-offset-2 hover:no-underline">
                      Retry
                    </button>
                  </div>
                )}
                {!templatesLoading && !templatesError && filteredTemplates.length === 0 && (
                  <div className="flex flex-col items-center gap-1.5 px-2 py-8 text-center text-[rgb(var(--wb-color-text-muted))]">
                    <LayoutTemplate size={18} />
                    <p className="text-[12px] font-medium text-[rgb(var(--wb-color-text-secondary))]">
                      {search ? `No templates match "${search}"` : 'No templates yet'}
                    </p>
                    {!search ? (
                      <p className="text-[11px] leading-relaxed">
                        Publish a workflow from the top bar to reuse it across pipelines.
                      </p>
                    ) : null}
                  </div>
                )}
                {!templatesLoading && !templatesError && filteredTemplates.length > 0 && (
                  <div>
                    <SectionLabel label={`Remote (${filteredTemplates.length})`} />
                    <div className="space-y-0.5">
                      {filteredTemplates.map(t => (
                        <TemplateCard
                          key={t.metadata.name}
                          tmpl={t}
                          canEdit={canEdit}
                          onAdd={onAddTemplate}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
};

export default Sidebar;
