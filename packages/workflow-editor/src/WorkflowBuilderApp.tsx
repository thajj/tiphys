import React, { useCallback, useMemo, useRef, useState, useEffect } from 'react';
import ReactFlow, {
  MiniMap,
  useNodesState,
  useEdgesState,
  useUpdateNodeInternals,
  useReactFlow,
  useStore,
  type ReactFlowInstance,
  addEdge,
  reconnectEdge,
  Connection,
  ReactFlowProvider,
  Node,
  MarkerType,
  Edge,
  applyNodeChanges,
  type NodeChange,
  type EdgeChange,
  Position,
  ConnectionLineType,
} from 'reactflow';

import './editor.css';
import Sidebar from './components/Sidebar';
import { NodeIcon, getNodeIconTone } from './components/CustomNode';
import { Rehearsal } from './components/rehearsal/Rehearsal';
import { StarterPreview } from './components/rehearsal/StarterPreview';
import { nodeTypes, edgeTypes } from './components/nodeTypes';
import { DryRunPhases } from './components/CustomNode';
import type { DryRunPhase } from '@tiphys/workflow-domain';
import { WorkflowEdgeDeleteContext } from './components/WorkflowEdge';
import AIAssistant from './components/AIAssistant';
import WorkflowSettings from './components/WorkflowSettings';
import AnalysisModal from './components/AnalysisModal';
import WorkflowTabs from './components/WorkflowTabs';
import ImportModal from './components/ImportModal';
import { WorkflowLogsView } from './components/WorkflowLogsView';
import { ProfileSection } from './components/ProfileSection';
import { ConfirmationDialog } from './components/ConfirmationDialog';

import type {
  PlatformNavigationSource,
  PlatformSectionRoute,
  WorkflowBuilderProps,
} from '@tiphys/platform-sdk';
import {
  Button,
  cn,
  Dialog,
  PlatformEmptyState,
  PlatformInspectorFrame,
  PlatformPreviewFrame,
  PlatformRail,
  PlatformSectionHeader,
  PlatformSegmentedTabs,
  PlatformStatusBadge,
  PlatformThemeToggle,
  PlatformTopbar,
  SectionNotice,
  Tooltip,
  usePlatformTheme,
} from '@tiphys/ui-platform';
import { AppNode, WorkflowMetadata, WorkflowSpec, WorkflowSession, AppEdge, generateWorkflowObject, generateWorkflowTemplateObject, getLayoutedElements, parseYamlToWorkflow, nextStepLabel, validateWorkflowGraph, SimulationEngine } from '@tiphys/workflow-domain';
import { argoService } from './services/argoService';
import { geminiService } from './services/geminiService';
import { platformResourceService } from './services/platformResourceService';
import { getWorkflowRuntime, type WorkflowDraft } from './platform/runtime';
import { draftMirrorStorage, hasDraftChanges, resolveDraft } from './platform/storage';
import {
  readBrowserNotificationPermission,
  readBrowserNotificationPreferences,
  requestBrowserNotificationPermission,
  saveBrowserNotificationPreferences,
  sendBrowserNotification,
} from './platform/notificationPreferences';
import { canConnect, graphIndex, reachable } from './workflows/editorGraph';
import { createStarterWorkflow } from './workflows/starterWorkflow';
import * as jsYaml from 'js-yaml';
import {
  Activity,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Columns,
  Copy,
  FlaskConical,
  GitBranch,
  GitMerge,
  Layers,
  LayoutGrid,
  Maximize,
  Minus,
  MoreHorizontal,
  Plus,
  MoonStar,
  Network,
  PanelBottom,
  PanelLeft,
  PanelRight,
  Play,
  RefreshCw,
  Settings,
  Sparkles,
  SunMedium,
  Terminal,
  Trash2,
  TriangleAlert,
  Undo,
  Redo,
  User,
  X,
  XCircle,
} from 'lucide-react';

// nodeTypes and edgeTypes are memoized inside the Flow component to avoid
// React Flow warning #002 during Vite HMR (hot module reload).

// Default Empty Workflow Template
// The canvas can start without downloading Monaco and the YAML language service.
const NodeConfigPanel = React.lazy(() => import('./components/NodeConfigPanel'));
const YamlPreview = React.lazy(() => import('./components/YamlPreview'));
const WorkflowsSection = React.lazy(async () => ({
  default: (await import('./components/WorkflowsSection')).WorkflowsSection,
}));

function LoadingView({ name }: { name: string }) {
  return <p role="status" className="p-4 text-sm text-[rgb(var(--wb-color-text-secondary))]">Loading {name}...</p>;
}

const createNewSession = (index: number = 1, namespace: string = 'default'): WorkflowSession => ({
    id: `session-${Date.now()}-${Math.random()}`,
    name: `Workflow ${index}`,
    nodes: [],
    edges: [],
    metadata: { name: `new-workflow-${index}`, namespace },
    spec: { entrypoint: 'main', templates: [] },
    updatedAt: Date.now()
});

const getId = (prefix = 'node') => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

type BuilderRenderMode = 'embedded' | 'preview';
type GraphSnapshot = { nodes: AppNode[]; edges: AppEdge[]; direction: 'TB' | 'LR' };
type WorkspaceView = 'pipeline' | 'logs';

type ExperiencePreferences = {
  preferredHomeSection: Extract<PlatformSectionRoute, 'pipelines' | 'workflows'>;
  preferredPipelineView: WorkspaceView;
};

const EXPERIENCE_PREFERENCES_KEY = 'wb-profile-experience-preferences';

const readExperiencePreferences = (): ExperiencePreferences => {
  if (typeof window === 'undefined') {
    return {
      preferredHomeSection: 'pipelines',
      preferredPipelineView: 'pipeline',
    };
  }

  try {
    const raw = window.localStorage.getItem(EXPERIENCE_PREFERENCES_KEY);
    if (!raw) {
      return {
        preferredHomeSection: 'pipelines',
        preferredPipelineView: 'pipeline',
      };
    }

    const parsed = JSON.parse(raw) as Partial<ExperiencePreferences>;
    const preferredHomeSection =
      parsed.preferredHomeSection === 'workflows'
        ? parsed.preferredHomeSection
        : 'pipelines';
    const preferredPipelineView =
      parsed.preferredPipelineView === 'logs'
        ? parsed.preferredPipelineView
        : 'pipeline';

    return { preferredHomeSection, preferredPipelineView };
  } catch {
    return {
      preferredHomeSection: 'pipelines',
      preferredPipelineView: 'pipeline',
    };
  }
};

const normalizePlatformSectionRoute = (
  route: PlatformSectionRoute | undefined,
  fallback: Extract<PlatformSectionRoute, 'pipelines' | 'workflows'>,
): PlatformSectionRoute => {
  if (route === 'team') {
    return 'profile';
  }

  // Dashboard was removed; keep the route type for host compat and land on home.
  if (route === 'dashboard') {
    return fallback;
  }

  return route ?? fallback;
};

const normalizeBasePath = (basePath: string) => {
  if (!basePath || basePath === '/') {
    return '/';
  }

  return basePath.endsWith('/') ? basePath : `${basePath}/`;
};

const getBrandAssetUrl = (basePath: string, assetName: string) =>
  `${normalizeBasePath(basePath)}brand/${assetName}`;

const fitOptions = { padding: 0.14, maxZoom: 1.15 };
// Use the measured canvas and steps. Delayed fits can move a handle mid-drag.
function FitWorkflow({ revision }: { revision: number }) {
  const { fitView, getNodes } = useReactFlow();
  const updateNodeInternals = useUpdateNodeInternals();
  const width = useStore(state => state.width);
  const height = useStore(state => state.height);
  const count = useStore(state => state.nodeInternals.size);
  const measured = useStore(state => {
    for (const node of state.nodeInternals.values()) {
      if (!node.hidden && (!node.width || !node.height)) return false;
    }
    return true;
  });

  React.useLayoutEffect(() => {
    if (!count || !width || !height) return;
    if (!measured) {
      // Dagre removes old dimensions even when the same node elements stay mounted.
      updateNodeInternals(getNodes().filter(n => !n.hidden && (!n.width || !n.height)).map(n => n.id));
      return;
    }
    const frame = requestAnimationFrame(() => fitView(fitOptions));
    return () => cancelAnimationFrame(frame);
  }, [fitView, getNodes, updateNodeInternals, width, height, measured, count, revision]);
  return null;
}

const initialDirection = () => typeof window !== 'undefined' && window.innerWidth < 1050 && window.innerHeight > 600 ? 'TB' : 'LR';

interface PreviewProps {
  shell: WorkflowBuilderProps;
  starterRef?: React.RefCallback<HTMLDivElement>;
}

const Flow = ({ shell, renderMode, starterRef }: PreviewProps & { renderMode: BuilderRenderMode }) => {
  const reactFlowWrapper = useRef<HTMLDivElement>(null);
  const saveTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const { theme, setTheme, toggleTheme } = usePlatformTheme();
  const runtime = getWorkflowRuntime();
  const canUseAI = shell.featureFlags.aiAssistant && shell.permissions.canUseAI;
  const canSubmitWorkflow = shell.permissions.canSubmitWorkflow;
  const canManageWorkflowTemplates =
    shell.featureFlags.workflowTemplateManagement !== false &&
    (shell.permissions.canManageWorkflowTemplates ?? shell.permissions.canEditWorkflow);
  const isDarkTheme = theme === 'dark';
  const brandName = shell.branding?.displayName ?? 'Tiphys';
  const customBrandMarkSrc = isDarkTheme
    ? shell.branding?.darkLogoUrl ?? shell.branding?.logoUrl
    : shell.branding?.logoUrl;
  const brandMarkSrc = customBrandMarkSrc ?? getBrandAssetUrl(
    shell.basePath,
    isDarkTheme ? 'tiphys-mark-dark.svg' : 'tiphys-mark-light.svg',
  );
  const nextThemeIcon = isDarkTheme ? <SunMedium size={16} /> : <MoonStar size={16} />;
  const previewThemeLabel = isDarkTheme ? 'Light mode' : 'Dark mode';
  const platformNotices = [
      !shell.permissions.canEditWorkflow ? {
          title: 'Read-only mode',
          body: 'You can inspect workflows. Saving changes and running workflows require editor access.',
          tone: 'warning' as const,
      } : null,
      !canSubmitWorkflow ? {
          title: 'Submission disabled',
          body: 'Workflow deployment is disabled by the platform for this role or environment. Dry-run and validation remain available.',
          tone: 'info' as const,
      } : null,
  ].filter(Boolean) as { title: string; body: string; tone: 'info' | 'warning' }[];
  const [experiencePreferences, setExperiencePreferences] = useState<ExperiencePreferences>(() =>
    readExperiencePreferences(),
  );
  const [notificationPreferences, setNotificationPreferences] = useState(() =>
    readBrowserNotificationPreferences(),
  );
  const [notificationPermission, setNotificationPermission] = useState(
    readBrowserNotificationPermission(),
  );



  // --- Global Session Management ---
  const [sessions, setSessions] = useState<WorkflowSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [isInitialized, setIsInitialized] = useState(false);

  // --- Derived State for Active Session ---
  // We mirror the active session state into React Flow hooks for performance
  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);
  const [fitRevision, requestFit] = React.useReducer((n: number) => n + 1, 0);
  const [wfMetadata, setWfMetadata] = useState<WorkflowMetadata>({ name: '', namespace: '' });
  const [wfSpec, setWfSpec] = useState<WorkflowSpec>({ entrypoint: 'main', templates: [] });

  // --- React Flow Instance ---
  const [reactFlowInstance, setReactFlowInstance] = useState<ReactFlowInstance | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const inspectedNode = nodes.find(node => node.id === selectedNodeId) || null;

  // Keep undo stacks local to each open tab. Replacing a manifest starts a new stack.
  const tabHistory = useRef(new Map<string, { snapshots: GraphSnapshot[]; index: number }>());
  const [history, setHistory] = useState<GraphSnapshot[]>([]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const editingField = useRef<Element | null>(null);

  // --- UI State ---
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [showStarterHint, setShowStarterHint] = useState(false);
  const yamlFileInputRef = useRef<HTMLInputElement>(null);
  const starterHintStorageKey = `tiphys-starter-hint-dismissed:v1:${shell.workspaceId}:${shell.projectId}`;
  const isStarterHintDismissed = useCallback(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(starterHintStorageKey) === 'true';
    } catch {
      return false;
    }
  }, [starterHintStorageKey]);
  const dismissStarterHint = useCallback((persist = true) => {
    setShowStarterHint(false);
    if (!persist || typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(starterHintStorageKey, 'true');
    } catch { /* Onboarding state stays in memory when browser storage is blocked. */ }
  }, [starterHintStorageKey]);
  const [workflowStatus, setWorkflowStatus] = useState<string>('Ready');
  const [isRunInProgress, setIsRunInProgress] = useState(false);
  const [logs, setLogs] = useState<string>('');
  const [dryRunPhases, setDryRunPhases] = useState<ReadonlyMap<string, DryRunPhase> | null>(null);
  const activeRun = useRef<AbortController | null>(null);
  useEffect(() => () => activeRun.current?.abort(), []);

  const resetRun = () => {
    activeRun.current?.abort();
    activeRun.current = null;
    setIsRunInProgress(false);
    setWorkflowStatus('Ready');
    setDryRunPhases(null);
    setLogs('');
  };

  // A simulation describes the graph at the time it started.
  useEffect(() => {
    if (dryRunPhases) resetRun();
  }, [history, historyIndex, wfSpec]);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'error' | 'success'>('error');
  const [rightPanelTab, setRightPanelTab] = useState<'config' | 'yaml' | 'ai' | null>(null);
  const [workspaceView, setWorkspaceView] = useState<WorkspaceView | 'rehearse'>(
    experiencePreferences.preferredPipelineView,
  );
  const isRehearsing = workspaceView === 'rehearse';
  const editorVisible = workspaceView === 'pipeline';
  const [starterFailure, setStarterFailure] = useState<string>();
  const isBlankDraft = nodes.length === 0 && !wfSpec.editorSource;
  const starter = useMemo(() => isInitialized && isBlankDraft ? createStarterWorkflow(wfMetadata.namespace || shell.namespaceScope) : null,
    [isInitialized, isBlankDraft, wfMetadata.namespace, shell.namespaceScope]);
  const openRehearsal = () => {
    setWorkspaceView('rehearse');
    dismissStarterHint(false);
  };
  const leaveRehearsal = () => {
    setStarterFailure(undefined);
    setWorkspaceView('pipeline');
  };
  const [activePreviewSection, setActivePreviewSection] = useState<PlatformSectionRoute>(
    normalizePlatformSectionRoute(shell.activeSection, experiencePreferences.preferredHomeSection),
  );
  const activeSection = renderMode === 'preview'
    ? activePreviewSection
    : normalizePlatformSectionRoute(shell.activeSection, experiencePreferences.preferredHomeSection);
  const [dagMode, setDagMode] = useState(true);
  const [layoutDirection, setLayoutDirection] = useState<'TB' | 'LR'>(initialDirection);

  // --- Bottom Panel State ---
  const [bottomPanelTab, setBottomPanelTab] = useState<'logs' | 'validation'>('logs');
  const [bottomPanelOpen, setBottomPanelOpen] = useState(false);
  const [bottomPanelHeight, setBottomPanelHeight] = useState(220);
  const bottomPanelToggleRef = useRef<HTMLButtonElement>(null);
  const dragStartY = useRef<number>(0);
  const dragStartHeight = useRef<number>(220);


  const editorRef = useRef<HTMLDivElement>(null);
  const inspectorRef = useRef<HTMLElement>(null);
  const libraryToggleRef = useRef<HTMLButtonElement>(null);
  const inspectorToggleRef = useRef<HTMLButtonElement>(null);
  const [renderedRightTab, setRenderedRightTab] = useState<'config' | 'yaml' | 'ai'>('config');
  const [compactActions, setCompactActions] = useState(false);
  const [showActions, setShowActions] = useState(false);
  const useActionMenu = compactActions && workspaceView === 'pipeline';
  const [panelMode, setPanelMode] = useState<'split' | 'single' | 'full'>('split');

  React.useLayoutEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const measure = () => {
      const width = editor.clientWidth;
      if (!width) return;
      setPanelMode(width < 640 ? 'full' : width < 880 ? 'single' : 'split');
      setCompactActions(width < 492);
      if (width >= 492) setShowActions(false);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(editor);
    return () => observer.disconnect();
  }, [activeSection, workspaceView]);

  // Keep both panels docked while the center can still fit a step and its handles.
  useEffect(() => {
    if (rightPanelTab) {
      setRenderedRightTab(rightPanelTab);
      if (panelMode !== 'split') setSidebarOpen(false);
    }
  }, [rightPanelTab, panelMode]);

  const canvasCovered = panelMode === 'full' && (!!rightPanelTab || sidebarOpen);
  const closeInspector = () => {
    setRightPanelTab(null);
    inspectorToggleRef.current?.focus({ preventScroll: true });
  };
  const closeLibrary = () => {
    setSidebarOpen(false);
    libraryToggleRef.current?.focus({ preventScroll: true });
  };
  const openLibrary = () => {
    if (panelMode !== 'split') setRightPanelTab(null);
    setSidebarOpen(true);
  };
  const showOutput = (tab: 'logs' | 'validation') => {
    if (panelMode === 'full') {
      setRightPanelTab(null);
      setSidebarOpen(false);
    }
    setBottomPanelTab(tab);
    setBottomPanelOpen(true);
  };

  useEffect(() => {
    if (canvasCovered && rightPanelTab) inspectorRef.current?.focus({ preventScroll: true });
  }, [canvasCovered, rightPanelTab]);

  const activeInspectorTab = rightPanelTab || renderedRightTab;
  const inspectorWidthStyle =
    activeInspectorTab === 'yaml'
      ? 'min(100%, clamp(22rem, 38vw, 36.25rem))'
      : 'min(100%, clamp(20rem, 32vw, 24rem))';

  // Analysis State
  const [showAnalysis, setShowAnalysis] = useState(false);
  const [analysisResult, setAnalysisResult] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);

  // Import State
  const [pendingImport, setPendingImport] = useState<{ nodes: AppNode[], edges: AppEdge[], metadata: WorkflowMetadata, spec: WorkflowSpec, fileName?: string } | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [confirmationDialog, setConfirmationDialog] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    tone?: 'danger' | 'warning' | 'info';
    onConfirm: () => void;
  } | null>(null);

  // --- Visibility Computation ---
  const { parents, children } = useMemo(() => graphIndex(nodes, edges), [nodes, edges]);
  const traceId = dagMode ? inspectedNode?.id : undefined;
  const { visibleNodes, visibleEdges } = useMemo(() => {
      const hidden = reachable(nodes.filter(node => node.data.collapsed).map(node => node.id), children);
      const ancestors = reachable(traceId ? [traceId] : [], parents);
      const descendants = reachable(traceId ? [traceId] : [], children);
      const isHorizontal = layoutDirection === 'LR';
      const visibleNodes = nodes.map(node => ({
          ...node,
          targetPosition: isHorizontal ? Position.Left : Position.Top,
          sourcePosition: isHorizontal ? Position.Right : Position.Bottom,
          hidden: hidden.has(node.id),
          style: {
              ...node.style,
              opacity: !traceId || node.id === traceId || ancestors.has(node.id) || descendants.has(node.id) ? 1 : 0.35,
              transition: 'opacity 0.2s ease',
          },
      }));
      const visibleEdges = edges.map(edge => {
          const upstream = ancestors.has(edge.source) && (edge.target === traceId || ancestors.has(edge.target));
          const downstream = descendants.has(edge.target) && (edge.source === traceId || descendants.has(edge.source));
          const dim = traceId && !upstream && !downstream;
          return {
              ...edge,
              hidden: hidden.has(edge.source) || hidden.has(edge.target),
              zIndex: upstream || downstream ? 10 : 0,
              animated: traceId ? false : edge.animated,
              style: {
                  ...edge.style,
                  stroke: upstream ? 'rgb(var(--wb-color-accent-primary) / 0.72)'
                      : downstream || edge.type === 'data' ? 'rgb(var(--wb-color-accent-primary))'
                      : dim ? 'rgb(var(--wb-color-border-subtle))' : 'rgb(var(--wb-color-border-strong))',
                  strokeWidth: dim ? 1.25 : traceId ? 2 : edge.type === 'data' ? 1.75 : 1.5,
                  opacity: dim ? 0.35 : 1,
              },
          };
      });
      return { visibleNodes, visibleEdges };
  }, [nodes, edges, layoutDirection, traceId, parents, children]);

  // --- Persistence & Initialization ---
  const draftVersions = useRef<{
      saved: WorkflowDraft | null;
      latest: WorkflowDraft | null;
      baseSavedAt: number | null;
  } | null>(null);
  const [awaitingRecovery, setAwaitingRecovery] = useState(false);
  useEffect(() => {
      if (!confirmationDialog) setAwaitingRecovery(false);
  }, [confirmationDialog]);

  useEffect(() => {
      let cancelled = false;
      setIsInitialized(false);
      tabHistory.current.clear();

      const initialize = async () => {
          try {
              let server: WorkflowDraft | null = null;
              try {
                  server = await runtime.clients.drafts.loadDraft(shell.workspaceId, shell.projectId);
              } catch { /* A host client may reject before it can provide a backup. */ }
              if (cancelled) return;
              const local = draftMirrorStorage.load();
              const { draft, conflict } = resolveDraft(server, local, shell.permissions.canEditWorkflow);
              // The client can return a browser backup after a failed request.
              // A matching local timestamp alone cannot acknowledge an unsaved write.
              draftVersions.current = {
                  saved: server,
                  latest: draft === server ? null : draft,
                  baseSavedAt: !server || server.savedAt === local.savedAt ? local.baseSavedAt : server.savedAt,
              };
              if (draft.sessions.length > 0) {
                  const active = draft.sessions.find(s => s.id === draft.activeSessionId) ?? draft.sessions[0];
                  setSessions(draft.sessions);
                  setActiveSessionId(active.id);
                  loadSessionToState(active);
              } else {
                  initDefault();
              }
              if (conflict) {
                  setAwaitingRecovery(true);
                  setConfirmationDialog({
                      title: 'Recover local edits?',
                      message: 'This browser has unsaved edits and the server draft has changed. Open the local workflows in separate tabs to keep both versions. Cancel keeps only the server draft.',
                      confirmLabel: 'Open local copies',
                      onConfirm: () => {
                          const copies = local.sessions.map(s => ({ ...s, id: getId('recovered'), name: s.name + ' copy' }));
                          const active = copies[local.sessions.findIndex(s => s.id === local.activeSessionId)] ?? copies[0];
                          setSessions([...draft.sessions, ...copies]);
                          setActiveSessionId(active.id);
                          loadSessionToState(active);
                          setConfirmationDialog(null);
                      },
                  });
              }
          } catch (e) {
              console.error("Failed to load sessions", e);
              if (!cancelled) {
                  draftVersions.current = { saved: null, latest: null, baseSavedAt: null };
                  initDefault();
              }
          } finally {
              if (!cancelled) {
                  setIsInitialized(true);
              }
          }
      };

      initialize();

      return () => {
          cancelled = true;
          draftVersions.current = null;
          if (saveTimerRef.current) {
              window.clearTimeout(saveTimerRef.current);
          }
      };
  }, [runtime.clients.drafts, shell.projectId, shell.workspaceId, shell.namespaceScope]);

  const initDefault = () => {
      const def = createNewSession(1, shell.namespaceScope);
      const layouted = getLayoutedElements(def.nodes, def.edges, layoutDirection);
      def.nodes = layouted.nodes;
      def.edges = layouted.edges;
      // Start with an empty canvas
      setSessions([def]);
      setActiveSessionId(def.id);
      loadSessionToState(def);
  };

  const loadSessionToState = (session: WorkflowSession) => {
      resetRun();
      setNodes(session.nodes);
      requestFit();
      setEdges(session.edges);
      const savedHistory = tabHistory.current.get(session.id);
      const direction = session.nodes.length
          ? session.nodes[0].sourcePosition === Position.Bottom ? 'TB' : 'LR'
          : initialDirection();
      setLayoutDirection(savedHistory?.snapshots[savedHistory.index]?.direction ?? direction);
      setWfMetadata(session.metadata);
      setWfSpec(session.spec);
      setStarterFailure(undefined);
      setHistory(savedHistory?.snapshots ?? [{ nodes: session.nodes, edges: session.edges, direction }]);
      setHistoryIndex(savedHistory?.index ?? 0);
      editingField.current = null;
      setSelectedNodeId(null);
      setShowStarterHint(false);
  };

  useEffect(() => {
      const versions = draftVersions.current;
      if (!isInitialized || !activeSessionId || !shell.permissions.canEditWorkflow || !versions || awaitingRecovery) return;

      const updatedSessions = sessions.map(s => {
          if (s.id === activeSessionId) {
              return {
                  ...s,
                  nodes,
                  edges,
                  metadata: wfMetadata,
                  spec: wfSpec,
                  updatedAt: Date.now(),
                  // Ensure name stays synced if changed elsewhere
                  name: s.name
              };
          }
          return s;
      });

      const draft = {
          sessions: updatedSessions,
          activeSessionId,
          savedAt: Math.max(Date.now(), (versions.latest?.savedAt ?? versions.saved?.savedAt ?? 0) + 1),
      };

      if (versions.saved && versions.saved.savedAt === versions.baseSavedAt &&
          (!versions.latest || versions.saved === versions.latest) && !hasDraftChanges(versions.saved, draft)) {
          if (!versions.latest) draftMirrorStorage.save(versions.saved, versions.saved.savedAt);
          versions.latest = versions.saved;
          return;
      }
      versions.latest = draft;
      draftMirrorStorage.save(draft, versions.baseSavedAt);
      shell.onDirtyStateChange?.(true);
      shell.eventBus.emit({
          type: 'workflow.dirty.changed',
          workspaceId: shell.workspaceId,
          projectId: shell.projectId,
          dirty: true
      });

      if (saveTimerRef.current) {
          window.clearTimeout(saveTimerRef.current);
      }

      let current = true;
      saveTimerRef.current = window.setTimeout(() => {
          // Keep writes in order, and skip queued snapshots superseded by newer edits.
          const persist = async () => {
              if (!current) return;
              try {
                  await runtime.clients.drafts.saveDraft(shell.workspaceId, shell.projectId, draft);
                  // A slower save can finish after a newer edit. Advance its baseline without
                  // replacing that edit or acknowledging another tab's mirror.
                  versions.saved = draft;
                  versions.baseSavedAt = draft.savedAt;
                  if (draftVersions.current === versions && versions.latest?.savedAt === draftMirrorStorage.load().savedAt) {
                      draftMirrorStorage.save(versions.latest, draft.savedAt);
                  }
                  if (!current) return;
                  shell.onDirtyStateChange?.(false);
                  shell.eventBus.emit({
                      type: 'workflow.dirty.changed',
                      workspaceId: shell.workspaceId,
                      projectId: shell.projectId,
                      dirty: false
                  });
                  shell.eventBus.emit({
                      type: 'workflow.saved',
                      workspaceId: shell.workspaceId,
                      projectId: shell.projectId,
                      workflowName: wfMetadata.name
                  });
              } catch {
                  if (!current) return;
                  shell.telemetry.track('drafts.save_failed');
                  showError('Draft could not be saved to the server. Keep this tab open and retry when connected.');
              }
          };
          saveQueueRef.current = saveQueueRef.current.then(persist, persist);
      }, 600);

      return () => {
          current = false;
          if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      };

  }, [nodes, edges, wfMetadata, wfSpec, activeSessionId, sessions, isInitialized, awaitingRecovery, runtime.clients.drafts, shell]);

  // Helper to sync current state back to sessions list before switching
  const syncCurrentSession = () => {
      if (activeSessionId) tabHistory.current.set(activeSessionId, { snapshots: history, index: historyIndex });
      const updatedSessions = sessions.map(s => {
          if (s.id === activeSessionId) {
              return { ...s, nodes, edges, metadata: wfMetadata, spec: wfSpec };
          }
          return s;
      });
      setSessions(updatedSessions);
      return updatedSessions;
  };

  // --- Actions ---

  const handleSwitchTab = (id: string) => {
      if (id === activeSessionId) return;
      syncCurrentSession(); // Save current work

      const target = sessions.find(s => s.id === id);
      if (target) {
          setActiveSessionId(id);
          loadSessionToState(target);
      }
  };

  const handleCloseTab = (id: string, e: React.MouseEvent) => {
      e.stopPropagation();
      if (sessions.length <= 1) return; // Prevent closing last tab

      setConfirmationDialog({
          title: 'Close workflow tab?',
          message: 'Closing this tab removes its draft. Published templates and runs stay in Argo.',
          confirmLabel: 'Close tab',
          tone: 'warning',
          onConfirm: () => {
              tabHistory.current.delete(id);
              const newSessions = sessions.filter(s => s.id !== id);
              setSessions(newSessions);

              if (id === activeSessionId) {
                  const index = sessions.findIndex(s => s.id === id);
                  const nextSession = sessions[index - 1] || sessions[index + 1];
                  setActiveSessionId(nextSession.id);
                  loadSessionToState(nextSession);
              }
              setConfirmationDialog(null);
          }
      });
  };

  const handleAddTab = () => {
      const updatedSessions = syncCurrentSession();
      const newSession = createNewSession(sessions.length + 1, shell.namespaceScope);
      const layouted = getLayoutedElements(newSession.nodes, newSession.edges, layoutDirection);
      newSession.nodes = layouted.nodes;
      newSession.edges = layouted.edges;
      setSessions([...updatedSessions, newSession]);
      setActiveSessionId(newSession.id);
      loadSessionToState(newSession);
  };

  const handleRenameSession = (id: string, newName: string) => {
      if (id === activeSessionId) setWfMetadata(current => ({ ...current, name: newName }));
      setSessions(prev => prev.map(s => s.id === id
          ? { ...s, name: newName, metadata: { ...s.metadata, name: newName }, updatedAt: Date.now() }
          : s));
  };

  const handleSettingsSave = (newMeta: WorkflowMetadata, newSpec: WorkflowSpec) => {
      setWfMetadata(newMeta);
      setWfSpec(newSpec);

      // Immediately update sessions list to reflect changes (especially name) in Tabs
      setSessions(prev => prev.map(s => {
          if (s.id === activeSessionId) {
              return {
                  ...s,
                  metadata: newMeta,
                  spec: newSpec,
                  name: newMeta.name || s.name, // Sync tab name with metadata name
                  updatedAt: Date.now()
              };
          }
          return s;
      }));
  };

  const handleDuplicate = () => {
      const updatedSessions = syncCurrentSession();
      const current = updatedSessions.find(s => s.id === activeSessionId)!;
      const dup: WorkflowSession = {
          ...JSON.parse(JSON.stringify(current)),
          id: `session-${Date.now()}`,
          name: `${current.name} (Copy)`,
          metadata: { ...current.metadata, name: `${current.metadata.name}-copy` }
      };
      setSessions([...updatedSessions, dup]);
      setActiveSessionId(dup.id);
      loadSessionToState(dup);
  };

  const clearWorkflow = () => {
      if (!shell.permissions.canEditWorkflow || sessions.length !== 1) return;
      setConfirmationDialog({
          title: 'Clear workflow?',
          message: 'This replaces the current draft with a blank workflow.',
          confirmLabel: 'Clear workflow',
          tone: 'danger',
          onConfirm: () => {
              tabHistory.current.clear();
              const fresh = createNewSession(1, shell.namespaceScope);
              setSessions([fresh]);
              setActiveSessionId(fresh.id);
              loadSessionToState(fresh);
              setConfirmationDialog(null);
          }
      });
  };

  // --- Import Logic ---

  const processImport = (content: string, fileName?: string) => {
      const parsed = parseYamlToWorkflow(content);
      if (parsed) {
          setPendingImport({ ...parsed, fileName });
          setShowImportModal(true);
      } else {
          showError("Failed to parse Argo Workflow YAML.");
      }
  };

  // Replaces the active workflow with an imported one, keeping its metadata and
  // spec (including the import record that preserves unmodeled fields).
  const replaceActiveWorkflow = (imported: { nodes: AppNode[]; edges: AppEdge[]; metadata: WorkflowMetadata; spec: WorkflowSpec }) => {
      const layouted = getLayoutedElements(imported.nodes, imported.edges, layoutDirection);
      resetRun();
      setNodes(layouted.nodes);
      setEdges(layouted.edges);
      setSidebarOpen(false);
      setWfMetadata(imported.metadata);
      setWfSpec(imported.spec);

      setSessions(prev => prev.map(s => s.id === activeSessionId
          ? { ...s, ...layouted, name: imported.metadata.name, metadata: imported.metadata, spec: imported.spec }
          : s));

      // Never undo into a graph paired with a different import record.
      if (activeSessionId) tabHistory.current.delete(activeSessionId);
      editingField.current = null;
      setSelectedNodeId(null);
      setHistory([{ nodes: layouted.nodes, edges: layouted.edges, direction: layoutDirection }]);
      setHistoryIndex(0);

      requestFit();
  };

  const handleImportReplace = () => {
      if (pendingImport) replaceActiveWorkflow(pendingImport);
      setPendingImport(null);
      setShowImportModal(false);
  };

  const handleImportNewTab = () => {
      if (pendingImport) {
          const updatedSessions = syncCurrentSession();
          const layouted = getLayoutedElements(pendingImport.nodes, pendingImport.edges, layoutDirection);
          const newSession: WorkflowSession = {
              id: `session-${Date.now()}`,
              name: pendingImport.metadata.name,
              nodes: layouted.nodes,
              edges: layouted.edges,
              metadata: pendingImport.metadata,
              spec: pendingImport.spec,
              updatedAt: Date.now()
          };
          setSessions([...updatedSessions, newSession]);
          setActiveSessionId(newSession.id);
          loadSessionToState(newSession);
      }
      setPendingImport(null);
      setShowImportModal(false);
  };

  const readWorkflowFile = (file: File) => {
      const reader = new FileReader();
      reader.onload = (ev) => {
          const content = ev.target?.result as string;
          if (!content || !content.trim()) {
              showError(`"${file.name}" is empty.`);
              return;
          }
          processImport(content, file.name);
      };
      reader.onerror = () => {
          showError(`Could not read "${file.name}".`);
      };
      reader.readAsText(file);
  };

  // --- Global Event Listeners (Drop & Paste) ---
  useEffect(() => {
      if (activeSection !== 'pipelines' || workspaceView !== 'pipeline' || !shell.permissions.canEditWorkflow) return;
      const handlePaste = (e: ClipboardEvent) => {
          if (e.defaultPrevented || (e.target instanceof Element && e.target.closest(
              'input, textarea, [contenteditable]:not([contenteditable="false"]), .monaco-editor, [role="dialog"]',
          ))) return;
          const text = e.clipboardData?.getData('text');
          if (text && (text.includes('apiVersion: argoproj.io') || text.includes('kind: Workflow'))) {
              e.preventDefault();
              processImport(text, 'pasted-workflow.yaml');
          }
      };

      const handleDragOver = (e: DragEvent) => {
          e.preventDefault();
      };

      const handleDrop = (e: DragEvent) => {
          const file = e.dataTransfer?.files[0];
          if (!file) return;
          e.preventDefault();
          if (e.target instanceof Element && e.target.closest('dialog, [role="dialog"], .monaco-editor')) return;
          readWorkflowFile(file);
      };

      window.addEventListener('paste', handlePaste);
      window.addEventListener('dragover', handleDragOver);
      window.addEventListener('drop', handleDrop);

      return () => {
          window.removeEventListener('paste', handlePaste);
          window.removeEventListener('dragover', handleDragOver);
          window.removeEventListener('drop', handleDrop);
      };
  }, [activeSection, workspaceView, shell.permissions.canEditWorkflow]);

  // --- History Management ---
  const pushHistory = useCallback((newNodes: AppNode[], newEdges: AppEdge[], direction = layoutDirection, field: Element | null = null) => {
      // One undo restores the value present when the user started typing in this field.
      const merge = field !== null && field === editingField.current && historyIndex > 0;
      editingField.current = field;
      const snapshots = history.slice(0, historyIndex + (merge ? 0 : 1)).slice(-100);
      snapshots.push({ nodes: newNodes, edges: newEdges, direction });
      setHistory(snapshots);
      setHistoryIndex(snapshots.length - 1);
  }, [history, historyIndex, layoutDirection]);

  const restoreHistory = (index: number) => {
      const snapshot = history[index];
      if (!snapshot) return;
      editingField.current = null;
      setNodes(snapshot.nodes);
      setEdges(snapshot.edges);
      if (layoutDirection !== snapshot.direction) requestFit();
      setLayoutDirection(snapshot.direction);
      setHistoryIndex(index);
      setSelectedNodeId(snapshot.nodes.find(node => node.selected)?.id ??
          (snapshot.nodes.some(node => node.id === selectedNodeId) ? selectedNodeId : null));
  };
  const undo = () => restoreHistory(historyIndex - 1);
  const redo = () => restoreHistory(historyIndex + 1);

  const deleteElements = useCallback((nodeIds: string[], edgeIds: string[]) => {
      if (!shell.permissions.canEditWorkflow || !editorVisible) return;
      const removedNodes = new Set(nodeIds);
      const removedEdges = new Set(edgeIds);
      const nextNodes = nodes.filter(node => !removedNodes.has(node.id));
      const nextEdges = edges.filter(edge =>
          !removedEdges.has(edge.id) && !removedNodes.has(edge.source) && !removedNodes.has(edge.target));
      if (nextNodes.length === nodes.length && nextEdges.length === edges.length) return;
      setNodes(nextNodes);
      setEdges(nextEdges);
      pushHistory(nextNodes, nextEdges);
      if (selectedNodeId && removedNodes.has(selectedNodeId)) setSelectedNodeId(null);
      // Removing the focused node would send the next keyboard shortcut to the page.
      reactFlowWrapper.current?.focus({ preventScroll: true });
  }, [shell.permissions.canEditWorkflow, editorVisible, nodes, edges, selectedNodeId, setNodes, setEdges, pushHistory]);

  const deleteEdge = useCallback((id: string) => deleteElements([], [id]), [deleteElements]);

  const handleEdgesChange = useCallback((changes: EdgeChange[]) => {
      const removed = changes.filter(change => change.type === 'remove');
      if (!removed.length) return onEdgesChange(changes);
      // React Flow reports edge removals separately. A node deletion owns its incident edges.
      if (!nodes.some(node => node.selected && node.deletable !== false)) {
          deleteElements([], removed.map(change => change.id));
      }
  }, [deleteElements, nodes, onEdgesChange]);

  const handleNodesChange = useCallback((changes: NodeChange[]) => {
      const removed = changes.filter(change => change.type === 'remove');
      if (removed.length) {
          const selectedEdges = edges.filter(edge => edge.selected && edge.deletable !== false);
          deleteElements(removed.map(change => change.id), selectedEdges.map(edge => edge.id));
          return;
      }
      if (changes.some(change => change.type === 'reset')) {
          // CustomNode toggles collapse through React Flow. Only copy the data change,
          // since the rendered nodes also contain temporary highlighting and visibility.
          const data = new Map(changes.filter(c => c.type === 'reset').map(c => [c.item.id, c.item.data]));
          setNodes(current => current.map(node => data.has(node.id) ? { ...node, data: data.get(node.id) } : node));
          return;
      }
      if (changes.some(change => change.type === 'position' && change.dragging === false)) {
          const next = applyNodeChanges(changes, nodes);
          const before = history[historyIndex]?.nodes;
          if (next.some(({ position }, i) => position.x !== before?.[i]?.position.x || position.y !== before?.[i]?.position.y)) {
              pushHistory(next, edges);
          }
      }
      onNodesChange(changes);
  }, [deleteElements, edges, history, historyIndex, nodes, onNodesChange, pushHistory, setNodes]);

  const showError = useCallback((msg: string) => {
      setToastTone('error');
      setErrorMsg(msg);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = window.setTimeout(() => setErrorMsg(null), 4000);
  }, []);

  const showToast = useCallback((msg: string, tone: 'error' | 'success' = 'success') => {
      setToastTone(tone);
      setErrorMsg(msg);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = window.setTimeout(() => setErrorMsg(null), 4000);
  }, []);

  // --- Graph Logic & Visualization ---

  const onPaneClick = useCallback(() => {
    setSelectedNodeId(null);
    setRightPanelTab(prev => prev === 'config' ? null : prev);
  }, []);

  const isValidConnection = useCallback((connection: Connection) =>
      shell.permissions.canEditWorkflow && canConnect(connection, children),
      [shell.permissions.canEditWorkflow, children]);

  const onConnect = useCallback((connection: Connection) => {
      if (!isValidConnection(connection)) return;
      const next = addEdge({
          ...connection,
          type: 'smoothstep',
          animated: false,
          markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 },
      }, edges);
      setEdges(next);
      pushHistory(nodes, next);
  }, [isValidConnection, edges, nodes, setEdges, pushHistory]);

  const onReconnect = useCallback((oldEdge: Edge, connection: Connection) => {
      if (!isValidConnection(connection)) return;
      const next = reconnectEdge(oldEdge, connection, edges);
      setEdges(next);
      pushHistory(nodes, next);
  }, [isValidConnection, edges, nodes, setEdges, pushHistory]);

  const onDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  const getInsertPosition = useCallback(() => {
      if (nodes.length === 0) {
          return { x: 300, y: 140 };
      }
      const maxX = Math.max(...nodes.map(n => n.position.x));
      const maxY = Math.max(...nodes.map(n => n.position.y));
      const lastNode = nodes[nodes.length - 1];
      return {
          x: layoutDirection === 'LR' ? maxX + 280 : lastNode.position.x,
          y: layoutDirection === 'LR' ? lastNode.position.y : maxY + 130,
      };
  }, [nodes, layoutDirection]);

  const insertWorkflowTemplate = useCallback(
    (payload: { name?: string; rawTemplate: any }, position: { x: number; y: number }) => {
      try {
          const yamlStr = jsYaml.dump(payload.rawTemplate);
          const parsed = parseYamlToWorkflow(yamlStr);
          if (parsed && parsed.nodes.length > 0) {
              // Keep the parsed node IDs: the import record that preserves the
              // template's unmodeled fields is keyed by them.
              const rawNodes = parsed.nodes.map((n: any) => ({
                  ...n,
                  data: { ...n.data, status: 'Pending' },
                  targetPosition: layoutDirection === 'LR' ? Position.Left : Position.Top,
                  sourcePosition: layoutDirection === 'LR' ? Position.Right : Position.Bottom,
              }));
              const rawEdges = parsed.edges.map((e: any) => ({
                  ...e,
                  type: 'smoothstep',
                  animated: false,
                  markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 }
              }));

              const layouted = getLayoutedElements(rawNodes, rawEdges, layoutDirection);
              const minX = Math.min(...layouted.nodes.map(n => n.position.x));
              const minY = Math.min(...layouted.nodes.map(n => n.position.y));
              const newNodes = layouted.nodes.map(n => ({
                  ...n,
                  position: {
                      x: position.x + (n.position.x - minX),
                      y: position.y + (n.position.y - minY),
                  }
              }));

              if (!isBlankDraft) {
                  // Use Import Modal UX to ask Replace vs New Tab
                  setPendingImport({
                      ...parsed,
                      nodes: newNodes,
                      edges: layouted.edges,
                      fileName: payload.name || 'Remote Template'
                  });
                  setShowImportModal(true);
                  return;
              }

              // Empty canvas: start from the template, keeping its full spec.
              replaceActiveWorkflow({ ...parsed, nodes: newNodes, edges: layouted.edges });
          } else {
              showError(`Failed to expand template "${payload.name}". No nodes generated.`);
          }
      } catch (e: any) {
          showError(`Could not expand template: ${e.message}`);
      }
    },
    [isBlankDraft, layoutDirection, replaceActiveWorkflow, showError],
  );

  const insertPattern = useCallback(
    (payload: any, position: { x: number; y: number }) => {
      const rawNodes = payload.nodes.map((n: any) => ({
          ...n,
          id: getId(),
          data: { ...n.data, status: 'Pending' },
          targetPosition: layoutDirection === 'LR' ? Position.Left : Position.Top,
          sourcePosition: layoutDirection === 'LR' ? Position.Right : Position.Bottom,
      }));
      const idMap: Record<string, string> = {};
      payload.nodes.forEach((oldN: any, idx: number) => { idMap[oldN.id] = rawNodes[idx].id; });
      const newEdges = payload.edges.map((e: any) => ({
          ...e,
          id: `e${idMap[e.source]}-${idMap[e.target]}`,
          source: idMap[e.source],
          target: idMap[e.target],
          type: 'smoothstep',
          animated: false,
          markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 }
      }));

      const layouted = getLayoutedElements(rawNodes, newEdges, layoutDirection);
      const minX = Math.min(...layouted.nodes.map(n => n.position.x));
      const minY = Math.min(...layouted.nodes.map(n => n.position.y));
      const positionedNodes = layouted.nodes.map(n => ({
          ...n,
          position: {
              x: position.x + (n.position.x - minX),
              y: position.y + (n.position.y - minY),
          }
      }));

      // Check if workflow is already populated
      if (!isBlankDraft) {
          setPendingImport({
              nodes: positionedNodes,
              edges: layouted.edges,
              metadata: { name: payload.name || 'Pattern Workflow', namespace: wfMetadata.namespace || shell.namespaceScope },
              spec: { entrypoint: 'main', templates: [] },
              fileName: payload.name || 'Selected Pattern'
          });
          setShowImportModal(true);
          return;
      }

      // Empty canvas, just add
      setSidebarOpen(false);
      const nextNodes = nodes.concat(positionedNodes);
      const nextEdges = edges.concat(layouted.edges);
      setNodes(nextNodes);
      setEdges(nextEdges);
      pushHistory(nextNodes, nextEdges);
    },
    [edges, isBlankDraft, layoutDirection, nodes, pushHistory, setEdges, setNodes, shell.namespaceScope, wfMetadata.namespace],
  );

  const insertSingleNode = useCallback(
    (type: string, payload: any, position: { x: number; y: number }) => {
      const newNode: AppNode = {
          id: getId(),
          type,
          position,
          data: { ...payload, label: nextStepLabel(payload.label, nodes), status: 'Pending' },
          targetPosition: layoutDirection === 'LR' ? Position.Left : Position.Top,
          sourcePosition: layoutDirection === 'LR' ? Position.Right : Position.Bottom,
      };

      const nextNodes = nodes.map(node => node.selected ? { ...node, selected: false } : node)
          .concat({ ...newNode, selected: true });
      const nextEdges = edges.map(edge => edge.selected ? { ...edge, selected: false } : edge);
      setNodes(nextNodes);
      setEdges(nextEdges);
      pushHistory(nextNodes, nextEdges);
      setSelectedNodeId(newNode.id);
      setRightPanelTab('config');
    },
    [edges, layoutDirection, nodes, pushHistory, setEdges, setNodes],
  );

  const handleLoadStarterPipeline = () => {
      if (!shell.permissions.canEditWorkflow || !isBlankDraft) return;
      if (!starter) {
          showError('Could not load starter pipeline.');
          return;
      }
      leaveRehearsal();
      replaceActiveWorkflow(starter);
      setSidebarOpen(false);
      if (!isStarterHintDismissed()) {
          setShowStarterHint(true);
      }
  };

  const handleYamlFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (file) readWorkflowFile(file);
  };

  const onDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();
      // Only handle sidebar drops here. Global file drops are handled by window listener
      if (!shell.permissions.canEditWorkflow || !reactFlowWrapper.current) return;

      // If we are dragging files, ignore here (handled globally)
      if (event.dataTransfer.files.length > 0) return;

      const type = event.dataTransfer.getData('application/reactflow');
      const payloadStr = event.dataTransfer.getData('application/payload');
      if (!type || !payloadStr) return;

      const payload = JSON.parse(payloadStr);
      // The first drop creates the graph. There is no pan or zoom transform yet.
      const position = nodes.length && reactFlowInstance
        ? reactFlowInstance.screenToFlowPosition({ x: event.clientX, y: event.clientY })
        : getInsertPosition();

      if (type === 'workflow-template') {
          insertWorkflowTemplate(payload, position);
          return;
      }

      if (type === 'pattern') {
          insertPattern(payload, position);
          return;
      }

      insertSingleNode(type, payload, position);
    },
    [getInsertPosition, insertPattern, insertSingleNode, insertWorkflowTemplate, nodes.length, reactFlowInstance, shell.permissions.canEditWorkflow]
  );

  const selectNode = (node: AppNode) => {
    setNodes(current => current.map(item => ({ ...item, selected: item.id === node.id })));
    setEdges(current => current.map(edge => edge.selected ? { ...edge, selected: false } : edge));
    setSelectedNodeId(node.id);
    setRightPanelTab('config');
  };

  const onNodeClick = useCallback((_: React.MouseEvent, node: Node) => {
    // React Flow already updates selection here, including modifier key selections.
    setSelectedNodeId(node.id);
    setRightPanelTab('config');
  }, []);

  const onNodeUpdate = (id: string, newData: AppNode['data']) => {
    if (!shell.permissions.canEditWorkflow || !nodes.some(node => node.id === id)) return;
    const nextNodes = nodes.map(node => node.id === id ? { ...node, data: newData } : node);
    const field = document.activeElement;
    const typing = field?.matches('textarea, input:not([type=checkbox]):not([type=radio]), [contenteditable=true]');
    setNodes(nextNodes);
    pushHistory(nextNodes, edges, layoutDirection, typing ? field : null);
  };

  const onNodeDelete = (id: string) => deleteElements([id], []);

  // Replaces the old single-node AI generation with full workflow generation
  const handleAiWorkflowGeneration = (yamlContent: string) => {
      // Use existing import logic to give user choice (Replace vs New Tab)
      processImport(yamlContent, 'AI Generated Workflow');
  };

  const handleRunWorkflow = async (isDryRun = false) => {
    if (activeRun.current) return;
    if (!isDryRun && !canSubmitWorkflow) {
      showError('Workflow submission is disabled by the platform.');
      return;
    }
    if (graphValidationErrors.length > 0) {
      showError(graphValidationErrors[0]);
      return;
    }

    const run = new AbortController();
    activeRun.current = run;
    setIsRunInProgress(true);
    dismissStarterHint(true);
    setWorkflowStatus(isDryRun ? 'Dry Run...' : 'Submitting...');
    setDryRunPhases(null);
    setLogs(isDryRun
      ? 'Local dry run. The timestamps show estimated seconds. No tasks run on Argo.'
      : 'Submitting workflow to Argo...');
    showOutput('logs');

    try {
      if (isDryRun) {
        const engine = new SimulationEngine(nodes, edges);
        await engine.play(wfSpec.parallelism, run.signal, (phases, lines) => {
          setDryRunPhases(phases);
          setLogs(prev => prev + '\n' + lines.join('\n'));
        });
        if (run.signal.aborted) return;
        setWorkflowStatus('Dry Run Succeeded');
        setLogs(prev => prev + '\nWorkflow simulation completed successfully.');
        return;
      }

      const workflowPayload = generateWorkflowObject(nodes, edges, wfMetadata, wfSpec);
      const result = await argoService.submitWorkflow(wfMetadata.namespace, workflowPayload);
      if (result.status?.simulated) {
        if (!run.signal.aborted) {
          setWorkflowStatus('Preview only');
          setLogs(`The development gateway could not reach Argo. It created a local preview of ${result.metadata.name}. No cluster run was confirmed.`);
        }
        return;
      }
      // Switching drafts clears this view. Argo still received the original submission.
      if (!run.signal.aborted) {
        setWorkflowStatus('Submitted');
        setLogs(prev => prev + `\n[SUBMITTED] ${wfMetadata.namespace}/${result.metadata.name}\nOpen Workflows to follow the actual execution status and logs.`);
      }
      shell.eventBus.emit({
        type: 'workflow.submitted',
        workspaceId: shell.workspaceId,
        projectId: shell.projectId,
        namespace: wfMetadata.namespace,
        workflowName: result.metadata.name,
      });
      shell.telemetry.track('workflow.submitted', {
        namespace: wfMetadata.namespace,
        workflowName: result.metadata.name,
      });
    } catch (err) {
      if (run.signal.aborted) return;
      setDryRunPhases(null);
      setWorkflowStatus('Failed');
      const message = err instanceof Error ? err.message : (isDryRun ? 'Simulation failed.' : 'Workflow submission failed.');
      setLogs(prev => prev + `\n[ERROR] ${message}`);
    } finally {
      if (activeRun.current === run) {
        activeRun.current = null;
        setIsRunInProgress(false);
      }
    }
  };

  const buildCurrentWorkflowTemplate = () =>
    generateWorkflowTemplateObject(nodes, edges, wfMetadata, wfSpec);

  const handlePublishWorkflowTemplate = async () => {
    if (!canManageWorkflowTemplates) {
      showError('Workflow template management is disabled by the platform.');
      return;
    }

    if (graphValidationErrors.length > 0) {
      showError(graphValidationErrors[0]);
      return;
    }

    try {
      const template = buildCurrentWorkflowTemplate();
      await platformResourceService.createWorkflowTemplate(
        wfMetadata.namespace,
        template,
      );
      showToast(`Workflow template "${template.metadata.name}" published.`, 'success');
    } catch (error) {
      showError(error instanceof Error ? error.message : 'Failed to publish workflow template.');
    }
  };

  const handleUpdateWorkflowTemplate = async () => {
    if (!canManageWorkflowTemplates) {
      showError('Workflow template management is disabled by the platform.');
      return;
    }

    if (graphValidationErrors.length > 0) {
      showError(graphValidationErrors[0]);
      return;
    }

    try {
      const template = buildCurrentWorkflowTemplate();
      const currentTemplate = await platformResourceService.getWorkflowTemplate(
        wfMetadata.namespace,
        template.metadata.name,
      );
      if (!currentTemplate) throw new Error('Publish this template before updating it.');
      template.metadata.resourceVersion = currentTemplate.metadata.resourceVersion;
      await platformResourceService.updateWorkflowTemplate(
        wfMetadata.namespace,
        template.metadata.name,
        template,
      );
      showToast(`Workflow template "${template.metadata.name}" updated.`, 'success');
    } catch (error) {
      showError(error instanceof Error ? error.message : 'Failed to update workflow template.');
    }
  };

  const handleRequestBrowserNotifications = async () => {
    const nextPermission = await requestBrowserNotificationPermission();
    setNotificationPermission(nextPermission);
  };

  const handleSendTestBrowserNotification = () => {
    const sent = sendBrowserNotification(notificationPreferences, 'test', {
      title: 'Tiphys Test Notification',
      body: 'Browser notifications are configured for this profile.',
      tag: 'workflow-builder:test-notification',
    });
    if (!sent) {
      showError('Browser notifications are muted or permission is not granted.');
    }
  };

  const handleAnalyze = async () => {
    if (!canUseAI) {
        showError("AI analysis is disabled by the platform.");
        return;
    }
    setShowAnalysis(true);
    setIsAnalyzing(true);
    setAnalysisResult(null);
    try {
        const suggestion = await geminiService.analyzeWorkflow(nodes, edges);
        setAnalysisResult(suggestion);
    } catch (e) {
        setAnalysisResult("Failed to generate analysis through the platform AI gateway. Please try again later.");
    } finally {
        setIsAnalyzing(false);
    }
  };

  const resizeOutput = (height: number) => setBottomPanelHeight(Math.min(500, Math.max(120, height)));

  useEffect(() => {
    if (workspaceView === 'logs' && !shell.permissions.canViewLogs) {
      setWorkspaceView('pipeline');
    }
  }, [shell.permissions.canViewLogs, workspaceView]);

  const graphValidationErrors = useMemo(() => validateWorkflowGraph(nodes, edges, wfSpec), [nodes, edges, wfSpec]);
  const activeSession = useMemo(
    () => sessions.find((session) => session.id === activeSessionId) ?? null,
    [activeSessionId, sessions],
  );
  const workflowTitle = isBlankDraft && activeSession?.name
    ? activeSession.name
    : wfMetadata.name || activeSession?.name || 'Untitled workflow';
  const workflowStatusTone =
    workflowStatus === 'Succeeded' || workflowStatus === 'Dry Run Succeeded'
      ? 'success'
      : workflowStatus === 'Failed'
        ? 'danger'
        : workflowStatus === 'Submitted' || workflowStatus === 'Preview only' || workflowStatus.includes('Dry Run') || workflowStatus.includes('...')
        ? 'info'
          : 'default';
  const handlePlatformNavigation = useCallback(
    (to: PlatformSectionRoute, source: PlatformNavigationSource) => {
      const normalizedTo = normalizePlatformSectionRoute(
        to,
        experiencePreferences.preferredHomeSection,
      );

      if (
        renderMode === 'preview' &&
        (normalizedTo === 'pipelines' ||
          normalizedTo === 'workflows' ||
          normalizedTo === 'profile')
      ) {
        setActivePreviewSection(normalizedTo);
      }

      shell.eventBus.emit({ type: 'navigation.requested', to: normalizedTo, source });
    },
    [experiencePreferences.preferredHomeSection, renderMode, shell.eventBus],
  );


  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }

    try {
      window.localStorage.setItem(
        EXPERIENCE_PREFERENCES_KEY,
        JSON.stringify(experiencePreferences),
      );
    } catch { /* Preferences remain usable in memory when browser storage is blocked. */ }
  }, [experiencePreferences]);

  useEffect(() => {
    try {
      saveBrowserNotificationPreferences(notificationPreferences);
    } catch { /* A preference write must not prevent the editor from starting. */ }
  }, [notificationPreferences]);

  useEffect(() => {
    setWorkspaceView(experiencePreferences.preferredPipelineView);
  }, [experiencePreferences.preferredPipelineView]);

  const arrangeGraph = (direction: 'TB' | 'LR') => {
    const layout = getLayoutedElements(nodes, edges, direction);
    setLayoutDirection(direction);
    setNodes(layout.nodes);
    pushHistory(layout.nodes, layout.edges, direction);
    requestFit();
  };

  const canvasToolBtnClass =
    'flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-[rgb(var(--wb-color-text-secondary))] transition-colors hover:bg-[rgb(var(--wb-color-bg-surface-hover))] hover:text-[rgb(var(--wb-color-text-primary))] disabled:opacity-40';

  const profileSectionActions =
    renderMode === 'embedded' ? (
      <div className="flex items-center">
        <PlatformThemeToggle />
      </div>
    ) : null;

  const editorTabs = [
    {
      id: 'pipeline',
      label: 'Editor',
      active: workspaceView === 'pipeline',
      onClick: leaveRehearsal,
    },
    {
      id: 'rehearse',
      label: 'Rehearse',
      icon: <FlaskConical size={13} />,
      active: isRehearsing,
      disabled: !isInitialized,
      onClick: openRehearsal,
    },
    {
      id: 'logs',
      label: 'Executions',
      active: workspaceView === 'logs',
      disabled: !shell.permissions.canViewLogs,
      onClick: () => {
        if (!shell.permissions.canViewLogs) return;
        setStarterFailure(undefined);
        setWorkspaceView('logs');
      },
    },
  ];

  const canPublish = canManageWorkflowTemplates && nodes.length > 0;
  const workflowActions = [
    { label: 'Workflow settings', icon: Settings, onClick: () => setIsSettingsOpen(true), disabled: !shell.permissions.canEditWorkflow },
    { label: 'Duplicate', icon: Copy, onClick: handleDuplicate, disabled: !shell.permissions.canEditWorkflow },
    { label: 'Analyze with AI', icon: Sparkles, onClick: handleAnalyze, disabled: !canUseAI },
    { label: 'Update template', icon: RefreshCw, onClick: handleUpdateWorkflowTemplate, disabled: !canPublish },
    ...(sessions.length === 1 ? [
      { label: 'Clear workflow', icon: Trash2, onClick: clearWorkflow, disabled: !shell.permissions.canEditWorkflow || isBlankDraft },
    ] : []),
  ];

  const showLauncher = activeSection === 'pipelines' && editorVisible && !!starter && shell.permissions.canEditWorkflow && !canvasCovered;
  const WorkflowTitle = showLauncher ? 'span' : 'h1';
  const LaunchFrame = renderMode === 'preview' && showLauncher ? 'main' : 'div';
  const pipelineTopbar = (
    <PlatformTopbar
      breadcrumbs={
        <div className="flex min-w-0 max-w-full items-center gap-1 sm:gap-2 text-[13.5px] tracking-[-0.01em]">
          {workspaceView === 'pipeline' && (
            <Tooltip label={sidebarOpen ? 'Hide library' : 'Show library'} side="right">
              <Button ref={libraryToggleRef} size="icon-sm" variant="ghost" className="wb-panel-toggle"
                aria-label="Library" aria-expanded={sidebarOpen} aria-controls={sidebarOpen ? 'sidebar-panel' : undefined}
                onClick={sidebarOpen ? closeLibrary : openLibrary}>
                <PanelLeft size={16} />
              </Button>
            </Tooltip>
          )}
          <div className="flex min-w-0 items-center gap-1">
            <span className="hidden truncate font-medium text-[rgb(var(--wb-color-text-muted))] min-[1100px]:block">
              {wfMetadata.namespace || shell.namespaceScope}
            </span>
            <ChevronRight size={13} className="hidden shrink-0 text-[rgb(var(--wb-color-border-strong))] min-[1100px]:block" />
            <WorkflowTitle title={workflowTitle} className="truncate text-[13.5px] font-semibold tracking-[-0.01em] text-[rgb(var(--wb-color-text-primary))]">
              {workflowTitle}
            </WorkflowTitle>
          </div>
          <div className="hidden sm:flex">
            <PlatformStatusBadge
              dot
              tone={workflowStatusTone as 'default' | 'success' | 'danger' | 'info'}
              pulse={isRunInProgress}
            >
              {workflowStatus}
            </PlatformStatusBadge>
          </div>
        </div>
      }
      center={<PlatformSegmentedTabs tabs={editorTabs} />}
      actions={isRehearsing ? (
        <Button variant="outline" size="sm" onClick={leaveRehearsal}>Back to editor</Button>
      ) : (
        <div className="flex items-center gap-0 min-[390px]:gap-1">
          {renderMode === 'embedded' ? <PlatformThemeToggle compact /> : null}
          {workspaceView === 'pipeline' && !useActionMenu && (
            <Tooltip
              label={canUseAI ? "Analyze with AI" : "AI disabled"}
              description={
                canUseAI
                  ? undefined
                  : "AI analysis is unavailable in this workspace."
              }
              side="bottom"
              align="end"
              focusable={!canUseAI}
            >
              <button
                type="button"
                className={cn(canvasToolBtnClass, !canUseAI && "cursor-not-allowed")}
                aria-label="Analyze with AI"
                disabled={!canUseAI}
                onClick={handleAnalyze}
              >
                <Sparkles size={15} />
              </button>
            </Tooltip>
          )}
          {!useActionMenu && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-label="Update template"
              onClick={handleUpdateWorkflowTemplate}
              disabled={!canPublish}
              title="Update template"
              className="h-7 max-[999px]:w-7 max-[999px]:px-0"
            >
              <RefreshCw size={12} />
              <span className="hidden min-[1000px]:inline">Update</span>
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            aria-label="Publish template"
            title="Publish template"
            onClick={handlePublishWorkflowTemplate}
            disabled={!canPublish}
            className="wb-publish h-7 gap-1.5 max-[539px]:px-0"
          >
            <Layers size={12} />
            <span className="hidden min-[540px]:inline">Publish</span>
          </Button>
          {workspaceView === 'pipeline' && (
            <div role="group" aria-label="Workspace panels" className="flex items-center gap-0.5">
              <div className="wb-divider" />
              {graphValidationErrors.length > 0 && (
                <Tooltip label="Show validation issues" side="bottom" align="end">
                  <Button size="icon-sm" variant="ghost" aria-label="Open validation issues"
                    className="text-[rgb(var(--wb-color-status-warning))]" onClick={() => showOutput('validation')}>
                    <TriangleAlert size={15} />
                  </Button>
                </Tooltip>
              )}
              <Tooltip label={bottomPanelOpen && !canvasCovered ? 'Hide logs and validation' : 'Show logs and validation'} side="bottom" align="end">
                <Button ref={bottomPanelToggleRef} size="icon-sm" variant="ghost" className="wb-panel-toggle"
                  aria-label="Toggle bottom panel" aria-expanded={bottomPanelOpen && !canvasCovered} aria-controls="workflow-output"
                  onClick={() => bottomPanelOpen && !canvasCovered ? setBottomPanelOpen(false) : showOutput(bottomPanelTab)}>
                  <PanelBottom size={16} />
                </Button>
              </Tooltip>
              <Tooltip label={rightPanelTab ? 'Hide inspector' : 'Show inspector'} side="bottom" align="end">
                <Button ref={inspectorToggleRef} size="icon-sm" variant="ghost" className="wb-panel-toggle"
                  aria-label="Toggle inspector" aria-expanded={!!rightPanelTab} aria-controls="workflow-inspector-panel"
                  onClick={() => setRightPanelTab(current => current ? null : renderedRightTab)}>
                  <PanelRight size={16} />
                </Button>
              </Tooltip>
            </div>
          )}
        </div>
      )}
    />
  );

  const inspectorTabs = [
    { id: 'config', label: 'Settings', icon: <Settings size={13} /> },
    { id: 'yaml', label: 'YAML', icon: <Columns size={13} /> },
    { id: 'ai', label: 'Ask AI', icon: <Sparkles size={13} />, hidden: !canUseAI },
  ];

  const miniMapChromeClass =
    '!m-3 !rounded-[10px] !border !border-[rgb(var(--wb-color-border-subtle))] !bg-[rgb(var(--wb-color-bg-surface))]';

  const handleEditorKeys = (event: React.KeyboardEvent) => {
    if (activeSection !== 'pipelines' || workspaceView !== 'pipeline' || event.defaultPrevented ||
        isSettingsOpen || showImportModal || confirmationDialog || showAnalysis || showActions ||
        (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable=true], .monaco-editor, [role=dialog]'))) return;
    if (event.key === 'Escape') {
      if (sidebarOpen) closeLibrary();
      else if (rightPanelTab) closeInspector();
      else if (bottomPanelOpen) {
        setBottomPanelOpen(false);
        bottomPanelToggleRef.current?.focus();
      }
      return;
    }
    if ((!event.metaKey && !event.ctrlKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key !== 'z' && key !== 'y') return;
    event.preventDefault();
    if (event.shiftKey || key === 'y') redo();
    else undo();
  };

  const body = (
    <div onKeyDown={handleEditorKeys} inert={!isInitialized && activeSection === 'pipelines'} aria-busy={!isInitialized} className="flex h-full min-h-0 flex-1 flex-col overflow-clip bg-[rgb(var(--wb-color-bg-base))] font-sans">
      <div className="nav sticky top-0 z-40 shrink-0 text-[13px]">
        {activeSection === 'profile' ? (
          <PlatformSectionHeader
            icon={<User size={14} />}
            title="Profile"
            meta={
              <>
                <PlatformStatusBadge tone="info">Local preferences</PlatformStatusBadge>
                <span className="truncate font-mono text-[11.5px] text-[rgb(var(--wb-color-text-muted))]">{shell.namespaceScope}</span>
              </>
            }
            actions={profileSectionActions}
          />
        ) : (
          pipelineTopbar
        )}

        {activeSection === 'pipelines' ? (
          <div className="border-b border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-sidebar))]">
            <WorkflowTabs
              canEdit={shell.permissions.canEditWorkflow}
              sessions={sessions}
              activeSessionId={activeSessionId || ''}
              onSwitch={handleSwitchTab}
              onClose={handleCloseTab}
              onAdd={handleAddTab}
              onDuplicate={useActionMenu ? undefined : handleDuplicate}
              onRename={handleRenameSession}
            >
              {workspaceView === 'pipeline' && (
                <>
                  <Tooltip label="Undo" side="bottom">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Undo"
                      aria-keyshortcuts="Control+Z Meta+Z"
                      onClick={undo}
                      disabled={historyIndex === 0}
                    >
                      <Undo size={14} />
                    </Button>
                  </Tooltip>
                  <Tooltip label="Redo" side="bottom">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Redo"
                      aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y"
                      onClick={redo}
                      disabled={historyIndex === history.length - 1}
                    >
                      <Redo size={14} />
                    </Button>
                  </Tooltip>
                  {useActionMenu ? (
                    <>
                      <Button size="icon-sm" variant="ghost" aria-label="More workflow actions" aria-haspopup="dialog" onClick={() => setShowActions(true)}>
                        <MoreHorizontal size={16} />
                      </Button>
                      <Dialog title="Workflow actions" open={showActions} onClose={() => setShowActions(false)} contentClassName="!p-2">
                        {workflowActions.map(({ label, icon: Icon, onClick, disabled }) => (
                          <Button key={label} variant="ghost" disabled={disabled} className="!h-11 w-full !justify-start !gap-3"
                            onClick={() => { setShowActions(false); onClick(); }}>
                            <Icon size={16} /> {label}
                          </Button>
                        ))}
                      </Dialog>
                    </>
                  ) : (
                    <>
                      <div className="wb-divider" />
                      <Tooltip label="Workflow settings" side="bottom">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label="Workflow settings"
                          disabled={!shell.permissions.canEditWorkflow}
                          onClick={() => setIsSettingsOpen(true)}
                        >
                          <Settings size={14} />
                        </Button>
                      </Tooltip>
                      {sessions.length === 1 && (
                        <Tooltip label="Clear workflow" side="bottom" align="end">
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Clear workflow"
                            disabled={!shell.permissions.canEditWorkflow || isBlankDraft}
                            onClick={clearWorkflow}
                            className="hover:bg-[rgb(var(--wb-color-status-error)/0.1)] hover:text-[rgb(var(--wb-color-status-error))]"
                          >
                            <Trash2 size={14} />
                          </Button>
                        </Tooltip>
                      )}
                    </>
                  )}
                </>
              )}
            </WorkflowTabs>
          </div>
        ) : null}
      </div>

      {platformNotices.length > 0 && (
        <div className="border-b border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-sidebar))] px-4 py-2.5">
          <div className="grid gap-2.5 md:grid-cols-2 xl:grid-cols-3">
            {platformNotices.map((notice) => (
              <div key={notice.title}>
                <SectionNotice title={notice.title} body={notice.body} tone={notice.tone} />
              </div>
            ))}
          </div>
        </div>
      )}

      {activeSection === 'profile' ? (
        <ProfileSection
          workspaceId={shell.workspaceId}
          projectId={shell.projectId}
          namespaceScope={shell.namespaceScope}
          workflowName={wfMetadata.name || workflowTitle}
          workflowNamespace={wfMetadata.namespace || shell.namespaceScope}
          workflowStatus={workflowStatus}
          entrypoint={wfSpec.entrypoint || 'main'}
          sessionCount={sessions.length}
          activeSessionName={activeSession?.name}
          teamLabel={wfMetadata.labels?.team}
          currentTheme={theme}
          preferredHomeSection={experiencePreferences.preferredHomeSection}
          preferredPipelineView={experiencePreferences.preferredPipelineView}
          featureFlags={shell.featureFlags}
          permissions={shell.permissions}
          notificationPreferences={notificationPreferences}
          notificationPermission={notificationPermission}
          onThemeChange={setTheme}
          onPreferredHomeSectionChange={(preferredHomeSection) =>
            setExperiencePreferences((current) => ({ ...current, preferredHomeSection }))
          }
          onPreferredPipelineViewChange={(preferredPipelineView) =>
            setExperiencePreferences((current) => ({ ...current, preferredPipelineView }))
          }
          onNotificationPreferencesChange={setNotificationPreferences}
          onRequestNotificationPermission={handleRequestBrowserNotifications}
          onSendTestNotification={handleSendTestBrowserNotification}
        />
      ) : (
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Keep unapplied YAML and the canvas position across workspace views. */}
        <div ref={editorRef}
          className={cn('wb-editor absolute inset-0 overflow-clip', !editorVisible && 'invisible')}
          data-mode={panelMode} data-library={sidebarOpen} data-inspector={!!rightPanelTab}
          style={{
            '--inspector': rightPanelTab && panelMode !== 'full' ? inspectorWidthStyle : '0px',
            '--output': bottomPanelOpen ? `min(${bottomPanelHeight}px, 50%)` : '0px',
          } as React.CSSProperties}
          aria-hidden={!editorVisible} inert={!editorVisible}>

          <input
            ref={yamlFileInputRef}
            type="file"
            accept=".yaml,.yml,text/yaml,application/x-yaml"
            className="hidden"
            aria-label="Import Argo YAML file"
            onChange={handleYamlFileChange}
          />

          <Sidebar
            open={sidebarOpen}
            onClose={closeLibrary}
            canEdit={shell.permissions.canEditWorkflow}
            onAddNode={(payload) => insertSingleNode('custom', payload, getInsertPosition())}
            onAddPattern={(payload) => insertPattern(payload, getInsertPosition())}
            onAddTemplate={(payload) => insertWorkflowTemplate(payload, getInsertPosition())}
          />

          <div className={cn('wb-stage wb-grid-surface', isBlankDraft && 'rh-empty')} inert={canvasCovered}>
          <div
            className="wb-viewport"
            ref={reactFlowWrapper}
            id="workflow-canvas"
            tabIndex={-1}
            role="region"
            aria-label="Workflow canvas"
            onDrop={onDrop}
            onDragOver={onDragOver}
          >
              {nodes.length > 0 && (
                <DryRunPhases.Provider value={dryRunPhases}>
                <WorkflowEdgeDeleteContext.Provider value={shell.permissions.canEditWorkflow ? deleteEdge : null}>
                <ReactFlow
                    nodes={visibleNodes}
                    edges={visibleEdges}
                    onNodesChange={handleNodesChange}
                    onEdgesChange={handleEdgesChange}
                    nodesDraggable={shell.permissions.canEditWorkflow}
                    nodesConnectable={shell.permissions.canEditWorkflow}
                    deleteKeyCode={shell.permissions.canEditWorkflow && editorVisible && !canvasCovered ? ['Backspace', 'Delete'] : null}
                    onConnect={onConnect}
                    onReconnect={onReconnect}
                    edgesUpdatable={shell.permissions.canEditWorkflow}
                    edgesFocusable={true}
                    isValidConnection={isValidConnection}
                    connectionLineType={ConnectionLineType.SmoothStep}
                    connectionLineStyle={{ stroke: 'rgb(var(--wb-color-accent-primary))', strokeWidth: 2 }}
                    connectionRadius={22}
                    defaultEdgeOptions={{
                      type: 'smoothstep',
                      animated: false,
                      markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 },
                    }}
                    onInit={setReactFlowInstance}
                    onNodeClick={onNodeClick}
                    onPaneClick={onPaneClick}
                    nodeTypes={nodeTypes}
                    edgeTypes={edgeTypes}
                    proOptions={{ hideAttribution: true }}
                    fitView
                    minZoom={0.05}
                    fitViewOptions={fitOptions}
                >
                    <FitWorkflow revision={fitRevision} />
                    {nodes.length > 8 ? (
                      <MiniMap
                        position="bottom-right"
                        className={miniMapChromeClass}
                        nodeColor="#266df0"
                      />
                    ) : null}
                </ReactFlow>
                </WorkflowEdgeDeleteContext.Provider>
                </DryRunPhases.Provider>
              )}

              {!isInitialized && <div className="absolute inset-0"><LoadingView name="workflow" /></div>}
              {nodes.length === 0 && isInitialized && (
                <LaunchFrame className="rh-launch-frame custom-scrollbar">
                  {starter && shell.permissions.canEditWorkflow ? (
                    <StarterPreview
                      frameRef={starterRef}
                      active={editorVisible && !canvasCovered}
                      nodes={starter.nodes}
                      edges={starter.edges}
                      failedId={starterFailure}
                      onFail={setStarterFailure}
                      onLoad={handleLoadStarterPipeline}
                      onRehearse={openRehearsal}
                      onAdd={openLibrary}
                      onImport={() => yamlFileInputRef.current?.click()}
                      onDraft={canUseAI ? () => setRightPanelTab('ai') : undefined}
                    />
                  ) : (
                    <div className="pointer-events-auto m-auto w-full max-w-sm">
                      <PlatformEmptyState
                        title="No local steps"
                        body={wfSpec.editorSource
                          ? 'Open YAML to inspect the imported workflow.'
                          : 'This workspace is read-only. Open Workflows to inspect runs and templates.'}
                        action={wfSpec.editorSource
                          ? <Button onClick={() => setRightPanelTab('yaml')}>Inspect YAML</Button>
                          : <Button onClick={() => handlePlatformNavigation('workflows', 'workspace')}>Open Workflows</Button>}
                      />
                    </div>
                  )}
                </LaunchFrame>
              )}

          </div>
              {showStarterHint && nodes.length > 0 && !sidebarOpen ? (
                <div className="wb-starter-hint pointer-events-none absolute inset-x-0 z-20 flex justify-center px-2">
                  <div
                    role="region"
                    aria-label="Starter pipeline next steps"
                    data-testid="starter-next-steps"
                    className="pointer-events-auto flex items-center gap-1.5 rounded-[10px] border border-[rgb(var(--wb-color-border-subtle))] bg-[rgb(var(--wb-color-bg-surface)/0.96)] py-1 pl-3 pr-1.5 text-[12.5px] wb-shadow-popover backdrop-blur-sm"
                  >
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[rgb(var(--wb-color-accent-primary))]" />
                    <span className="font-medium text-[rgb(var(--wb-color-text-primary))]">
                      Starter pipeline loaded
                    </span>
                    <span className="mx-1 h-3.5 w-px bg-[rgb(var(--wb-color-border-hairline))]" />
                    <button
                      type="button"
                      onClick={() => {
                        dismissStarterHint(true);
                        void handleRunWorkflow(true);
                      }}
                      className="inline-flex h-6 items-center gap-1 rounded-[6px] px-2 text-[12px] font-medium text-[rgb(var(--wb-color-accent-primary))] transition-colors hover:bg-[rgb(var(--wb-color-accent-primary)/0.1)]"
                    >
                      <Activity size={12} />
                      Try a dry run
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        dismissStarterHint(true);
                        setRightPanelTab('yaml');
                      }}
                      className="inline-flex h-6 items-center gap-1 rounded-[6px] px-2 text-[12px] font-medium text-[rgb(var(--wb-color-text-secondary))] transition-colors hover:bg-[rgb(var(--wb-color-bg-surface-hover))] hover:text-[rgb(var(--wb-color-text-primary))]"
                    >
                      <Columns size={12} />
                      Inspect YAML
                    </button>
                    <button
                      type="button"
                      aria-label="Dismiss starter guide"
                      onClick={() => dismissStarterHint(true)}
                      className="ml-0.5 flex h-6 w-6 items-center justify-center rounded-[6px] text-[rgb(var(--wb-color-text-muted))] transition-colors hover:bg-[rgb(var(--wb-color-bg-surface-hover))] hover:text-[rgb(var(--wb-color-text-primary))]"
                    >
                      <X size={13} />
                    </button>
                  </div>
                </div>
              ) : null}

              <div className="wb-canvas-footer">
                {nodes.length > 0 && (
                  <div className="wb-canvas-tools" role="group" aria-label="Workflow tools">
                    <button className={canvasToolBtnClass} type="button" aria-label="zoom out" title="Zoom out" onClick={() => reactFlowInstance?.zoomOut()}>
                      <Minus size={14} />
                    </button>
                    <button className={canvasToolBtnClass} type="button" aria-label="zoom in" title="Zoom in" onClick={() => reactFlowInstance?.zoomIn()}>
                      <Plus size={14} />
                    </button>
                    <button className={canvasToolBtnClass} type="button" aria-label="fit view" title="Fit workflow to canvas" onClick={() => reactFlowInstance?.fitView(fitOptions)}>
                      <Maximize size={14} />
                    </button>
                    <div className="wb-divider" />
                    <Tooltip label="Auto-arrange layout" side="top">
                      <button
                        type="button"
                        className={canvasToolBtnClass}
                        aria-label="Auto-arrange layout"
                        onClick={() => arrangeGraph(layoutDirection)}
                      >
                        <LayoutGrid size={15} /><span className="wb-tool-label">Arrange</span>
                      </button>
                    </Tooltip>
                    <Tooltip label={`Switch to ${layoutDirection === 'TB' ? 'horizontal' : 'vertical'} layout`} side="top">
                      <button
                        type="button"
                        className={canvasToolBtnClass}
                        aria-label="Toggle layout direction"
                        onClick={() => arrangeGraph(layoutDirection === 'TB' ? 'LR' : 'TB')}
                      >
                        <Network size={15} className={layoutDirection === 'LR' ? 'rotate-90' : undefined} />
                      </button>
                    </Tooltip>
                    <Tooltip label="Trace dependencies" side="top">
                      <button
                        type="button"
                        className={canvasToolBtnClass}
                        aria-label="Trace dependencies"
                        aria-pressed={dagMode}
                        onClick={() => setDagMode(mode => !mode)}
                      >
                        <GitMerge size={15} />
                      </button>
                    </Tooltip>
                  </div>
                )}
                <div
                  className={cn(
                    "wb-run-controls pointer-events-auto flex items-center gap-1 rounded-[9px] border border-[rgb(var(--wb-color-border-subtle))] bg-[rgb(var(--wb-color-bg-surface)/0.96)] p-1 backdrop-blur-sm transition-opacity duration-150",
                    nodes.length === 0 ? "wb-shadow-control opacity-85 hover:opacity-100" : "wb-shadow-popover",
                  )}
                >
                  <Button
                    type="button"
                    size="sm"
                    aria-label="Dry run"
                    title="Simulate this workflow locally"
                    variant="ghost"
                    disabled={isRunInProgress || nodes.length === 0}
                    onClick={() => handleRunWorkflow(true)}
                    className="h-8 rounded-[7px] px-3 text-[12.5px] font-medium text-[rgb(var(--wb-color-text-primary))]"
                  >
                    <Activity size={13} className="text-[rgb(var(--wb-color-text-secondary))]" />
                    Dry run
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={nodes.length === 0 ? "ghost" : "default"}
                    aria-label="Run"
                    title="Submit this workflow to Argo"
                    disabled={!canSubmitWorkflow || isRunInProgress || isBlankDraft}
                    onClick={() => handleRunWorkflow(false)}
                    className={cn(
                      "h-8 gap-1.5 rounded-[7px] px-3.5 text-[12.5px] font-medium",
                      nodes.length > 0 && "shadow-xs border border-[rgb(var(--wb-color-cta-bg))] bg-[rgb(var(--wb-color-cta-bg))] !text-[rgb(var(--wb-color-cta-fg))] hover:bg-[rgb(var(--wb-color-cta-bg-hover))] hover:!text-[rgb(var(--wb-color-cta-fg))]",
                    )}
                  >
                    <Play
                      size={12}
                      fill="currentColor"
                      className={nodes.length === 0 ? "text-[rgb(var(--wb-color-text-secondary))]" : "!text-[rgb(var(--wb-color-cta-fg))]"}
                    />
                    <span className={nodes.length === 0 ? undefined : "!text-[rgb(var(--wb-color-cta-fg))]"}>Run</span>
                  </Button>
                  {workflowStatus === 'Submitted' || workflowStatus === 'Preview only' ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-label="View runs"
                      onClick={() => handlePlatformNavigation('workflows', 'workspace')}
                      className="wb-view-runs h-8 rounded-[7px] px-3 text-[12.5px]"
                    >
                      View runs
                    </Button>
                  ) : null}
                </div>
              </div>

          </div>

          <div
              id="workflow-output"
              data-testid="workflow-bottom-drawer"
              className={cn(
                "wb-bottom absolute bottom-0 z-20 flex flex-col border-t border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-surface))]",
                bottomPanelOpen ? "translate-y-0 pointer-events-auto" : "invisible translate-y-full pointer-events-none"
              )}
              style={{ height: `min(${bottomPanelHeight}px, 50%)` }}
              aria-hidden={!bottomPanelOpen || canvasCovered}
              inert={!bottomPanelOpen || canvasCovered}
          >
              <div
                role="separator"
                tabIndex={0}
                aria-label="Resize output panel"
                aria-orientation="horizontal"
                aria-valuemin={120}
                aria-valuemax={500}
                aria-valuenow={bottomPanelHeight}
                className="wb-resize-output"
                onPointerDown={event => {
                  event.currentTarget.setPointerCapture(event.pointerId);
                  dragStartY.current = event.clientY;
                  dragStartHeight.current = event.currentTarget.parentElement!.clientHeight;
                }}
                onPointerMove={event => {
                  if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                    resizeOutput(dragStartHeight.current + dragStartY.current - event.clientY);
                  }
                }}
                onKeyDown={event => {
                  if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
                  event.preventDefault();
                  resizeOutput(bottomPanelHeight + (event.key === 'ArrowUp' ? 20 : -20));
                }}
              />
              <div className="flex h-9 shrink-0 items-center border-b border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-sidebar))] px-2 select-none">
                  <div className="flex h-full shrink-0 items-center gap-0.5">
                      {(['logs', 'validation'] as const).map(tab => {
                        const isActive = bottomPanelOpen && bottomPanelTab === tab;
                        return (
                          <button
                              key={tab}
                              aria-pressed={isActive}
                              onClick={() => { setBottomPanelTab(tab); setBottomPanelOpen(true); }}
                              className={cn(
                                'relative flex h-full items-center gap-1.5 px-3 text-[12.5px] font-medium capitalize tracking-[-0.01em] transition-colors',
                                isActive
                                  ? 'text-[rgb(var(--wb-color-text-primary))]'
                                  : 'text-[rgb(var(--wb-color-text-muted))] hover:text-[rgb(var(--wb-color-text-primary))]',
                              )}
                          >
                              {tab === 'logs' && <Terminal size={12} />}
                              {tab === 'validation' && (
                                  <span className="relative inline-flex items-center">
                                      <TriangleAlert size={12} />
                                      {graphValidationErrors.length > 0 && (
                                          <span className="ml-1 inline-flex h-4 min-w-4 items-center justify-center rounded-[5px] border border-[rgb(var(--wb-node-amber-border))] bg-[rgb(var(--wb-node-amber-bg))] px-1 text-[10px] font-semibold tabular-nums text-[rgb(var(--wb-node-amber-fg))]">
                                              {graphValidationErrors.length}
                                          </span>
                                      )}
                                  </span>
                              )}
                              {tab.charAt(0).toUpperCase() + tab.slice(1)}
                              {isActive ? (
                                <span className="absolute inset-x-2 bottom-0 h-[2px] rounded-full bg-[rgb(var(--wb-color-text-primary))]" />
                              ) : null}
                          </button>
                        );
                      })}
                  </div>

                  {/* Right side: clear logs + collapse toggle */}
                  <div className="ml-auto flex items-center gap-1">
                      {bottomPanelTab === 'logs' && shell.permissions.canViewLogs && (
                          <button
                              disabled={!logs || isRunInProgress}
                              onClick={() => setLogs('')}
                              className="rounded-[6px] px-2 py-0.5 text-[11.5px] font-medium text-[rgb(var(--wb-color-text-muted))] transition-colors hover:bg-[rgb(var(--wb-color-bg-surface-hover))] hover:text-[rgb(var(--wb-color-text-primary))]"
                          >
                              Clear
                          </button>
                      )}
                      <button
                          onClick={() => {
                            setBottomPanelOpen(false);
                            bottomPanelToggleRef.current?.focus();
                          }}
                          className="rounded-[6px] p-1 text-[rgb(var(--wb-color-text-muted))] transition-colors hover:bg-[rgb(var(--wb-color-bg-surface-hover))] hover:text-[rgb(var(--wb-color-text-primary))]"
                          title="Collapse panel"
                          aria-label="Collapse panel"
                      >
                          <ChevronDown size={14} />
                      </button>
                  </div>
              </div>

              {/* Panel Content */}
              <div className="flex-1 overflow-hidden bg-[rgb(var(--wb-color-bg-console))]">
                  {/* LOGS */}
                  {bottomPanelTab === 'logs' && (
                      <WorkflowLogsView logs={logs} canViewLogs={shell.permissions.canViewLogs} compact />
                  )}

                  {/* VALIDATION */}
                  {bottomPanelTab === 'validation' && (
                      <div className="custom-scrollbar h-full space-y-2 overflow-y-auto bg-[rgb(var(--wb-color-bg-surface))] p-3.5">
                          {graphValidationErrors.length === 0 ? (
                              <div className="flex items-center gap-2 text-[13px] font-medium text-[rgb(var(--wb-color-status-success))]">
                                  <CheckCircle2 size={15} />
                                  <span>The workflow graph passed validation.</span>
                              </div>
                          ) : (
                              graphValidationErrors.map((err, i) => (
                              <div key={i} className="flex items-start gap-2 rounded-lg border border-[rgb(var(--wb-node-amber-border))] bg-[rgb(var(--wb-node-amber-bg))] px-3 py-2">
                                  <TriangleAlert size={14} className="mt-0.5 shrink-0 text-[rgb(var(--wb-node-amber-fg))]" />
                                  <span className="font-mono text-xs text-[rgb(var(--wb-node-amber-fg))]">{err}</span>
                              </div>
                              ))
                          )}
                      </div>
                  )}
              </div>
          </div>


          <aside
            ref={inspectorRef}
            tabIndex={-1}
            aria-label="Workflow inspector"
            id="workflow-inspector-panel"
            data-testid="workflow-inspector-drawer"
            onBlurCapture={() => { editingField.current = null; }}
            className={cn(
              "wb-inspector absolute right-0 top-0 bottom-0 z-30 flex flex-col border-l border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-surface))]",
              rightPanelTab ? "translate-x-0 pointer-events-auto" : "translate-x-full pointer-events-none"
            )}
            style={{
              width: panelMode === 'full' ? '100%' : inspectorWidthStyle,
            }}
            aria-hidden={!rightPanelTab}
            inert={!rightPanelTab}
          >
              <PlatformInspectorFrame
                  tabs={inspectorTabs}
                  activeTab={activeInspectorTab}
                  onTabChange={(tabId) => setRightPanelTab(tabId as 'config' | 'yaml' | 'ai')}
                  onClose={closeInspector}
                  width="100%"
                  className="h-full border-l-0 shadow-none"
              >
                  <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden wb-tokenized-panel">
                    <React.Suspense fallback={<LoadingView name="inspector" />}>
                      {activeInspectorTab === 'yaml' ? (
                          <YamlPreview
                              nodes={nodes}
                              edges={edges}
                              metadata={wfMetadata}
                              spec={wfSpec}
                              onUpdate={shell.permissions.canEditWorkflow ? replaceActiveWorkflow : undefined}
                              onUndo={undo}
                              canUndo={historyIndex > 0}
                              documentId={activeSessionId || undefined}
                          />
                      ) : activeInspectorTab === 'ai' ? (
                          <AIAssistant onGenerate={handleAiWorkflowGeneration} />
                      ) : activeInspectorTab === 'config' && inspectedNode ? (
                          <NodeConfigPanel
                              key={`${activeSessionId}:${inspectedNode.id}`}
                              selectedNode={inspectedNode}
                              onChange={onNodeUpdate}
                              onDelete={onNodeDelete}
                          />
                      ) : !rightPanelTab ? null : nodes.length > 0 ? (
                        <div className="custom-scrollbar overflow-y-auto p-3">
                          <h2 className="mb-2 px-2 py-1 text-sm font-semibold">Select a step</h2>
                          {visibleNodes.filter(node => !node.hidden).map(node => (
                            <button type="button" key={node.id} onClick={() => selectNode(node)}
                              className="flex w-full items-center gap-2.5 rounded-lg p-2 text-left text-[13px] hover:bg-[rgb(var(--wb-color-bg-surface-hover))]">
                              <span className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border', getNodeIconTone(node.data.type))}>
                                <NodeIcon type={node.data.type} />
                              </span>
                              <span className="flex-1 truncate">{node.data.label}</span>
                              <ChevronRight size={14} className="text-[rgb(var(--wb-color-text-muted))]" />
                            </button>
                          ))}
                        </div>
                      ) : (
                          <div className="h-full p-5">
                              <PlatformEmptyState
                                  icon={<Settings size={20} />}
                                  title="No steps yet"
                                  body={isBlankDraft ? "Add a step in the Library or load the starter pipeline." : "Open YAML to inspect this workflow."}
                                  action={
                                    isBlankDraft && shell.permissions.canEditWorkflow ? (
                                      <Button
                                        type="button"
                                        size="sm"
                                        variant="outline"
                                        onClick={handleLoadStarterPipeline}
                                      >
                                        <Play size={12} fill="currentColor" />
                                        Try starter pipeline
                                      </Button>
                                    ) : undefined
                                  }
                              />
                          </div>
                      )}
                    </React.Suspense>
                  </div>
              </PlatformInspectorFrame>
          </aside>
        </div>
        {isRehearsing && (
          graphValidationErrors.length > 0 || (!nodes.length && !starter) ? (
            <div className="m-auto w-full max-w-md">
              <PlatformEmptyState
                icon={<TriangleAlert size={18} />}
                title="Cannot rehearse this workflow"
                body={graphValidationErrors[0] ?? 'This workflow has no local steps to simulate.'}
                action={<Button onClick={leaveRehearsal}>Return to editor</Button>}
              />
            </div>
          ) : (
            <Rehearsal
              key={activeSessionId}
              nodes={starter?.nodes ?? nodes}
              edges={starter?.edges ?? edges}
              spec={starter?.spec ?? wfSpec}
              starter={!!starter}
              initialFailure={starter ? starterFailure : undefined}
              onOpen={!shell.permissions.canEditWorkflow || activeInspectorTab === 'yaml' ? undefined : starter ? handleLoadStarterPipeline : node => {
                leaveRehearsal();
                selectNode(node);
              }}
            />
          )
        )}
        {workspaceView === 'logs' && (
          <div className="min-h-0 flex-1 bg-[rgb(var(--wb-color-bg-base))]">
            <WorkflowLogsView
              logs={logs}
              canViewLogs={shell.permissions.canViewLogs}
              hasSteps={nodes.length > 0}
              onRunDryRun={nodes.length > 0 ? () => void handleRunWorkflow(true) : undefined}
              onBackToEditor={() => setWorkspaceView('pipeline')}
              onViewRuns={() => handlePlatformNavigation('workflows', 'workspace')}
            />
          </div>
        )}
      </div>
      )}

      {/* YAML lives in the right inspector — bottom panel is logs + validation only */}

      {/* Toast Notification */}
      {errorMsg && (
          <div
            role="status"
            className={cn(
              'fixed left-1/2 top-14 z-50 flex -translate-x-1/2 items-center gap-2.5 w-max max-w-[92vw] rounded-[10px] border px-3.5 py-2 text-[13px] font-medium wb-shadow-popover',
              toastTone === 'success'
                ? 'border-[rgb(var(--wb-node-green-border))] bg-[rgb(var(--wb-color-bg-surface))] text-[rgb(var(--wb-color-text-primary))]'
                : 'border-[rgb(var(--wb-color-status-error)/0.35)] bg-[rgb(var(--wb-color-bg-surface))] text-[rgb(var(--wb-color-text-primary))]',
            )}
          >
              {toastTone === 'success' ? (
                <CheckCircle2 size={15} className="shrink-0 text-[rgb(var(--wb-color-status-success))]" />
              ) : (
                <XCircle size={15} className="shrink-0 text-[rgb(var(--wb-color-status-error))]" />
              )}
              <span>{errorMsg}</span>
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => setErrorMsg(null)}
                className="ml-1 rounded-md p-0.5 text-[rgb(var(--wb-color-text-muted))] transition-colors hover:bg-[rgb(var(--wb-color-bg-surface-hover))] hover:text-[rgb(var(--wb-color-text-primary))]"
              >
                <X size={14} />
              </button>
          </div>
      )}

      <AnalysisModal
        isOpen={showAnalysis}
        onClose={() => setShowAnalysis(false)}
        result={analysisResult}
        isLoading={isAnalyzing}
      />

      <WorkflowSettings
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        metadata={wfMetadata}
        spec={wfSpec}
        onSave={handleSettingsSave}
      />

      {/* A paste can arrive before draft recovery finishes. Only replace a loaded session. */}
      <ImportModal
         isOpen={showImportModal && isInitialized && !awaitingRecovery}
         onClose={() => { setShowImportModal(false); setPendingImport(null); }}
         onReplace={handleImportReplace}
         onNewTab={handleImportNewTab}
         fileName={pendingImport?.fileName}
      />

      <ConfirmationDialog
        open={Boolean(confirmationDialog)}
        title={confirmationDialog?.title || ''}
        message={confirmationDialog?.message || ''}
        confirmLabel={confirmationDialog?.confirmLabel}
        tone={confirmationDialog?.tone}
        onClose={() => setConfirmationDialog(null)}
        onConfirm={() => confirmationDialog?.onConfirm()}
      />
    </div>
  );

  const sectionBody =
    activeSection === 'workflows' ? (
      <React.Suspense fallback={<LoadingView name="workflows" />}>
        <WorkflowsSection
          namespace={shell.namespaceScope}
          notificationPreferences={notificationPreferences}
          onOpenPipelines={() => handlePlatformNavigation('pipelines', 'workspace')}
        />
      </React.Suspense>
    ) : (
      body
    );

  const previewChrome = (
    <PlatformPreviewFrame
      contentHasMain={showLauncher}
      rail={
        <PlatformRail
          brand={<img src={brandMarkSrc} alt={brandName} width={24} height={24} className="h-6 w-6 object-contain" draggable={false} />}
          brandSurface="plain"
          items={[
            { id: 'pipelines', label: 'Pipelines', icon: <GitBranch size={16} />, active: activePreviewSection === 'pipelines', onClick: () => handlePlatformNavigation('pipelines', 'rail') },
            { id: 'workflows', label: 'Workflows', icon: <Activity size={16} />, active: activePreviewSection === 'workflows', onClick: () => handlePlatformNavigation('workflows', 'rail') },
          ]}
          footerItems={[
            { id: 'theme', label: previewThemeLabel, icon: nextThemeIcon, onClick: toggleTheme },
            { id: 'profile', label: 'Profile', icon: <User size={16} />, active: activePreviewSection === 'profile', onClick: () => handlePlatformNavigation('profile', 'rail') },
          ]}
        />
      }
    >
      {sectionBody}
    </PlatformPreviewFrame>
  );

  return (
    <>
      {activeSection === 'pipelines' && isInitialized && editorVisible && !canvasCovered && (
        <a href="#workflow-canvas"
          className="wb-skip-canvas"
          onClick={event => {
            event.preventDefault();
            reactFlowWrapper.current?.focus({ preventScroll: true });
          }}>
          Skip to workflow canvas
        </a>
      )}
      {renderMode === 'preview' ? previewChrome : sectionBody}
    </>
  );
};

export function WorkflowBuilderApp({ shell }: { shell: WorkflowBuilderProps }) {
  return (
    <ReactFlowProvider>
      <Flow shell={shell} renderMode="embedded" />
    </ReactFlowProvider>
  );
}

export function WorkflowBuilderPreviewApp({ shell, starterRef }: PreviewProps) {
  return (
    <ReactFlowProvider>
      <Flow shell={shell} renderMode="preview" starterRef={starterRef} />
    </ReactFlowProvider>
  );
}
