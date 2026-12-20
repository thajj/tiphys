import React, { useEffect, useId, useLayoutEffect, useState, useRef } from 'react';
import type { AppNode, FlowNodeData, NameValue, ContainerConfig, Artifact } from '@tiphys/workflow-domain';
import { Trash2, Plus, X, Cpu, HardDrive, Split, Repeat, ArrowRightCircle, Layers, Code, FolderOpen, Package, Cloud, Zap, Calendar, Sparkles, Loader2, ChevronDown, ChevronUp, Maximize2, RefreshCw, Lock } from 'lucide-react';
import { geminiService } from '../services/geminiService';
import Editor, { useMonaco } from '@monaco-editor/react';
import { getWorkflowRuntime } from '../platform/runtime';
import { draftMirrorStorage } from '../platform/storage';
import { Button, handleTabListKeyDown, Tooltip, usePlatformTheme } from '@tiphys/ui-platform';
import { ConfirmationDialog } from './ConfirmationDialog';
import { YamlDocumentEditor, yamlSyntaxError } from './YamlDocumentEditor';
import { ensureMonacoYaml, yamlModelPaths } from '../yaml/monacoYaml';
import { NodeIcon, getNodeIconTone } from './CustomNode';

interface NodeConfigPanelProps {
  selectedNode: AppNode | null;
  onChange: (id: string, data: any) => void;
  onDelete: (id: string) => void;
}

type ExpandedField = {
  title: string;
  value: string;
  language: string;
  path: string[];
  trigger: HTMLButtonElement;
};

function FullscreenEditor({ field, readOnly, onSave, onClose }: {
  field: ExpandedField;
  readOnly: boolean;
  onSave: (value: string) => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const { theme } = usePlatformTheme();
  const monaco = useMonaco();
  const [draft, setDraft] = useState(field.value);
  const [diagnostic, setDiagnostic] = useState('');
  const [saveError, setSaveError] = useState('');
  const error = diagnostic || saveError;
  const isYaml = field.language === 'yaml';

  const save = () => {
    if (readOnly || error) return;
    if (isYaml) {
      const problem = yamlSyntaxError(draft);
      if (problem) {
        setSaveError(problem);
        return;
      }
    }
    onSave(draft);
  };

  useLayoutEffect(() => {
    const dialog = dialogRef.current!;
    // The native top layer escapes the inspector's transform and clipping.
    dialog.showModal();
    return () => {
      dialog.close();
      field.trigger.focus({ preventScroll: true });
      field.trigger.closest('[data-code-field]')?.scrollIntoView?.({ block: 'nearest' });
    };
  }, [field.trigger]);

  return (
    <dialog
      ref={dialogRef}
      role="dialog"
      data-testid="node-fullscreen-editor"
      aria-labelledby={titleId}
      className="nokey wb-tokenized-panel fixed inset-0 m-0 h-[100dvh] w-screen max-h-none max-w-none overflow-hidden border-0 p-0 open:flex open:flex-col"
      onCancel={event => { event.preventDefault(); onClose(); }}
      onPaste={event => event.stopPropagation()}
      onKeyDownCapture={event => {
        // Monaco consumes editor shortcuts before they bubble to the dialog.
        if (event.nativeEvent.isComposing) return;
        const saveShortcut = (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 's';
        if (event.key !== 'Escape' && !saveShortcut) return;
        event.preventDefault();
        event.stopPropagation();
        if (saveShortcut) save();
        else onClose();
      }}
      onKeyDown={event => event.stopPropagation()}
    >
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-sidebar))] px-4 py-3">
        <h2 id={titleId} className="flex items-center gap-2 text-sm font-semibold">
          <Code aria-hidden size={17} /> {field.title}
          {readOnly && <Lock aria-hidden size={13} />}
        </h2>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={onClose}>{readOnly ? 'Close' : 'Cancel'}</Button>
          {!readOnly && <Button aria-keyshortcuts="Control+S Meta+S" disabled={!!error} onClick={save}>Save and close</Button>}
        </div>
      </header>
      {error && <p role="alert" className="max-h-[25%] overflow-y-auto break-words px-4 py-2 text-sm text-[rgb(var(--wb-color-status-error))]">{error}</p>}
      <div className="min-h-0 min-w-0 flex-1">
        <Editor
          height="100%"
          theme={theme === 'dark' ? 'vs-dark' : 'vs-light'}
          language={field.language}
          value={draft}
          beforeMount={isYaml ? ensureMonacoYaml : undefined}
          path={isYaml ? `file:///expanded-resource-${titleId}.yaml` : undefined}
          saveViewState={false}
          onMount={editor => { editor.layout(); editor.focus(); }}
          onChange={value => {
            setSaveError('');
            setDraft(value ?? '');
          }}
          onValidate={markers => {
            if (!isYaml || readOnly) return;
            const first = markers.find(marker => marker.severity === monaco?.MarkerSeverity.Error);
            setDiagnostic(first ? `Line ${first.startLineNumber}, column ${first.startColumn}. ${first.message}` : '');
          }}
          options={{
            ariaLabel: field.title,
            automaticLayout: true,
            readOnly,
            domReadOnly: readOnly,
            fontSize: 14,
            minimap: { enabled: false },
            padding: { top: 16, bottom: 16 },
            scrollBeyondLastLine: false,
            tabSize: isYaml ? 2 : 4,
            tabFocusMode: true,
            wordWrap: 'on',
          }}
        />
      </div>
    </dialog>
  );
}

const NodeConfigPanel: React.FC<NodeConfigPanelProps> = ({ selectedNode, onChange, onDelete }) => {
  const { theme } = usePlatformTheme();
  const fieldId = useId();
  const [formData, setFormData] = useState<FlowNodeData | null>(null);
  const [activeTab, setActiveTab] = useState<'props' | 'logic' | 'io' | 'adv'>('props');
  const tabPanel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (tabPanel.current) tabPanel.current.scrollTop = 0;
  }, [activeTab]);
  const [requestedContainerIdx, setActiveContainerIdx] = useState(0);
  // Undo can remove the selected container without going through removeContainer.
  const activeContainerIdx = Math.min(requestedContainerIdx, Math.max(0, (formData?.containerSet?.containers?.length ?? 0) - 1));
  const [showAiEdit, setShowAiEdit] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const aiRequestVersion = useRef(0);
  const latestChange = useRef(onChange);
  useEffect(() => { latestChange.current = onChange; }, [onChange]);
  const [expanded, setExpanded] = useState<ExpandedField | null>(null);
  const [manifestRevision, setManifestRevision] = useState(0);
  const [editingManifest, setEditingManifest] = useState(false);
  const monaco = useMonaco();
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(false);

  const prevNodeIdRef = useRef<string | null>(null);
  const prevNodeDataRef = useRef<string | null>(null);
  const { permissions, featureFlags } = getWorkflowRuntime().shell;
  const canEdit = permissions.canEditWorkflow;
  const canUseAI = canEdit && featureFlags.aiAssistant && permissions.canUseAI;
  const editorTheme = theme === 'dark' ? 'vs-dark' : 'vs-light';

  useEffect(() => () => {
    // A captured callback must not mutate another workflow after this inspector
    // unmounts, even when the next workflow reuses the same node IDs.
    aiRequestVersion.current += 1;
  }, []);

  useEffect(() => {
    if (selectedNode) {
        const nextData = JSON.stringify(selectedNode.data);
        if (selectedNode.id !== prevNodeIdRef.current) {
            aiRequestVersion.current += 1;
            setAiLoading(false);
            setAiError(null);
            setFormData(JSON.parse(JSON.stringify(selectedNode.data)));
            prevNodeIdRef.current = selectedNode.id;
            setShowAiEdit(false); // Reset AI Edit on node switch
            setAiPrompt('');
            setActiveContainerIdx(0);
            setExpanded(null);
            setEditingManifest(false);
            setShowDeleteConfirmation(false);
        } else if (nextData !== prevNodeDataRef.current) {
            aiRequestVersion.current += 1;
            setAiLoading(false);
            if (aiLoading) setAiError('AI edit was discarded because the node changed. Review your changes and try again.');
            // Parent echoes of local edits should not replace the current form
            // object. Actual external updates (undo, YAML, etc.) must resync it.
            setFormData(current => JSON.stringify(current) === nextData ? current : JSON.parse(nextData));
        }
        prevNodeDataRef.current = nextData;
    } else {
        aiRequestVersion.current += 1;
        setAiLoading(false);
        setAiError(null);
        setFormData(null);
        prevNodeIdRef.current = null;
        prevNodeDataRef.current = null;
    }
  }, [selectedNode]);

  const updateField = (path: string[], value: any) => {
    if (!canEdit || !formData || !selectedNode) return;
    aiRequestVersion.current += 1;
    if (aiLoading) setAiError('AI edit was discarded because the node changed. Review your changes and try again.');
    setAiLoading(false);
    const newData = JSON.parse(JSON.stringify(formData));

    let current = newData;
    for (let i = 0; i < path.length - 1; i++) {
        if (!current[path[i]]) current[path[i]] = {};
        current = current[path[i]];
    }
    current[path[path.length - 1]] = value;

    setFormData(newData);
    onChange(selectedNode.id, newData);
  };

  const handleAiEdit = async () => {
    if (!aiPrompt.trim() || !formData || !selectedNode || !canUseAI || aiLoading) return;
    const requestVersion = ++aiRequestVersion.current;
    setAiLoading(true);
    setAiError(null);
    try {
        const updatedData = await geminiService.editNode(formData, aiPrompt);
        if (requestVersion !== aiRequestVersion.current || !getWorkflowRuntime().shell.permissions.canEditWorkflow) return;
        setFormData(updatedData);
        latestChange.current(selectedNode.id, updatedData);
        setShowAiEdit(false);
        setAiPrompt('');
    } catch (e) {
        if (requestVersion === aiRequestVersion.current) {
            setAiError(e instanceof Error ? e.message : 'AI editing failed. Please try again.');
        }
    } finally {
        if (requestVersion === aiRequestVersion.current) setAiLoading(false);
    }
  };

  const handleNameValueChange = (
      arrayPath: string[],
      index: number,
      field: 'name' | 'value',
      val: string
  ) => {
    if (!formData) return;
    let list: any[] = arrayPath.reduce((obj, key) => obj && obj[key], formData as any) || [];
    const newList = [...list];
    if (!newList[index]) newList[index] = { name: '', value: '' };
    newList[index] = { ...newList[index], [field]: val };
    updateField(arrayPath, newList);
  };

  const addNameValue = (arrayPath: string[]) => {
      let list: any[] = arrayPath.reduce((obj, key) => obj && obj[key], formData as any) || [];
      updateField(arrayPath, [...list, { name: '', value: '' }]);
  };

  const removeNameValue = (arrayPath: string[], index: number) => {
      let list: any[] = arrayPath.reduce((obj, key) => obj && obj[key], formData as any) || [];
      updateField(arrayPath, list.filter((_, i) => i !== index));
  };

  // --- Artifact Helpers ---
  const handleArtifactChange = (
      type: 'inputs' | 'outputs',
      index: number,
      field: keyof Artifact | string,
      val: any
  ) => {
    if (!formData) return;
    const artifacts = formData[type]?.artifacts || [];
    const newArtifacts = [...artifacts];
    if (!newArtifacts[index]) return;

    if (field.includes('.')) {
        const [parent, child] = field.split('.');
        if (parent === 'gcs') {
             newArtifacts[index] = {
                 ...newArtifacts[index],
                 gcs: { ...(newArtifacts[index].gcs || { bucket: '', key: '' }), [child]: val }
             };
        } else if (parent === 's3') {
             newArtifacts[index] = {
                 ...newArtifacts[index],
                 s3: { ...(newArtifacts[index].s3 || { bucket: '', key: '' }), [child]: val }
             };
        }
    } else {
        newArtifacts[index] = { ...newArtifacts[index], [field]: val };
    }

    updateField([type, 'artifacts'], newArtifacts);
  };

  const addArtifact = (type: 'inputs' | 'outputs') => {
      const artifacts = formData?.[type]?.artifacts || [];
      updateField([type, 'artifacts'], [...artifacts, { name: 'artifact', path: '/tmp/data', type: 'container' }]);
  };

  const removeArtifact = (type: 'inputs' | 'outputs', index: number) => {
      const artifacts = formData?.[type]?.artifacts || [];
      updateField([type, 'artifacts'], artifacts.filter((_, i) => i !== index));
  };

  // --- Volume Mount Helpers ---
  const handleVolumeMountChange = (
      arrayPath: string[],
      index: number,
      field: 'name' | 'mountPath',
      val: string
  ) => {
    if (!formData) return;
    let list: any[] = arrayPath.reduce((obj, key) => obj && obj[key], formData as any) || [];
    const newList = [...list];
    if (!newList[index]) newList[index] = { name: '', mountPath: '' };
    newList[index] = { ...newList[index], [field]: val };
    updateField(arrayPath, newList);
  };

  const addVolumeMount = (arrayPath: string[]) => {
      let list: any[] = arrayPath.reduce((obj, key) => obj && obj[key], formData as any) || [];
      updateField(arrayPath, [...list, { name: '', mountPath: '' }]);
  };

  const removeVolumeMount = (arrayPath: string[], index: number) => {
      let list: any[] = arrayPath.reduce((obj, key) => obj && obj[key], formData as any) || [];
      updateField(arrayPath, list.filter((_, i) => i !== index));
  };

  // --- ContainerSet Helpers ---
  const addContainer = () => {
      const containers = formData?.containerSet?.containers || [];
      const names = new Set(containers.map(container => container.name));
      let number = containers.length + 1;
      while (names.has(`container-${number}`)) number++;
      updateField(['containerSet', 'containers'], [...containers, { name: `container-${number}`, image: 'alpine', command: '' }]);
      setActiveContainerIdx(containers.length);
  };

  const removeContainer = (idx: number) => {
      const containers = formData?.containerSet?.containers || [];
      if (containers.length <= 1) return; // Prevent deleting last container
      const newContainers = containers.filter((_, i) => i !== idx);
      updateField(['containerSet', 'containers'], newContainers);
      setActiveContainerIdx(Math.max(0, idx - 1));
  };

  const updateContainerField = (idx: number, field: keyof ContainerConfig | string, value: any) => {
      updateField(['containerSet', 'containers', String(idx), ...field.split('.')], value);
  };

  if (!selectedNode || !formData) {
    return null; // Don't render anything if no node is selected, cleaner floating UI
  }

  // Helper to get nested safe values
  const getContainer = () => formData.container || { image: '', command: '' };
  const getScript = () => formData.script || { image: 'python:3.9', source: '' };
  const getHttp = () => formData.http || { method: 'GET', url: '' };
  const getResource = () => formData.resource || { action: 'create', manifest: '' };
  const getContainerSet = () => formData.containerSet || { containers: [] };

  const inlineEditorOptions = {
      readOnly: !canEdit, domReadOnly: !canEdit, tabFocusMode: true, automaticLayout: true,
      minimap: { enabled: false }, scrollBeyondLastLine: false,
      lineNumbersMinChars: 2, lineDecorationsWidth: 8, folding: false,
      padding: { top: 8, bottom: 8 }, fontSize: 12, wordWrap: 'on' as const,
      fixedOverflowWidgets: true,
  };
  const inputBaseClass = "min-w-0 w-full rounded-lg border border-[rgb(var(--wb-color-border-subtle))] bg-[rgb(var(--wb-color-bg-surface))] px-2.5 py-1.5 text-[13px] leading-5 text-[rgb(var(--wb-color-text-primary))] outline-none transition-colors placeholder:text-[rgb(var(--wb-color-text-muted))] hover:border-[rgb(var(--wb-color-border-strong))] focus-visible:border-[rgb(var(--wb-color-accent-primary))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgb(var(--wb-color-accent-primary)/0.2)]";
  const smallInputClass = "min-w-0 max-w-full rounded-[7px] border border-[rgb(var(--wb-color-border-subtle))] bg-[rgb(var(--wb-color-bg-surface))] px-2 py-1.5 text-[12px] text-[rgb(var(--wb-color-text-primary))] outline-none transition-colors placeholder:text-[rgb(var(--wb-color-text-muted))] hover:border-[rgb(var(--wb-color-border-strong))] focus-visible:border-[rgb(var(--wb-color-accent-primary))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgb(var(--wb-color-accent-primary)/0.2)]";
  const labelClass = "text-[12px] font-medium tracking-[-0.01em] text-[rgb(var(--wb-color-text-secondary))]";
  const sectionCardClass = "rounded-[10px] border border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-base))]";
  const subtleButtonClass = "border border-[rgb(var(--wb-color-border-subtle))] bg-[rgb(var(--wb-color-bg-surface))] text-[rgb(var(--wb-color-text-primary))] wb-shadow-control hover:border-[rgb(var(--wb-color-border-strong))] hover:bg-[rgb(var(--wb-color-bg-surface-hover))]";
  const accentButtonClass = "border border-[rgb(var(--wb-node-blue-border))] bg-[rgb(var(--wb-node-blue-bg))] text-[rgb(var(--wb-node-blue-fg))]";
  const dividerClass = "border-[rgb(var(--wb-color-border-hairline))]";
  const sectionTitleClass = "font-semibold tracking-[-0.01em] text-[rgb(var(--wb-color-text-primary))]";
  const secondaryTextClass = "text-[rgb(var(--wb-color-text-secondary))]";
  const mutedTextClass = "text-[rgb(var(--wb-color-text-muted))]";
  const inlineActionClass = "text-[12px] font-medium text-[rgb(var(--wb-color-accent-primary))] transition-colors hover:text-[rgb(var(--wb-color-accent-primary-hover))]";
  const iconButtonClass = "grid h-6 w-6 shrink-0 place-items-center rounded-[6px] p-1 text-[rgb(var(--wb-color-text-muted))] transition-colors hover:bg-[rgb(var(--wb-color-bg-surface-hover))] hover:text-[rgb(var(--wb-color-text-primary))]";
  const removeButtonClass = "grid h-6 w-6 shrink-0 place-items-center rounded-[6px] p-1 text-[rgb(var(--wb-color-text-muted))] transition-colors hover:bg-[rgb(var(--wb-color-status-error)/0.1)] hover:text-[rgb(var(--wb-color-status-error))]";
  const editorFrameClass = "overflow-hidden rounded-lg border border-[rgb(var(--wb-color-border-subtle))] bg-[rgb(var(--wb-color-bg-surface))]";
  const emptyStateClass = "text-[12px] text-[rgb(var(--wb-color-text-muted))]";
  const checkboxClass = "h-4 w-4 rounded border-[rgb(var(--wb-color-border-subtle))] bg-[rgb(var(--wb-color-bg-surface))] text-[rgb(var(--wb-color-accent-primary))] focus:ring-[rgb(var(--wb-color-accent-primary)/0.2)]";

  const expandButton = (title: string, value: string, language: string, path: string[]) => {
      const label = `Expand ${title.toLowerCase()}`;
      return (
          <button type="button" className={iconButtonClass} aria-label={label} title={label}
              onClick={event => {
                  // Read pending inline YAML without sharing its live model with the dialog.
                  const inline = language === 'yaml' && editingManifest && monaco
                      ? monaco.editor.getModel(monaco.Uri.parse(yamlModelPaths.resourceManifest))
                      : null;
                  setExpanded({ title, value: inline?.getValue() ?? value, language, path, trigger: event.currentTarget });
              }}>
              <Maximize2 size={14} />
          </button>
      );
  };

  const renderArtifactForm = (type: 'inputs' | 'outputs') => {
      const artifacts = formData?.[type]?.artifacts || [];
      const artifactLabel = type === 'inputs' ? 'Input artifact' : 'Output artifact';

      return (
         <div className="space-y-4">
             <div className={`flex items-center justify-between border-b pb-2 ${dividerClass}`}>
                <label className={`${labelClass} flex items-center gap-2`}>
                   <Package size={14} /> {artifactLabel}s
                </label>
                <button aria-label={`Add ${artifactLabel.toLowerCase()}`} disabled={!canEdit} onClick={() => addArtifact(type)} className={`flex items-center gap-1 ${inlineActionClass}`}><Plus size={10}/> Add</button>
             </div>
             {artifacts.map((a: Artifact, idx: number) => (
                <div key={idx} className={`${sectionCardClass} space-y-2 p-3 transition-colors hover:border-[rgb(var(--wb-color-accent-primary)/0.32)]`}>
                     <div className="flex justify-between items-center">
                         <div className="flex items-center gap-2">
                            <span className={`text-[10px] font-bold ${mutedTextClass}`}>ARTIFACT {idx+1}</span>
                            <select aria-label={`${artifactLabel} ${idx + 1} type`} disabled={!canEdit}
                                value={a.type || 'container'}
                                onChange={(e) => handleArtifactChange(type, idx, 'type', e.target.value)}
                                className={`${smallInputClass} px-1.5 py-0.5 text-[10px]`}
                            >
                                <option value="container">Internal</option>
                                <option value="gcs">GCS</option>
                                <option value="s3">S3</option>
                                <option value="git">Git</option>
                            </select>
                         </div>
                         <button aria-label={`Remove ${artifactLabel.toLowerCase()} ${idx + 1}`} disabled={!canEdit} onClick={() => removeArtifact(type, idx)} className={removeButtonClass}><X size={14} /></button>
                     </div>

                     <div className="grid grid-cols-2 gap-2">
                        <input aria-label={`${artifactLabel} ${idx + 1} name`} disabled={!canEdit} placeholder="Name" value={a.name} onChange={(e) => handleArtifactChange(type, idx, 'name', e.target.value)} className={smallInputClass} />
                        <input aria-label={`${artifactLabel} ${idx + 1} mount path`} disabled={!canEdit} placeholder="Mount Path" value={a.path} onChange={(e) => handleArtifactChange(type, idx, 'path', e.target.value)} className={`${smallInputClass} font-mono`} />
                     </div>

                     {/* GCS Config */}
                     {a.type === 'gcs' && (
                        <div className="mt-1 grid grid-cols-1 gap-2 rounded-xl border border-[rgb(var(--wb-color-accent-primary)/0.22)] bg-[rgb(var(--wb-color-accent-primary)/0.08)] p-2">
                             <div className="flex items-center gap-1 text-[10px] font-bold text-[rgb(var(--wb-color-accent-primary))]"><Cloud size={10}/> GCS Configuration</div>
                             <input aria-label={`${artifactLabel} ${idx + 1} bucket`} disabled={!canEdit} placeholder="Bucket" value={a.gcs?.bucket || ''} onChange={(e) => handleArtifactChange(type, idx, 'gcs.bucket', e.target.value)} className={smallInputClass} />
                             <input aria-label={`${artifactLabel} ${idx + 1} key`} disabled={!canEdit} placeholder="Key" value={a.gcs?.key || ''} onChange={(e) => handleArtifactChange(type, idx, 'gcs.key', e.target.value)} className={smallInputClass} />
                        </div>
                     )}

                     {/* S3 Config (Simplified) */}
                     {a.type === 's3' && (
                        <div className="mt-1 grid grid-cols-1 gap-2 rounded-xl border border-[rgb(var(--wb-color-status-warning)/0.24)] bg-[rgb(var(--wb-color-status-warning)/0.08)] p-2">
                             <div className="flex items-center gap-1 text-[10px] font-bold text-[rgb(var(--wb-color-status-warning))]"><Cloud size={10}/> S3 Configuration</div>
                             <input aria-label={`${artifactLabel} ${idx + 1} bucket`} disabled={!canEdit} placeholder="Bucket" value={a.s3?.bucket || ''} onChange={(e) => handleArtifactChange(type, idx, 's3.bucket', e.target.value)} className={smallInputClass} />
                             <input aria-label={`${artifactLabel} ${idx + 1} key`} disabled={!canEdit} placeholder="Key" value={a.s3?.key || ''} onChange={(e) => handleArtifactChange(type, idx, 's3.key', e.target.value)} className={smallInputClass} />
                        </div>
                     )}

                     {type === 'inputs' && (
                        <div className="mt-2">
                            <label htmlFor={`${fieldId}-artifact-${type}-${idx}-from`} className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-[rgb(var(--wb-color-text-muted))]">Artifact reference</label>
                            <input id={`${fieldId}-artifact-${type}-${idx}-from`} disabled={!canEdit}
                                placeholder="{{steps.step-name.outputs.artifacts.artifact-name}}"
                                value={a.from || ''}
                                onChange={(e) => handleArtifactChange(type, idx, 'from', e.target.value)}
                                className={`${smallInputClass} font-mono w-full`}
                            />
                        </div>
                     )}
                </div>
             ))}
             {(!artifacts.length) && <div className={emptyStateClass}>No {type} artifacts defined.</div>}
         </div>
      );
  };

  return (
    <div className="wb-tokenized-panel flex h-full w-full flex-col overflow-hidden bg-[rgb(var(--wb-color-bg-surface))]" id="config-panel">
      {/* Header */}
      <div className="border-b border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-sidebar))]">
        <div className="flex items-center justify-between gap-2 px-4 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
                <div className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] border ${getNodeIconTone(formData.type)}`}>
                    <NodeIcon type={formData.type} size={13} />
                </div>
                <div className="min-w-0">
                    <h2 className={`truncate text-[13.5px] leading-tight ${sectionTitleClass}`}>
                        {formData.label}
                    </h2>
                    <p className={`mt-0.5 text-[11px] capitalize ${mutedTextClass}`}>{formData.type.replace(/-/g, ' ')}</p>
                </div>
            </div>

            {canUseAI ? (
              <button
                  type="button"
                  aria-expanded={showAiEdit}
                  onClick={() => setShowAiEdit(!showAiEdit)}
                  className={`flex h-7 shrink-0 items-center gap-1.5 rounded-[7px] px-2.5 text-[12px] font-medium transition-all ${showAiEdit ? accentButtonClass : subtleButtonClass}`}
              >
                  <Sparkles size={12} className="text-[rgb(var(--wb-color-accent-primary))]" />
                  Edit with AI
                  {showAiEdit ? <ChevronUp size={12}/> : <ChevronDown size={12}/>}
              </button>
            ) : (
              <Tooltip
                label="AI disabled"
                description="AI-assisted generation and analysis are routed through the platform gateway and are currently disabled for this role or environment."
                side="bottom"
                align="end"
                focusable
              >
                <button
                    type="button"
                    disabled
                    className="flex h-7 shrink-0 cursor-not-allowed items-center gap-1.5 rounded-[7px] border border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-surface-subtle))] px-2.5 text-[12px] font-medium text-[rgb(var(--wb-color-text-muted))] opacity-75"
                >
                    <Sparkles size={12} className="opacity-70" />
                    Edit with AI
                    <Lock size={10} className="opacity-70" />
                </button>
              </Tooltip>
            )}
        </div>

        {/* AI Edit Overlay */}
        {showAiEdit && canUseAI && (
            <div className="border-t border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-base))] px-4 py-3">
                 <div className="rounded-lg border border-[rgb(var(--wb-color-border-subtle))] bg-[rgb(var(--wb-color-bg-surface))] p-2.5 wb-shadow-control">
                    <label htmlFor={`${fieldId}-ai`} className={`mb-1.5 block text-[11px] font-medium ${mutedTextClass}`}>AI instruction</label>
                    <div className="flex gap-2">
                        <textarea id={`${fieldId}-ai`} disabled={!canEdit}
                            value={aiPrompt}
                            onChange={(e) => setAiPrompt(e.target.value)}
                            className="min-w-0 flex-1 resize-none rounded-md border border-[rgb(var(--wb-color-border-subtle))] bg-[rgb(var(--wb-color-bg-base))] p-2 font-sans text-[12px] text-[rgb(var(--wb-color-text-primary))] outline-none transition-colors placeholder:text-[rgb(var(--wb-color-text-muted))] focus-visible:border-[rgb(var(--wb-color-accent-primary))] focus-visible:bg-[rgb(var(--wb-color-bg-surface))] focus-visible:ring-2 focus-visible:ring-[rgb(var(--wb-color-accent-primary)/0.2)]"
                            placeholder="e.g. Change image to node:18, add environment variable API_KEY, and set memory limit to 1Gi"
                            rows={2}
                        />
                        <button
                            type="button"
                            onClick={handleAiEdit}
                            aria-label="Apply AI instruction"
                            disabled={aiLoading || !aiPrompt.trim()}
                            className="flex items-center justify-center rounded-lg border border-[rgb(var(--wb-color-accent-primary-hover)/0.35)] bg-[rgb(var(--wb-color-accent-primary))] px-2.5 py-1 text-white transition-colors hover:bg-[rgb(var(--wb-color-accent-primary-hover))] disabled:cursor-not-allowed disabled:opacity-45"
                        >
                            {aiLoading ? <Loader2 size={15} className="animate-spin" /> : <ArrowRightCircle size={15} />}
                        </button>
                    </div>
                 </div>
            </div>
        )}
        {aiError && (
          <div role="alert" className="mx-4 mb-3 rounded-lg border border-[rgb(var(--wb-color-status-error)/0.3)] bg-[rgb(var(--wb-color-status-error)/0.08)] px-3 py-2 text-[12.5px] text-[rgb(var(--wb-color-status-error))]">
            {aiError}
          </div>
        )}
      </div>

      <div className="border-b border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-surface))] px-3.5 py-2">
        <div
          role="tablist"
          aria-label="Step configuration"
          onKeyDown={handleTabListKeyDown}
          className="flex items-center rounded-[8px] border border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-surface-subtle))] p-0.5"
        >
            {([
              ['props', 'Properties', 'Properties'],
              ['logic', 'Logic', 'Flow Logic'],
              ['io', 'I/O', 'Inputs/Outputs'],
              ['adv', 'Advanced', 'Advanced'],
            ] as const).map(([tabKey, tabLabel, tabTitle]) => (
              <button
                key={tabKey}
                type="button"
                role="tab"
                id={`${fieldId}-${tabKey}`}
                aria-controls={`${fieldId}-fields`}
                tabIndex={activeTab === tabKey ? 0 : -1}
                aria-selected={activeTab === tabKey}
                onClick={() => setActiveTab(tabKey)}
                title={tabTitle}
                className={`flex h-6 flex-1 items-center justify-center rounded-[6px] text-[12px] font-medium tracking-[-0.01em] transition-[background-color,color,box-shadow] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgb(var(--wb-color-accent-primary))] ${
                  activeTab === tabKey
                    ? 'bg-[rgb(var(--wb-color-bg-surface))] text-[rgb(var(--wb-color-text-primary))] wb-shadow-control'
                    : 'text-[rgb(var(--wb-color-text-secondary))] hover:text-[rgb(var(--wb-color-text-primary))]'
                }`}
              >
                {tabLabel}
              </button>
            ))}
        </div>
      </div>

      <div ref={tabPanel} role="tabpanel" id={`${fieldId}-fields`} aria-labelledby={`${fieldId}-${activeTab}`}
           className="custom-scrollbar min-h-0 min-w-0 flex-1 overflow-y-auto px-4 py-3">

        {/* === PROPERTIES TAB === */}
        {(activeTab === 'props' || (formData.type === 'resource' && editingManifest)) && (
            <div hidden={activeTab !== 'props'} className="space-y-3.5">
                <div className="space-y-2">
                    <label htmlFor={`${fieldId}-name`} className={labelClass}>Step name</label>
                    <input id={`${fieldId}-name`} disabled={!canEdit}
                        value={formData.label || ''}
                        onChange={(e) => updateField(['label'], e.target.value)}
                        className={inputBaseClass}
                    />
                </div>

                <div className="space-y-2">
                    <label htmlFor={`${fieldId}-description`} className={labelClass}>Description</label>
                    <textarea id={`${fieldId}-description`} disabled={!canEdit}
                        value={formData.description || ''}
                        onChange={(e) => updateField(['description'], e.target.value)}
                        className={`${inputBaseClass} block min-h-[52px] resize-y`}
                        placeholder="Describe what this step does..."
                        rows={2}
                    />
                </div>

                {/* --- CONTAINER CONFIG --- */}
                {formData.type === 'container' && (
                    <>
                        <div className="space-y-2">
                            <label htmlFor={`${fieldId}-image`} className={labelClass}>Image</label>
                            <input id={`${fieldId}-image`} disabled={!canEdit}
                                value={getContainer().image}
                                onChange={(e) => updateField(['container', 'image'], e.target.value)}
                                className={`${inputBaseClass} font-mono`}
                                placeholder="e.g. alpine:latest"
                            />
                        </div>
                        <div data-code-field className="space-y-2">
                            <div className="flex justify-between items-center">
                                <label className={labelClass}>Command</label>
                                {expandButton('Container command', getContainer().command || '', 'shell', ['container', 'command'])}
                            </div>
                            <div className={`h-32 ${editorFrameClass}`}>
                                <Editor
                                    height="100%"
                                    defaultLanguage="shell"
                                    theme={editorTheme}
                                    value={getContainer().command ?? ''}
                                    onChange={(value) => updateField(['container', 'command'], value || '')}
                                    options={{ ...inlineEditorOptions, ariaLabel: 'Container command' }}
                                />
                            </div>
                        </div>
                        {/* Env Vars */}
                        <div className="space-y-2">
                             <div className="flex justify-between items-center">
                                <label className={labelClass}>Environment</label>
                                <button aria-label="Add environment variable" disabled={!canEdit} onClick={() => addNameValue(['container', 'env'])} className={`flex items-center gap-1 ${inlineActionClass}`}><Plus size={10}/> Add</button>
                             </div>
                             {(getContainer().env || []).map((env: NameValue, idx: number) => (
                                 <div key={idx} className="flex gap-2">
                                     <input aria-label={`Environment variable ${idx + 1} name`} disabled={!canEdit} placeholder="KEY" value={env.name} onChange={(e) => handleNameValueChange(['container', 'env'], idx, 'name', e.target.value)} className={`w-1/2 ${smallInputClass} font-mono`} />
                                     <input aria-label={`Environment variable ${idx + 1} value`} disabled={!canEdit} placeholder="VALUE" value={env.value} onChange={(e) => handleNameValueChange(['container', 'env'], idx, 'value', e.target.value)} className={`w-1/2 ${smallInputClass} font-mono`} />
                                     <button aria-label={`Remove environment variable ${idx + 1}`} disabled={!canEdit} onClick={() => removeNameValue(['container', 'env'], idx)} className={removeButtonClass}><X size={14} /></button>
                                 </div>
                             ))}
                        </div>
                        {/* Resources */}
                        <div className={`border-t pt-2 ${dividerClass}`}>
                            <label className={`${labelClass} flex items-center gap-2 mb-2`}>
                                <Cpu size={14} /> Resources
                            </label>
                            <div className={`${sectionCardClass} grid grid-cols-2 gap-3 p-3`}>
                                {/* Requests */}
                                <div className="space-y-2">
                                    <span className={`block text-center text-[10px] font-bold uppercase tracking-wider ${mutedTextClass}`}>Requests</span>
                                    <div>
                                        <div className="flex items-center gap-1 mb-1">
                                            <Cpu size={10} className={mutedTextClass} />
                                            <span className={`text-[10px] font-semibold ${mutedTextClass}`}>CPU</span>
                                        </div>
                                        <input aria-label="CPU request" disabled={!canEdit}
                                            placeholder="100m"
                                            value={getContainer().resources?.requests?.cpu || ''}
                                            onChange={(e) => updateField(['container', 'resources', 'requests', 'cpu'], e.target.value)}
                                            className={`w-full font-mono ${smallInputClass} p-1.5`}
                                        />
                                    </div>
                                    <div>
                                        <div className="flex items-center gap-1 mb-1">
                                            <HardDrive size={10} className={mutedTextClass} />
                                            <span className={`text-[10px] font-semibold ${mutedTextClass}`}>Mem</span>
                                        </div>
                                        <input aria-label="Memory request" disabled={!canEdit}
                                            placeholder="128Mi"
                                            value={getContainer().resources?.requests?.memory || ''}
                                            onChange={(e) => updateField(['container', 'resources', 'requests', 'memory'], e.target.value)}
                                            className={`w-full font-mono ${smallInputClass} p-1.5`}
                                        />
                                    </div>
                                </div>
                                {/* Limits */}
                                <div className={`space-y-2 border-l pl-3 ${dividerClass}`}>
                                    <span className={`block text-center text-[10px] font-bold uppercase tracking-wider ${mutedTextClass}`}>Limits</span>
                                    <div>
                                        <div className="flex items-center gap-1 mb-1">
                                            <Cpu size={10} className={mutedTextClass} />
                                            <span className={`text-[10px] font-semibold ${mutedTextClass}`}>CPU</span>
                                        </div>
                                        <input aria-label="CPU limit" disabled={!canEdit}
                                            placeholder="500m"
                                            value={getContainer().resources?.limits?.cpu || ''}
                                            onChange={(e) => updateField(['container', 'resources', 'limits', 'cpu'], e.target.value)}
                                            className={`w-full font-mono ${smallInputClass} p-1.5`}
                                        />
                                    </div>
                                    <div>
                                        <div className="flex items-center gap-1 mb-1">
                                            <HardDrive size={10} className={mutedTextClass} />
                                            <span className={`text-[10px] font-semibold ${mutedTextClass}`}>Mem</span>
                                        </div>
                                        <input aria-label="Memory limit" disabled={!canEdit}
                                            placeholder="512Mi"
                                            value={getContainer().resources?.limits?.memory || ''}
                                            onChange={(e) => updateField(['container', 'resources', 'limits', 'memory'], e.target.value)}
                                            className={`w-full font-mono ${smallInputClass} p-1.5`}
                                        />
                                    </div>
                                </div>
                            </div>
                        </div>

                         {/* Volume Mounts */}
                        <div className={`border-t pt-2 ${dividerClass}`}>
                             <div className="flex justify-between items-center mb-2">
                                <label className={`${labelClass} flex items-center gap-2`}>
                                    <FolderOpen size={14} /> Volume Mounts
                                </label>
                                <button aria-label="Add volume mount" disabled={!canEdit} onClick={() => addVolumeMount(['container', 'volumeMounts'])} className={`flex items-center gap-1 ${inlineActionClass}`}><Plus size={10}/> Add</button>
                             </div>
                             {(getContainer().volumeMounts || []).map((vm: any, idx: number) => (
                                 <div key={idx} className="flex gap-2 mb-2">
                                     <input aria-label={`Volume mount ${idx + 1} name`} disabled={!canEdit} placeholder="vol-name" value={vm.name} onChange={(e) => handleVolumeMountChange(['container', 'volumeMounts'], idx, 'name', e.target.value)} className={`w-1/2 ${smallInputClass} font-mono`} />
                                     <input aria-label={`Volume mount ${idx + 1} path`} disabled={!canEdit} placeholder="/mnt/path" value={vm.mountPath} onChange={(e) => handleVolumeMountChange(['container', 'volumeMounts'], idx, 'mountPath', e.target.value)} className={`w-1/2 ${smallInputClass} font-mono`} />
                                     <button aria-label={`Remove volume mount ${idx + 1}`} disabled={!canEdit} onClick={() => removeVolumeMount(['container', 'volumeMounts'], idx)} className={removeButtonClass}><X size={14} /></button>
                                 </div>
                             ))}
                             {!(getContainer().volumeMounts?.length) && <div className={`${emptyStateClass} p-1`}>No volumes mounted.</div>}
                        </div>
                    </>
                )}

                {/* --- HTTP CONFIG --- */}
                {formData.type === 'http' && (
                    <>
                        <div className="space-y-2">
                            <label className={labelClass}>Method & URL</label>
                            <div className="flex gap-2">
                                <select aria-label="HTTP method" disabled={!canEdit}
                                    value={getHttp().method}
                                    onChange={(e) => updateField(['http', 'method'], e.target.value)}
                                    className={`w-24 bg-[rgb(var(--wb-color-bg-base)/0.82)] text-sm font-bold ${smallInputClass}`}
                                >
                                    {['GET', 'POST', 'PUT', 'DELETE'].map(m => <option key={m}>{m}</option>)}
                                </select>
                                <input aria-label="Request URL" disabled={!canEdit}
                                    value={getHttp().url}
                                    onChange={(e) => updateField(['http', 'url'], e.target.value)}
                                    className={`${inputBaseClass} flex-1 font-mono`}
                                    placeholder="https://api..."
                                />
                            </div>
                        </div>
                        <div className="space-y-2">
                             <div className="flex justify-between items-center">
                                <label className={labelClass}>Headers</label>
                                <button aria-label="Add HTTP header" disabled={!canEdit} onClick={() => addNameValue(['http', 'headers'])} className={`flex items-center gap-1 ${inlineActionClass}`}><Plus size={10}/> Add</button>
                             </div>
                             {(getHttp().headers || []).map((h: NameValue, idx: number) => (
                                 <div key={idx} className="flex gap-2">
                                     <input aria-label={`HTTP header ${idx + 1} name`} disabled={!canEdit} placeholder="Header" value={h.name} onChange={(e) => handleNameValueChange(['http', 'headers'], idx, 'name', e.target.value)} className={`w-1/2 ${smallInputClass} font-mono`} />
                                     <input aria-label={`HTTP header ${idx + 1} value`} disabled={!canEdit} placeholder="Value" value={h.value} onChange={(e) => handleNameValueChange(['http', 'headers'], idx, 'value', e.target.value)} className={`w-1/2 ${smallInputClass} font-mono`} />
                                     <button aria-label={`Remove HTTP header ${idx + 1}`} disabled={!canEdit} onClick={() => removeNameValue(['http', 'headers'], idx)} className={removeButtonClass}><X size={14} /></button>
                                 </div>
                             ))}
                        </div>
                        <div data-code-field className="space-y-2">
                            <div className="flex justify-between items-center">
                                <label className={labelClass}>Request body</label>
                                {expandButton('Request body', getHttp().body || '', 'json', ['http', 'body'])}
                            </div>
                            <div className={`h-40 ${editorFrameClass}`}>
                                <Editor
                                    height="100%"
                                    defaultLanguage="json"
                                    theme={editorTheme}
                                    value={getHttp().body || ''}
                                    onChange={(value) => updateField(['http', 'body'], value || '')}
                                    options={{ ...inlineEditorOptions, ariaLabel: 'Request body' }}
                                />
                            </div>
                        </div>
                    </>
                )}

                 {/* --- SCRIPT CONFIG (INLINE TEMPLATE) --- */}
                 {formData.type === 'script' && (
                     <>
                        <div className="space-y-2">
                            <label htmlFor={`${fieldId}-interpreter`} className={labelClass}>Interpreter image</label>
                            <input id={`${fieldId}-interpreter`} disabled={!canEdit}
                                value={getScript().image}
                                onChange={(e) => updateField(['script', 'image'], e.target.value)}
                                className={`${inputBaseClass} font-mono`}
                            />
                        </div>
                        <div data-code-field className="space-y-2">
                            <div className="flex justify-between items-center">
                                <label className={labelClass}>Source code</label>
                                {expandButton('Source code', getScript().source || '', getScript().image?.includes('python') ? 'python' : 'shell', ['script', 'source'])}
                            </div>
                            <div className={`h-64 ${editorFrameClass}`}>
                                <Editor
                                    height="100%"
                                    language={getScript().image?.includes('python') ? 'python' : 'shell'}
                                    theme={editorTheme}
                                    value={getScript().source ?? ''}
                                    onChange={(value) => updateField(['script', 'source'], value || '')}
                                    options={{ ...inlineEditorOptions, ariaLabel: 'Source code' }}
                                />
                            </div>
                        </div>
                     </>
                 )}

                 {/* --- RESOURCE CONFIG --- */}
                 {formData.type === 'resource' && (
                     <>
                        <div className="space-y-2">
                             <label htmlFor={`${fieldId}-action`} className={labelClass}>Action</label>
                             <select id={`${fieldId}-action`} disabled={!canEdit}
                                value={getResource().action}
                                onChange={(e) => updateField(['resource', 'action'], e.target.value)}
                                className={inputBaseClass}
                            >
                                <option value="create">Create</option>
                                <option value="apply">Apply</option>
                                <option value="delete">Delete</option>
                                <option value="patch">Patch</option>
                            </select>
                        </div>
                        <div data-code-field className="space-y-2">
                             <div className="flex justify-between items-center">
                                 <label className={`${labelClass} flex items-center gap-2`}>
                                    <Code size={12}/> Manifest (YAML)
                                 </label>
                                 {expandButton('Resource manifest', getResource().manifest || '', 'yaml', ['resource', 'manifest'])}
                             </div>
                             <div className="h-[30rem] overflow-hidden rounded-xl">
                                <YamlDocumentEditor readOnly={!canEdit}
                                    key={manifestRevision}
                                    documentId={selectedNode.id}
                                    onEditingChange={setEditingManifest}
                                    title="Resource Manifest"
                                    value={getResource().manifest || ''}
                                    path={yamlModelPaths.resourceManifest}
                                    compact
                                    helpText="Use the shared YAML editor for syntax coloring, inline diagnostics, and consistent editing actions."
                                    applyLabel="Apply manifest"
                                    applySuccessMessage="Manifest YAML was applied to the resource step."
                                    downloadFileName={`${formData.label || 'resource-manifest'}.yaml`}
                                    onApply={(value) => updateField(['resource', 'manifest'], value)}
                                />
                             </div>
                        </div>
                     </>
                 )}

                 {/* --- CONTAINER SET CONFIG --- */}
                 {formData.type === 'container-set' && (
                     <div className="space-y-4">
                        <div className={`flex items-center justify-between border-b pb-2 ${dividerClass}`}>
                             <label className={`${labelClass} flex items-center gap-2`}>
                                <Layers size={14}/> Containers
                             </label>
                             <button aria-label="Add container" disabled={!canEdit} onClick={addContainer} className={`flex items-center gap-1 ${inlineActionClass}`}><Plus size={10}/> Add</button>
                        </div>

                        {/* Container List Tabs */}
                        <div className="flex gap-2 overflow-x-auto pb-2 custom-scrollbar">
                            {getContainerSet().containers.map((c: ContainerConfig, idx: number) => (
                                <button
                                    key={idx}
                                    aria-pressed={activeContainerIdx === idx}
                                    onClick={() => setActiveContainerIdx(idx)}
                                    className={`px-3 py-1 text-xs rounded-full whitespace-nowrap border transition-all ${
                                        activeContainerIdx === idx
                                        ? 'bg-[rgb(var(--wb-color-accent-primary)/0.14)] text-[rgb(var(--wb-color-accent-primary))] border-[rgb(var(--wb-color-accent-primary)/0.28)] font-bold'
                                        : 'bg-[rgb(var(--wb-color-bg-surface-hover)/0.7)] text-[rgb(var(--wb-color-text-secondary))] border-[rgb(var(--wb-color-border-subtle)/0.52)] hover:border-[rgb(var(--wb-color-accent-primary)/0.24)] hover:bg-[rgb(var(--wb-color-bg-surface)/0.86)]'
                                    }`}
                                >
                                    {c.name || `ctr-${idx}`}
                                </button>
                            ))}
                        </div>

                        {/* Selected Container Editor */}
                        {getContainerSet().containers[activeContainerIdx] && (
                            <div className={`${sectionCardClass} relative space-y-4 p-4 animate-fade-in`}>
                                <button
                                    disabled={!canEdit || getContainerSet().containers.length <= 1}
                                    onClick={() => removeContainer(activeContainerIdx)}
                                    className={`absolute right-3 top-3 ${removeButtonClass}`}
                                    title="Remove Container"
                                >
                                    <X size={14} />
                                </button>

                                <div className="space-y-1">
                                    <label htmlFor={`${fieldId}-ctr-name`} className={`text-[10px] font-bold uppercase ${mutedTextClass}`}>Container name</label>
                                    <input id={`${fieldId}-ctr-name`} disabled={!canEdit}
                                        value={getContainerSet().containers[activeContainerIdx].name ?? ''}
                                        onChange={(e) => updateContainerField(activeContainerIdx, 'name', e.target.value)}
                                        className={`w-full ${smallInputClass}`}
                                    />
                                </div>
                                <div className="space-y-1">
                                    <label htmlFor={`${fieldId}-ctr-image`} className={`text-[10px] font-bold uppercase ${mutedTextClass}`}>Image</label>
                                    <input id={`${fieldId}-ctr-image`} disabled={!canEdit}
                                        value={getContainerSet().containers[activeContainerIdx].image}
                                        onChange={(e) => updateContainerField(activeContainerIdx, 'image', e.target.value)}
                                        className={`w-full ${smallInputClass} font-mono`}
                                    />
                                </div>
                                <div className="space-y-1">
                                    <label htmlFor={`${fieldId}-ctr-command`} className={`text-[10px] font-bold uppercase ${mutedTextClass}`}>Command</label>
                                    <input id={`${fieldId}-ctr-command`} disabled={!canEdit}
                                        value={getContainerSet().containers[activeContainerIdx].command ?? ''}
                                        onChange={(e) => updateContainerField(activeContainerIdx, 'command', e.target.value)}
                                        className={`w-full ${smallInputClass} font-mono`}
                                    />
                                </div>

                                {/* Mini Resource Config for ContainerSet */}
                                <div className={`grid grid-cols-2 gap-2 border-t pt-2 ${dividerClass}`}>
                                    <div>
                                         <label htmlFor={`${fieldId}-ctr-cpu`} className={`text-[9px] font-bold uppercase ${mutedTextClass}`}>CPU request</label>
                                         <input id={`${fieldId}-ctr-cpu`} disabled={!canEdit}
                                            placeholder="100m"
                                            value={getContainerSet().containers[activeContainerIdx].resources?.requests?.cpu || ''}
                                            onChange={(e) => updateContainerField(activeContainerIdx, 'resources.requests.cpu', e.target.value)}
                                            className={`${smallInputClass} text-[10px] p-1.5`}
                                         />
                                    </div>
                                    <div>
                                         <label htmlFor={`${fieldId}-ctr-memory`} className={`text-[9px] font-bold uppercase ${mutedTextClass}`}>Memory request</label>
                                         <input id={`${fieldId}-ctr-memory`} disabled={!canEdit}
                                            placeholder="128Mi"
                                            value={getContainerSet().containers[activeContainerIdx].resources?.requests?.memory || ''}
                                            onChange={(e) => updateContainerField(activeContainerIdx, 'resources.requests.memory', e.target.value)}
                                            className={`${smallInputClass} text-[10px] p-1.5`}
                                         />
                                    </div>
                                </div>
                            </div>
                        )}
                     </div>
                 )}

                 {/* --- SUSPEND CONFIG --- */}
                 {formData.type === 'suspend' && (
                     <div className="space-y-2">
                         <label htmlFor={`${fieldId}-wait`} className={labelClass}>Wait duration</label>
                         <input id={`${fieldId}-wait`} disabled={!canEdit}
                            value={formData.suspend?.duration || ''}
                            onChange={(e) => updateField(['suspend', 'duration'], e.target.value)}
                            placeholder="60s"
                            className={inputBaseClass}
                         />
                     </div>
                 )}

                 {/* --- SUB-WORKFLOW CONFIG --- */}
                 {formData.type === 'sub-workflow' && (
                     <div className="space-y-2">
                         <label htmlFor={`${fieldId}-workflow`} className={labelClass}>Target workflow</label>
                         <select id={`${fieldId}-workflow`} disabled={!canEdit}
                            value={formData.subWorkflow?.workflowId || ''}
                            onChange={(e) => {
                                const selectedOption = e.target.options[e.target.selectedIndex];
                                updateField(['subWorkflow'], {
                                    workflowId: e.target.value,
                                    workflowName: e.target.value ? selectedOption.text : undefined,
                                });
                            }}
                            className={inputBaseClass}
                         >
                            <option value="">Select a workflow...</option>
                            {draftMirrorStorage.load().sessions.map((session: any) => (
                                <option key={session.id} value={session.id}>{session.name}</option>
                            ))}
                         </select>
                         <p className={`mt-1 text-[10px] ${mutedTextClass}`}>Select an existing workflow session to trigger.</p>
                     </div>
                 )}
            </div>
        )}

        {/* === LOGIC TAB === */}
        {activeTab === 'logic' && (
            <div className="space-y-6">
                {/* Condition */}
                <div className="space-y-2">
                    <label htmlFor={`${fieldId}-when`} className={`${labelClass} flex items-center gap-2`}>
                        <Split size={14} /> Conditional execution (When)
                    </label>
                    <input id={`${fieldId}-when`} disabled={!canEdit}
                        value={formData.flowControl?.when || ''}
                        onChange={(e) => updateField(['flowControl', 'when'], e.target.value)}
                        placeholder="{{steps.prev-step.outputs.result}} == true"
                        className={`${inputBaseClass} font-mono text-xs`}
                    />
                    <p className={`text-[10px] ${mutedTextClass}`}>Argo expression to determine if this step should run.</p>
                </div>

                {/* Loops */}
                <div className={`space-y-2 border-t pt-4 ${dividerClass}`}>
                    <label htmlFor={`${fieldId}-loop`} className={`${labelClass} flex items-center gap-2`}>
                        <Repeat size={14} /> Loop strategy
                    </label>
                    <select id={`${fieldId}-loop`} disabled={!canEdit}
                        value={formData.flowControl?.loop?.type || ''}
                        onChange={(e) => {
                             const val = e.target.value;
                             if (!val) updateField(['flowControl', 'loop'], undefined);
                             else updateField(['flowControl', 'loop'], { type: val, value: '' });
                        }}
                        className={inputBaseClass}
                    >
                        <option value="">None (Single Run)</option>
                        <option value="withItems">With Items (JSON List)</option>
                        <option value="withParam">With Param (JSON String)</option>
                    </select>

                    {formData.flowControl?.loop?.type === 'withItems' && (
                        <div data-code-field className="space-y-2">
                            <div className="flex justify-between items-center">
                                <label className={labelClass}>Items (JSON)</label>
                                {expandButton('Loop items', formData.flowControl?.loop?.value || '', 'json', ['flowControl', 'loop', 'value'])}
                            </div>
                            <div className={`h-32 ${editorFrameClass}`}>
                                <Editor
                                    height="100%"
                                    defaultLanguage="json"
                                    theme={editorTheme}
                                    value={formData.flowControl.loop.value}
                                    onChange={(value) => updateField(['flowControl', 'loop', 'value'], value || '')}
                                    options={{ ...inlineEditorOptions, ariaLabel: 'Loop items' }}
                                />
                            </div>
                        </div>
                    )}
                    {formData.flowControl?.loop?.type === 'withParam' && (
                        <input aria-label="Loop parameter" disabled={!canEdit}
                            value={formData.flowControl.loop.value}
                            onChange={(e) => updateField(['flowControl', 'loop', 'value'], e.target.value)}
                            placeholder='{{steps.previous.outputs.parameters.json-list}}'
                            className={`${inputBaseClass} font-mono`}
                        />
                    )}
                </div>
            </div>
        )}

        {/* === INPUTS/OUTPUTS TAB === */}
        {activeTab === 'io' && (
            <div className="space-y-8">
                {/* Inputs */}
                <div className="space-y-4">
                    <h3 className={`border-b pb-1 text-xs font-bold ${sectionTitleClass} ${dividerClass}`}>Inputs</h3>

                    {/* Input Params */}
                    <div className="space-y-2">
                         <div className="flex justify-between items-center">
                            <label className={labelClass}>Parameters</label>
                            <button aria-label="Add input parameter" disabled={!canEdit} onClick={() => addNameValue(['inputs', 'parameters'])} className={`flex items-center gap-1 ${inlineActionClass}`}><Plus size={10}/> Add</button>
                         </div>
                         {(formData.inputs?.parameters || []).map((p: NameValue, idx: number) => (
                             <div key={idx} className="flex gap-2">
                                 <input aria-label={`Input parameter ${idx + 1} name`} disabled={!canEdit} placeholder="Name" value={p.name} onChange={(e) => handleNameValueChange(['inputs', 'parameters'], idx, 'name', e.target.value)} className={`w-1/3 ${smallInputClass}`} />
                                 <input aria-label={`Input parameter ${idx + 1} value`} disabled={!canEdit} placeholder="Default / Value" value={p.value} onChange={(e) => handleNameValueChange(['inputs', 'parameters'], idx, 'value', e.target.value)} className={`flex-1 ${smallInputClass}`} />
                                 <button aria-label={`Remove input parameter ${idx + 1}`} disabled={!canEdit} onClick={() => removeNameValue(['inputs', 'parameters'], idx)} className={removeButtonClass}><X size={14} /></button>
                             </div>
                         ))}
                         {!(formData.inputs?.parameters?.length) && <div className={emptyStateClass}>No input parameters.</div>}
                    </div>

                    {/* Input Artifacts */}
                    {renderArtifactForm('inputs')}
                </div>

                {/* Outputs */}
                <div className="space-y-4">
                    <h3 className={`border-b pb-1 text-xs font-bold ${sectionTitleClass} ${dividerClass}`}>Outputs</h3>

                     {/* Output Params */}
                     <div className="space-y-2">
                         <div className="flex justify-between items-center">
                            <label className={labelClass}>Parameters</label>
                            <button aria-label="Add output parameter" disabled={!canEdit} onClick={() => addNameValue(['outputs', 'parameters'])} className={`flex items-center gap-1 ${inlineActionClass}`}><Plus size={10}/> Add</button>
                         </div>
                         {(formData.outputs?.parameters || []).map((p: NameValue, idx: number) => (
                             <div key={idx} className={`${sectionCardClass} relative space-y-1 p-2`}>
                                 <button aria-label={`Remove output parameter ${idx + 1}`} disabled={!canEdit} onClick={() => removeNameValue(['outputs', 'parameters'], idx)} className={`absolute right-2 top-2 ${removeButtonClass}`}><X size={14} /></button>
                                 <input aria-label={`Output parameter ${idx + 1} name`} disabled={!canEdit} placeholder="Name" value={p.name} onChange={(e) => handleNameValueChange(['outputs', 'parameters'], idx, 'name', e.target.value)} className={`${smallInputClass} w-full pr-8`} />
                                 <div className="flex items-center gap-1">
                                    <span className={`text-[10px] ${mutedTextClass}`}>From Path:</span>
                                    <input aria-label={`Output parameter ${idx + 1} path`} disabled={!canEdit} placeholder="/tmp/result.txt" value={p.valueFrom?.path || ''} onChange={(e) => {
                                        const list = [...(formData.outputs?.parameters || [])];
                                        list[idx] = { ...list[idx], valueFrom: { ...list[idx].valueFrom, path: e.target.value } };
                                        updateField(['outputs', 'parameters'], list);
                                    }} className={`${smallInputClass} flex-1 font-mono`} />
                                 </div>
                             </div>
                         ))}
                         {!(formData.outputs?.parameters?.length) && <div className={emptyStateClass}>No output parameters.</div>}
                    </div>

                    {/* Output Artifacts */}
                    {renderArtifactForm('outputs')}
                </div>
            </div>
        )}

        {/* === ADVANCED TAB === */}
        {activeTab === 'adv' && (
             <div className="space-y-6">
                 {/* Retry Strategy */}
                 <div className="space-y-3">
                    <label className={`${labelClass} flex items-center gap-2`}>
                        <RefreshCw size={14} /> Retry Strategy
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                        <div>
                             <label htmlFor={`${fieldId}-limit`} className={`text-[9px] font-bold uppercase ${mutedTextClass}`}>Retry limit</label>
                             <input id={`${fieldId}-limit`} disabled={!canEdit}
                                type="number" min={0} step={1}
                                value={formData.retryStrategy?.limit ?? ''}
                                onChange={(e) => e.target.validity.valid && updateField(['retryStrategy', 'limit'], e.target.value === '' ? undefined : e.target.valueAsNumber)}
                                className={`w-full ${smallInputClass}`}
                                placeholder="0"
                             />
                        </div>
                        <div>
                             <label htmlFor={`${fieldId}-policy`} className={`text-[9px] font-bold uppercase ${mutedTextClass}`}>Retry policy</label>
                             <select id={`${fieldId}-policy`} disabled={!canEdit}
                                value={formData.retryStrategy?.retryPolicy || 'OnFailure'}
                                onChange={(e) => updateField(['retryStrategy', 'retryPolicy'], e.target.value)}
                                className={`w-full ${smallInputClass}`}
                             >
                                 <option value="OnFailure">OnFailure</option>
                                 <option value="OnError">OnError</option>
                                 <option value="Always">Always</option>
                             </select>
                        </div>
                    </div>
                 </div>

                 {/* Timeout */}
                 <div className="space-y-2">
                    <label htmlFor={`${fieldId}-deadline`} className={labelClass}>Active deadline in seconds</label>
                    <input id={`${fieldId}-deadline`} disabled={!canEdit}
                        type="number" min={1} step={1}
                        value={formData.activeDeadlineSeconds ?? ''}
                        onChange={(e) => e.target.validity.valid && updateField(['activeDeadlineSeconds'], e.target.value === '' ? undefined : e.target.valueAsNumber)}
                        className={inputBaseClass}
                        placeholder="e.g. 600"
                    />
                 </div>

                 {/* Node Selector */}
                 <div className="space-y-2">
                    <div className="flex justify-between items-center">
                        <label className={labelClass}>Node Selector</label>
                        <button aria-label="Add node selector" disabled={!canEdit} onClick={() => addNameValue(['nodeSelector'])} className={`flex items-center gap-1 ${inlineActionClass}`}><Plus size={10}/> Add</button>
                    </div>
                    {(formData.nodeSelector || []).map((ns: NameValue, idx: number) => (
                        <div key={idx} className="flex gap-2">
                            <input aria-label={`Node selector ${idx + 1} key`} disabled={!canEdit} placeholder="Key" value={ns.name} onChange={(e) => handleNameValueChange(['nodeSelector'], idx, 'name', e.target.value)} className={`w-1/2 ${smallInputClass}`} />
                            <input aria-label={`Node selector ${idx + 1} value`} disabled={!canEdit} placeholder="Value" value={ns.value} onChange={(e) => handleNameValueChange(['nodeSelector'], idx, 'value', e.target.value)} className={`w-1/2 ${smallInputClass}`} />
                            <button aria-label={`Remove node selector ${idx + 1}`} disabled={!canEdit} onClick={() => removeNameValue(['nodeSelector'], idx)} className={removeButtonClass}><X size={14} /></button>
                        </div>
                    ))}
                    {!(formData.nodeSelector?.length) && <div className={emptyStateClass}>No selectors defined.</div>}
                 </div>

                 {/* Daemon */}
                 {formData.type === 'container' && (
                     <div className={`flex items-center gap-2 border-t pt-2 ${dividerClass}`}>
                         <input id={`${fieldId}-daemon`} disabled={!canEdit}
                            type="checkbox"
                            checked={formData.daemon || false}
                            onChange={(e) => updateField(['daemon'], e.target.checked)}
                            className={checkboxClass}
                         />
                         <label htmlFor={`${fieldId}-daemon`} className={`text-sm font-medium ${secondaryTextClass}`}>Run as daemon</label>
                     </div>
                 )}
             </div>
        )}

      </div>

      <div className="flex flex-col gap-2 border-t border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-sidebar))] px-4 py-3">
        <button
            type="button"
            disabled={!canEdit}
            onClick={() => setShowDeleteConfirmation(true)}
            className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-[rgb(var(--wb-color-border-subtle))] bg-[rgb(var(--wb-color-bg-surface))] text-[12.5px] font-medium text-[rgb(var(--wb-color-status-error))] wb-shadow-control transition-colors hover:border-[rgb(var(--wb-color-status-error)/0.45)] hover:bg-[rgb(var(--wb-color-status-error)/0.06)]"
        >
            <Trash2 size={14} />
            Delete step
        </button>
      </div>

      {expanded && (
        <FullscreenEditor
          field={expanded}
          readOnly={!canEdit}
          onClose={() => setExpanded(null)}
          onSave={value => {
            if (!canEdit) return;
            if (expanded.language === 'yaml' && editingManifest) {
                // End inline editing only after the user commits the expanded draft.
                setManifestRevision(revision => revision + 1);
            }
            if (value !== expanded.value || expanded.language === 'yaml' && editingManifest) {
                updateField(expanded.path, value);
            }
            setExpanded(null);
          }}
        />
      )}

      <ConfirmationDialog
        open={canEdit && showDeleteConfirmation}
        title="Delete step?"
        message="This removes the selected step from the pipeline graph."
        confirmLabel="Delete step"
        tone="danger"
        onClose={() => setShowDeleteConfirmation(false)}
        onConfirm={() => {
            setShowDeleteConfirmation(false);
            onDelete(selectedNode.id);
        }}
      />
    </div>
  );
};

export default NodeConfigPanel;
