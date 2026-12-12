import { startTransition, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as yaml from "js-yaml";
import type {
  Workflow,
  WorkflowListQuery,
  WorkflowPhase,
  WorkflowTemplateSummary,
} from "@tiphys/workflow-domain";
import {
  Button,
  PlatformEmptyState,
  PlatformInspectorFrame,
  PlatformStatusBadge,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tooltip,
  cn,
} from "@tiphys/ui-platform";
import {
  Activity,
  ArrowUpRight,
  Clock,
  FolderCog,
  GitBranch,
  Layers,
  Play,
  Plus,
  RefreshCcw,
  Save,
  Search,
  SlidersHorizontal,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import type { BrowserNotificationPreferences } from "../platform/notificationPreferences";
import { sendBrowserNotification } from "../platform/notificationPreferences";
import { getWorkflowRuntime } from "../platform/runtime";
import { argoService } from "../services/argoService";
import { platformResourceService } from "../services/platformResourceService";
import { RunDetailsPanel } from "./RunDetailsPanel";
import { ConfirmationDialog } from "./ConfirmationDialog";
import { YamlDocumentEditor } from "./YamlDocumentEditor";
import { yamlModelPaths } from "../yaml/monacoYaml";
import "./workflowOperations.css";

const PHASE_OPTIONS: WorkflowPhase[] = ["Pending", "Running", "Succeeded", "Failed", "Error"];
const yamlOptions = { indent: 2, lineWidth: -1, noRefs: true } as const;

type WorkflowsSectionProps = {
  namespace: string;
  notificationPreferences?: BrowserNotificationPreferences;
  onOpenPipelines?: () => void;
};

type OperationsTab = "runs" | "templates";

const textInputClass =
  "h-8 w-full rounded-lg border border-[rgb(var(--wb-color-border-subtle))] bg-[rgb(var(--wb-color-bg-surface))] px-2.5 text-[13px] text-[rgb(var(--wb-color-text-primary))] outline-none transition-colors hover:border-[rgb(var(--wb-color-border-strong))] focus-visible:border-[rgb(var(--wb-color-accent-primary))] focus-visible:ring-2 focus-visible:ring-[rgb(var(--wb-color-accent-primary)/0.2)]";

const phaseDotClass: Record<WorkflowPhase, string> = {
  Pending: "bg-[rgb(var(--wb-color-status-warning))]",
  Running: "bg-[rgb(var(--wb-color-status-info))]",
  Succeeded: "bg-[rgb(var(--wb-color-status-success))]",
  Failed: "bg-[rgb(var(--wb-color-status-error))]",
  Error: "bg-[rgb(var(--wb-color-status-error))]",
};

const formatRelativeTime = (value?: string) => {
  if (!value) {
    return "Unknown";
  }

  const parsed = new Date(value).getTime();
  if (!Number.isFinite(parsed)) {
    return "Unknown";
  }

  const deltaSeconds = Math.max(1, Math.round((Date.now() - parsed) / 1000));
  if (deltaSeconds < 60) {
    return `${deltaSeconds}s ago`;
  }

  const minutes = Math.round(deltaSeconds / 60);
  if (minutes < 60) {
    return `${minutes}m ago`;
  }

  const hours = Math.round(minutes / 60);
  if (hours < 24) {
    return `${hours}h ago`;
  }

  const days = Math.round(hours / 24);
  return `${days}d ago`;
};

const getStatusTone = (phase?: string): "default" | "success" | "warning" | "danger" | "info" => {
  if (phase === "Succeeded" || phase === "Enabled") {
    return "success";
  }
  if (phase === "Failed" || phase === "Error" || phase === "Disabled") {
    return "danger";
  }
  if (phase === "Running" || phase === "Submitted") {
    return "info";
  }
  if (phase === "Pending") {
    return "warning";
  }
  return "default";
};

const getArgoUiBase = () => `${import.meta.env.VITE_ARGO_UI_URL || ""}`.replace(/\/+$/, "");

const createArgoWorkflowHref = (workflow: Workflow) => {
  const base = getArgoUiBase();
  const path = `/workflows/${encodeURIComponent(workflow.metadata.namespace)}/${encodeURIComponent(workflow.metadata.name)}`;
  return base ? `${base}${path}` : path;
};

const createBlankTemplate = (namespace: string): WorkflowTemplateSummary => ({
  apiVersion: "argoproj.io/v1alpha1",
  kind: "WorkflowTemplate",
  metadata: {
    name: "new-template",
    namespace,
    annotations: {
      description: "End-user managed workflow template",
    },
  },
  spec: {
    entrypoint: "main",
    templates: [],
  },
});

const dedupeWorkflows = (items: Workflow[]) => {
  const seen = new Map<string, Workflow>();
  for (const item of items) {
    seen.set(`${item.metadata.namespace}/${item.metadata.name}`, item);
  }
  return Array.from(seen.values());
};

const workflowMatchesSearch = (workflow: Workflow, search: string) => {
  if (!search) {
    return true;
  }

  const haystack = [
    workflow.metadata.name,
    workflow.metadata.namespace,
    ...Object.entries(workflow.metadata.labels || {}).map(([key, value]) => `${key}=${value}`),
    ...Object.entries(workflow.metadata.annotations || {}).map(([key, value]) => `${key}=${value}`),
  ]
    .join(" ")
    .toLowerCase();

  return haystack.includes(search);
};

type RunNode = {
  type?: string;
  phase?: string;
  outputs?: { parameters?: Array<{ name: string; value?: string }> };
};

const runNodes = (workflow: Workflow) =>
  Object.values((workflow.status as { nodes?: Record<string, RunNode> } | undefined)?.nodes ?? {});

const isSuspended = (workflow: Workflow) =>
  workflow.spec?.suspend === true ||
  runNodes(workflow).some(node => node.type === "Suspend" && node.phase === "Running");

const getWorkflowOutputUri = (workflow: Workflow) => {
  const annotated = workflow.metadata.annotations?.["tiphys/output-uri"];
  if (annotated) {
    return annotated;
  }

  for (const node of runNodes(workflow)) {
    for (const parameter of node.outputs?.parameters || []) {
      if (parameter.name === "expected_output_uri" && parameter.value) {
        return parameter.value;
      }
    }
  }

  return undefined;
};

// The runtime may include the original YAML for display. It is not an Argo field.
const templateDocument = ({ yaml: _source, ...document }: WorkflowTemplateSummary) => document;

const parseTemplateYaml = (
  namespace: string,
  source: string,
  fallback: WorkflowTemplateSummary,
): WorkflowTemplateSummary => {
  const parsed = yaml.load(source) as Partial<WorkflowTemplateSummary> | undefined;
  if (typeof parsed?.metadata?.name !== "string" || !parsed.metadata.name.trim() ||
      !parsed.spec || typeof parsed.spec !== "object" || Array.isArray(parsed.spec) ||
      (parsed.kind && parsed.kind !== "WorkflowTemplate")) {
    throw new Error("Enter a WorkflowTemplate with a name and spec.");
  }
  return {
    apiVersion: parsed.apiVersion || "argoproj.io/v1alpha1",
    kind: "WorkflowTemplate",
    metadata: {
      ...parsed.metadata,
      resourceVersion: fallback.metadata.resourceVersion,
      namespace,
    },
    spec: parsed.spec,
  };
};

export function WorkflowsSection(props: WorkflowsSectionProps) {
  const runtime = getWorkflowRuntime();
  const canOpenNativeArgoUi =
    !!getArgoUiBase() && runtime.shell.permissions.canOpenNativeArgoUi !== false;
  const canManageWorkflowTemplates =
    runtime.shell.featureFlags.workflowTemplateManagement !== false &&
    (runtime.shell.permissions.canManageWorkflowTemplates ?? runtime.shell.permissions.canEditWorkflow);
  const canSubmit = runtime.shell.permissions.canSubmitWorkflow;

  const [activeTab, setActiveTab] = useState<OperationsTab>("runs");
  const section = useRef<HTMLDivElement>(null);
  const searchField = useRef<HTMLInputElement>(null);
  const inspectorTrigger = useRef<HTMLButtonElement | null>(null);
  const focusRequest = useRef<"inspector" | "list" | null>(null);
  const [searchInput, setSearchInput] = useState("");
  const [templateSearch, setTemplateSearch] = useState("");
  const [selectedPhases, setSelectedPhases] = useState<WorkflowPhase[]>([]);
  const [loadedWorkflows, setLoadedWorkflows] = useState<Workflow[]>([]);
  const [nextCursor, setNextCursor] = useState<string>();
  const loadedPages = useRef(1);
  const fetchingRuns = useRef(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const focusNextRun = useRef<number | null>(null);
  const [selectedWorkflowName, setSelectedWorkflowName] = useState<string | null>(null);
  const [workflowsLoading, setWorkflowsLoading] = useState(true);
  const [workflowsError, setWorkflowsError] = useState<string | null>(null);

  const [workflowTemplates, setWorkflowTemplates] = useState<WorkflowTemplateSummary[]>([]);
  const [templatesLoading, setTemplatesLoading] = useState(false);
  const [templatesError, setTemplatesError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingYaml, setEditingYaml] = useState(false);
  const [selectedTemplateName, setSelectedTemplateName] = useState<string | null>(null);
  const [templateDraft, setTemplateDraft] = useState<WorkflowTemplateSummary>(() =>
    createBlankTemplate(props.namespace),
  );
  const templateYaml = useMemo(() => yaml.dump(templateDraft, yamlOptions), [templateDraft]);

  const [confirmationDialog, setConfirmationDialog] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    tone?: "danger" | "warning" | "info";
    onConfirm: () => void | Promise<void>;
  } | null>(null);

  const previousWorkflowStatusRef = useRef<Record<string, string>>({});
  const normalizedSearch = useMemo(() => searchInput.trim().toLowerCase(), [searchInput]);
  const query = activeTab === "runs" ? searchInput : templateSearch;
  const setQuery = activeTab === "runs" ? setSearchInput : setTemplateSearch;
  const clearSearch = () => {
    setQuery("");
    searchField.current?.focus();
  };

  const inspect = (trigger: HTMLButtonElement | null) => {
    inspectorTrigger.current = trigger;
    focusRequest.current = "inspector";
  };

  const closeRun = () => {
    focusRequest.current = "list";
    setSelectedWorkflowName(null);
  };

  const openTemplate = (template?: WorkflowTemplateSummary) => {
    setSelectedTemplateName(template?.metadata.name ?? null);
    setTemplateDraft(template ? templateDocument(template) : createBlankTemplate(props.namespace));
    setEditingYaml(false);
    setActionError(null);
    setEditorOpen(true);
  };

  const closeTemplate = () => {
    focusRequest.current = "list";
    setSelectedTemplateName(null);
    setEditingYaml(false);
    setActionError(null);
    setEditorOpen(false);
  };

  const runsRequest = useRef(0);
  const loadRuns = useCallback(async (mode: "reset" | "refresh" | "more" = "reset", after?: string) => {
    const request = ++runsRequest.current;
    fetchingRuns.current = true;
    setWorkflowsLoading(mode === "reset");
    setLoadingMore(mode === "more");
    setWorkflowsError(null);
    try {
      const items: Workflow[] = [];
      let cursor = after;
      let pages = 0;
      // Poll the same pages so an older run stays open while its status changes.
      const minimumPages = mode === "refresh" ? loadedPages.current : 1;
      do {
        const page = await argoService.listWorkflowPage({
          namespace: props.namespace,
          limit: 50,
          phases: selectedPhases,
          cursor,
        } satisfies WorkflowListQuery);
        if (request !== runsRequest.current) return;
        items.push(...page.items);
        cursor = page.nextCursor === cursor ? undefined : page.nextCursor;
        pages += 1;
        if (pages >= minimumPages && (!normalizedSearch || pages >= 10 ||
          items.some((workflow) => workflowMatchesSearch(workflow, normalizedSearch)))) {
          break;
        }
      } while (cursor);
      loadedPages.current = mode === "more" ? loadedPages.current + pages : pages;
      setNextCursor(cursor);
      setLoadedWorkflows(previous => dedupeWorkflows(mode === "more" ? [...previous, ...items] : items));
    } catch (error) {
      if (request !== runsRequest.current) return;
      setWorkflowsError(error instanceof Error ? error.message : "Failed to load workflow runs.");
    } finally {
      if (request === runsRequest.current) {
        fetchingRuns.current = false;
        setWorkflowsLoading(false);
        setLoadingMore(false);
      }
    }
  }, [normalizedSearch, props.namespace, selectedPhases]);

  const templatesRequest = useRef(0);
  const loadTemplates = useCallback(async () => {
    const request = ++templatesRequest.current;
    setTemplatesLoading(true);
    setTemplatesError(null);
    try {
      const templates = await platformResourceService.listWorkflowTemplates(props.namespace);
      if (request === templatesRequest.current) setWorkflowTemplates(templates);
    } catch (error) {
      if (request !== templatesRequest.current) return;
      setWorkflowTemplates([]);
      setTemplatesError(error instanceof Error ? error.message : "Failed to load workflow templates.");
    } finally {
      if (request === templatesRequest.current) setTemplatesLoading(false);
    }
  }, [props.namespace]);

  useEffect(() => {
    if (activeTab === "templates") {
      void loadTemplates();
      return () => { ++templatesRequest.current; };
    }
  }, [activeTab, loadTemplates]);

  useEffect(() => {
    if (activeTab !== "runs") {
      return;
    }

    setNextCursor(undefined);
    setWorkflowsError(null);
    setWorkflowsLoading(true);
    setLoadingMore(false);
    const debounce = normalizedSearch ? window.setTimeout(() => void loadRuns(), 200) : undefined;
    if (!normalizedSearch) void loadRuns();
    const interval = window.setInterval(() => {
      if (!fetchingRuns.current) void loadRuns("refresh");
    }, 10000);

    return () => {
      ++runsRequest.current;
      window.clearTimeout(debounce);
      window.clearInterval(interval);
    };
  }, [activeTab, loadRuns, normalizedSearch]);

  const filteredWorkflows = useMemo(
    () => loadedWorkflows.filter((workflow) =>
      (!selectedPhases.length || (workflow.status?.phase && selectedPhases.includes(workflow.status.phase))) &&
      workflowMatchesSearch(workflow, normalizedSearch)),
    [loadedWorkflows, normalizedSearch, selectedPhases],
  );
  const selectedWorkflow = filteredWorkflows.find(workflow => workflow.metadata.name === selectedWorkflowName);
  const filteredTemplates = useMemo(() => {
    const search = templateSearch.trim().toLowerCase();
    return workflowTemplates.filter(({ metadata, spec }) =>
      !search || [metadata.name, spec.entrypoint || "main"].some(value => value.toLowerCase().includes(search)));
  }, [workflowTemplates, templateSearch]);
  const selectedTemplate = workflowTemplates.find(template => template.metadata.name === selectedTemplateName);
  const unsaved = useMemo(() =>
    editingYaml || !selectedTemplate || templateYaml !== yaml.dump(templateDocument(selectedTemplate), yamlOptions),
    [editingYaml, selectedTemplate, templateYaml],
  );
  const suspended = selectedWorkflow && isSuspended(selectedWorkflow);
  const activeRun = selectedWorkflow?.status?.phase === "Running" ||
    (suspended && selectedWorkflow?.status?.phase === "Pending");

  useEffect(() => {
    if (!props.notificationPreferences || runtime.shell.featureFlags.browserNotifications === false) {
      return;
    }

    for (const workflow of loadedWorkflows) {
      const key = `${workflow.metadata.namespace}/${workflow.metadata.name}`;
      const previous = previousWorkflowStatusRef.current[key];
      const next = workflow.status?.phase || "Unknown";
      if (
        previous &&
        previous !== next &&
        (next === "Succeeded" || next === "Failed" || next === "Error")
      ) {
        sendBrowserNotification(
          props.notificationPreferences,
          next === "Succeeded" ? "workflowSucceeded" : "workflowFailed",
          {
            title: next === "Succeeded" ? "Workflow completed" : "Workflow needs attention",
            body: `${workflow.metadata.name} is now ${next}.`,
            tag: `workflow:${key}:${next}`,
          },
        );
      }
      previousWorkflowStatusRef.current[key] = next;
    }
  }, [loadedWorkflows, props.notificationPreferences, runtime.shell.featureFlags.browserNotifications]);

  const inspectorOpen = activeTab === "runs" ? !!selectedWorkflow : editorOpen;
  useLayoutEffect(() => {
    if (focusRequest.current === "inspector" && inspectorOpen) {
      section.current?.querySelector<HTMLButtonElement>('aside button[aria-label="Close inspector"]')?.focus();
      focusRequest.current = null;
    } else if (focusRequest.current === "list" && !inspectorOpen) {
      const trigger = inspectorTrigger.current;
      (trigger?.isConnected && !trigger.disabled ? trigger : searchField.current)?.focus();
      focusRequest.current = null;
    }
  }, [inspectorOpen, selectedWorkflowName, selectedTemplateName, activeTab]);
  useLayoutEffect(() => {
    if (loadingMore || focusNextRun.current === null) return;
    const firstNewRun = section.current
      ?.querySelectorAll<HTMLButtonElement>(".wb-run-table tbody button")[focusNextRun.current];
    if (firstNewRun) firstNewRun.focus();
    else if (!nextCursor) searchField.current?.focus();
    focusNextRun.current = null;
  }, [loadingMore, nextCursor]);
  const openConfirmation = useCallback(
    (config: {
      title: string;
      message: string;
      confirmLabel: string;
      tone?: "danger" | "warning" | "info";
      onConfirm: () => void | Promise<void>;
    }) => {
      setConfirmationDialog(config);
    },
    [],
  );

  const performAction = async (action: () => Promise<void> | void) => {
    if (busy) return;
    setBusy(true);
    setActionError(null);
    setConfirmationDialog(null);
    try {
      await action();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Argo could not complete the request.");
    } finally {
      setBusy(false);
    }
  };

  const handleResubmitWorkflow = async (workflow: Workflow) => {
    const nextWorkflow = {
      ...workflow,
      metadata: {
        ...workflow.metadata,
        name: undefined,
        generateName: `${workflow.metadata.name}-`,
      },
      status: undefined,
    } as unknown as Workflow;

    await argoService.submitWorkflow(workflow.metadata.namespace, nextWorkflow);
    await loadRuns("refresh");
  };

  const handleTemplateYamlApply = async (nextYaml: string) => {
    const nextTemplate = parseTemplateYaml(props.namespace, nextYaml, templateDraft);
    if (selectedTemplateName && nextTemplate.metadata.name !== selectedTemplateName) {
      throw new Error("To use a different name, create a new template.");
    }
    setTemplateDraft(nextTemplate);
  };

  const handleTemplateSave = async () => {
    const saved = selectedTemplateName
      ? await platformResourceService.updateWorkflowTemplate(props.namespace, selectedTemplateName, templateDraft)
      : await platformResourceService.createWorkflowTemplate(props.namespace, templateDraft);
    openTemplate(saved);
    await loadTemplates();
  };

  const handleTemplateRun = (name: string) => performAction(async () => {
    const run = await platformResourceService.runWorkflowTemplate(props.namespace, name);
    setSearchInput("");
    setSelectedPhases([]);
    setLoadedWorkflows(previous => dedupeWorkflows([run, ...previous]));
    inspect(null);
    setSelectedWorkflowName(run.metadata.name);
    setActiveTab("runs");
  });

  const tabs = [
    { id: "runs" as const, label: "Runs", icon: <Activity size={13} /> },
    { id: "templates" as const, label: "Templates", icon: <FolderCog size={13} /> },
  ];

  return (
    <>
      <div
        ref={section}
        data-testid="workflows-section"
        className="wb-operations flex h-full min-h-0 min-w-0 flex-1 overflow-hidden bg-[rgb(var(--wb-color-bg-surface))]"
        onKeyDown={event => {
          if (event.key !== "Escape" || event.defaultPrevented || confirmationDialog || busy ||
            !(event.target instanceof Element && event.target.closest("aside"))) return;
          if (activeTab === "runs") closeRun();
          else if (!unsaved) closeTemplate();
          else return;
          event.stopPropagation();
        }}
      >
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="wb-operations-header flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-surface))] px-2 py-2 sm:px-4">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] border border-[rgb(var(--wb-node-blue-border))] bg-[rgb(var(--wb-node-blue-bg))] text-[rgb(var(--wb-node-blue-fg))]">
                  <Activity size={13} />
                </span>
                <h1 className="truncate text-[14px] font-semibold tracking-[-0.01em] text-[rgb(var(--wb-color-text-primary))]">
                  Workflows
                </h1>
              </div>
              <div className="inline-flex h-8 items-center rounded-[8px] border border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-surface-subtle))] p-0.5">
                {tabs.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={activeTab === tab.id}
                    onClick={() => startTransition(() => {
                      setActionError(null);
                      setActiveTab(tab.id);
                    })}
                    className={cn(
                      "inline-flex h-[26px] items-center gap-1.5 rounded-[6px] px-2.5 text-[12.5px] font-medium tracking-[-0.01em] transition-[background-color,color,box-shadow] duration-150",
                      activeTab === tab.id
                        ? "bg-[rgb(var(--wb-color-bg-surface))] text-[rgb(var(--wb-color-text-primary))] wb-shadow-control"
                        : "text-[rgb(var(--wb-color-text-secondary))] hover:text-[rgb(var(--wb-color-text-primary))]",
                    )}
                  >
                    {tab.icon}
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className={cn("flex min-w-0 items-center gap-2 max-sm:w-full", inspectorOpen && "wb-operations-behind-inspector")}>
              <div className="relative min-w-0 flex-1 sm:w-56 sm:flex-auto">
                <Search
                  size={13}
                  className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[rgb(var(--wb-color-text-muted))]"
                />
                <input
                  ref={searchField}
                  data-testid={activeTab === "runs" ? "workflows-search-input" : "templates-search-input"}
                  aria-label={`Search ${activeTab}`}
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    if (activeTab === "runs") setSelectedWorkflowName(null);
                  }}
                  onKeyDown={event => {
                    if (event.key === "Escape" && query) {
                      event.stopPropagation();
                      clearSearch();
                    }
                  }}
                  placeholder={`Search ${activeTab}…`}
                  className="h-7 w-full rounded-lg border border-[rgb(var(--wb-color-border-subtle))] bg-[rgb(var(--wb-color-bg-base))] py-0 pl-8 pr-7 text-[12.5px] text-[rgb(var(--wb-color-text-primary))] outline-none transition-colors placeholder:text-[rgb(var(--wb-color-text-muted))] hover:border-[rgb(var(--wb-color-border-strong))] focus-visible:border-[rgb(var(--wb-color-accent-primary))] focus-visible:bg-[rgb(var(--wb-color-bg-surface))] focus-visible:ring-2 focus-visible:ring-[rgb(var(--wb-color-accent-primary)/0.2)]"
                />
                {query ? (
                  <button
                    type="button"
                    aria-label={activeTab === "runs" ? "Clear run search" : "Clear template search"}
                    onClick={clearSearch}
                    className="absolute right-0.5 top-1/2 -translate-y-1/2 rounded p-1.5 text-[rgb(var(--wb-color-text-muted))] hover:text-[rgb(var(--wb-color-text-primary))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgb(var(--wb-color-accent-primary))]"
                  >
                    <X size={12} />
                  </button>
                ) : null}
              </div>
              {activeTab === "runs" ? (
                <Tooltip label="Refresh runs" side="bottom">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    aria-label="Refresh runs"
                    onClick={() => void loadRuns("refresh")}
                  >
                    <RefreshCcw size={13} />
                  </Button>
                </Tooltip>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={event => {
                    inspect(event.currentTarget);
                    openTemplate();
                  }}
                  disabled={!canManageWorkflowTemplates || busy || (editorOpen && !selectedTemplateName)}
                >
                  <Plus size={13} />
                  New template
                </Button>
              )}
            </div>
          </div>

          {actionError ? (
            <div role="alert" className="flex items-center justify-between gap-2 break-words bg-[rgb(var(--wb-color-status-error)/0.08)] px-4 py-2 text-[12.5px] text-[rgb(var(--wb-color-status-error))]">
              <span className="min-w-0">{actionError}</span>
              <Button variant="ghost" size="icon-sm" aria-label="Dismiss error" onClick={() => setActionError(null)}>
                <X size={14} />
              </Button>
            </div>
          ) : null}

          {activeTab === "runs" ? (
            <div className="flex min-h-0 flex-1 overflow-hidden">
              <div className={cn("flex min-h-0 min-w-0 flex-1 flex-col", selectedWorkflow && "wb-operations-behind-inspector")}>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-sidebar))] px-2 py-2 sm:px-4">
                  <div role="group" aria-label="Filter by status" className="flex flex-wrap items-center gap-1.5">
                    <span className="mr-1 inline-flex items-center gap-1.5 text-[12px] font-medium text-[rgb(var(--wb-color-text-muted))]">
                      <SlidersHorizontal size={12} />
                      Status
                      {selectedPhases.length > 0 ? (
                        <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-[5px] border border-[rgb(var(--wb-color-border-subtle))] bg-[rgb(var(--wb-color-bg-surface))] px-1 text-[10.5px] font-semibold tabular-nums text-[rgb(var(--wb-color-text-primary))]">
                          {selectedPhases.length}
                        </span>
                      ) : null}
                    </span>
                    {PHASE_OPTIONS.map((phase) => {
                      const active = selectedPhases.includes(phase);
                      return (
                        <button
                          key={phase}
                          type="button"
                          aria-pressed={active}
                          data-testid={`workflow-phase-filter-${phase}`}
                          onClick={() => {
                            setSelectedWorkflowName(null);
                            setSelectedPhases((previous) =>
                              previous.includes(phase)
                                ? previous.filter((value) => value !== phase)
                                : [...previous, phase],
                            );
                          }}
                          className={cn(
                            "inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-medium tracking-[-0.01em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgb(var(--wb-color-accent-primary))]",
                            active
                              ? "border-[rgb(var(--wb-node-blue-border))] bg-[rgb(var(--wb-node-blue-bg))] text-[rgb(var(--wb-node-blue-fg))]"
                              : "border-[rgb(var(--wb-color-border-subtle))] bg-[rgb(var(--wb-color-bg-surface))] text-[rgb(var(--wb-color-text-secondary))] hover:border-[rgb(var(--wb-color-border-strong))] hover:text-[rgb(var(--wb-color-text-primary))]",
                          )}
                        >
                          <span className={cn("h-1.5 w-1.5 rounded-full", phaseDotClass[phase])} />
                          {phase}
                        </button>
                      );
                    })}
                    {selectedPhases.length > 0 ? (
                      <button
                        type="button"
                        onClick={event => {
                          setSelectedPhases([]);
                          event.currentTarget.parentElement?.querySelector("button")?.focus();
                        }}
                        className="ml-0.5 inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[12px] font-medium text-[rgb(var(--wb-color-text-muted))] transition-colors hover:bg-[rgb(var(--wb-color-bg-surface-hover))] hover:text-[rgb(var(--wb-color-text-primary))]"
                      >
                        <X size={12} />
                        Clear
                      </button>
                    ) : null}
                  </div>
                  <div className="flex min-w-0 items-center gap-2 text-[12px] tabular-nums text-[rgb(var(--wb-color-text-muted))]">
                    <span role="status" className="shrink-0">
                      {filteredWorkflows.length} {filteredWorkflows.length === 1 ? "run" : "runs"}
                      {nextCursor && " loaded"}
                    </span>
                    <span className="h-3 w-px bg-[rgb(var(--wb-color-border-hairline))]" />
                    <span className="truncate font-mono text-[11.5px]" title={props.namespace}>{props.namespace}</span>
                  </div>
                </div>

                {workflowsError && (
                  <div className="max-h-32 overflow-auto p-3 [overflow-wrap:anywhere]">
                    <div
                      role="alert"
                      data-testid="workflow-error-banner"
                      className="rounded-lg border border-[rgb(var(--wb-color-status-error)/0.3)] bg-[rgb(var(--wb-color-status-error)/0.08)] px-3.5 py-2.5 text-[13px] text-[rgb(var(--wb-color-status-error))]"
                    >
                      {workflowsError}
                    </div>
                  </div>
                )}
                {workflowsLoading && !filteredWorkflows.length ? (
                  <div role="status" className="flex min-h-0 flex-1 items-center justify-center text-[13px] text-[rgb(var(--wb-color-text-muted))]">
                    Loading workflow runs…
                  </div>
                ) : workflowsError && !filteredWorkflows.length ? null : filteredWorkflows.length === 0 ? (
                  <div className="wb-operations-empty">
                    {normalizedSearch || selectedPhases.length > 0 ? (
                      <PlatformEmptyState
                        icon={<Activity size={20} />}
                        title={nextCursor ? "No matches in the loaded runs" : "No runs match these filters"}
                        body={nextCursor ? "Load more runs to search older results." :
                          `Clear your search or status filters to view workflow runs in ${props.namespace}.`}
                        action={
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              clearSearch();
                              setSelectedPhases([]);
                            }}
                          >
                            <X size={13} />
                            Clear filters
                          </Button>
                        }
                      />
                    ) : (
                      <PlatformEmptyState
                        icon={<Activity size={20} />}
                        title="No workflow runs yet"
                        body={`Run a workflow in Pipelines to follow its status and pod logs in ${props.namespace}.`}
                        action={
                          props.onOpenPipelines ? (
                            <Button type="button" size="sm" onClick={props.onOpenPipelines}>
                              <GitBranch size={13} />
                              Open Pipelines
                            </Button>
                          ) : undefined
                        }
                      />
                    )}
                  </div>
                ) : (
                  <div className="wb-operations-table custom-scrollbar min-h-0 flex-1 overflow-auto">
                    <Table className="wb-run-table table-fixed">
                      <TableHeader className="sticky top-0 z-10">
                        <TableRow className="h-9 hover:bg-transparent">
                          <TableHead>
                            <span className="inline-flex items-center gap-1.5">
                              <GitBranch size={12} className="text-[rgb(var(--wb-color-text-muted))]" />
                              Name
                            </span>
                          </TableHead>
                          <TableHead>
                            <span className="inline-flex items-center gap-1.5">
                              <Tag size={12} className="text-[rgb(var(--wb-color-text-muted))]" />
                              Status
                            </span>
                          </TableHead>
                          <TableHead>
                            <span className="inline-flex items-center gap-1.5">
                              <Layers size={12} className="text-[rgb(var(--wb-color-text-muted))]" />
                              Namespace
                            </span>
                          </TableHead>
                          <TableHead>
                            <span className="inline-flex items-center gap-1.5">
                              <Clock size={12} className="text-[rgb(var(--wb-color-text-muted))]" />
                              Created
                            </span>
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredWorkflows.map((workflow) => (
                          <TableRow
                            key={workflow.metadata.uid || workflow.metadata.name}
                            data-testid={`workflow-row-${workflow.metadata.name}`}
                            data-state={
                              selectedWorkflowName === workflow.metadata.name ? "selected" : undefined
                            }
                            className="cursor-pointer"
                            onClick={event => {
                              if (workflow.metadata.name === selectedWorkflowName) return;
                              inspect(event.currentTarget.querySelector("button"));
                              setSelectedWorkflowName(workflow.metadata.name);
                            }}
                          >
                            <TableCell className="font-medium">
                              <button
                                type="button"
                                aria-label={`Inspect workflow ${workflow.metadata.name}`}
                                aria-pressed={selectedWorkflowName === workflow.metadata.name}
                                className="max-w-full whitespace-normal rounded-sm border-b border-[rgb(var(--wb-color-border-hairline))] pb-px text-left font-medium text-[rgb(var(--wb-color-text-primary))] outline-offset-4 transition-colors [overflow-wrap:anywhere] hover:border-[rgb(var(--wb-color-border-strong))] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[rgb(var(--wb-color-accent-primary))]"
                              >
                                {workflow.metadata.name}
                              </button>
                              <span className="wb-operation-summary text-[11.5px] font-normal tabular-nums text-[rgb(var(--wb-color-text-muted))]">
                                {formatRelativeTime(workflow.metadata.creationTimestamp)}
                              </span>
                            </TableCell>
                            <TableCell>
                              <PlatformStatusBadge dot tone={getStatusTone(workflow.status?.phase)}>
                                {workflow.status?.simulated ? "Preview only" : workflow.status?.phase || "Unknown"}
                              </PlatformStatusBadge>
                            </TableCell>
                            <TableCell className="whitespace-normal [overflow-wrap:anywhere]">
                              <span className="inline-flex items-center rounded-[6px] border border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-base))] px-1.5 py-0.5 font-mono text-[11.5px] text-[rgb(var(--wb-color-text-secondary))]">
                                {workflow.metadata.namespace}
                              </span>
                            </TableCell>
                            <TableCell className="tabular-nums text-[rgb(var(--wb-color-text-secondary))]">
                              {formatRelativeTime(workflow.metadata.creationTimestamp)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
                {nextCursor && (
                  <div className="flex shrink-0 justify-center border-t border-[rgb(var(--wb-color-border-hairline))] p-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-disabled={loadingMore}
                      onBlur={() => { focusNextRun.current = null; }}
                      onClick={() => {
                        if (loadingMore) return;
                        focusNextRun.current = filteredWorkflows.length;
                        void loadRuns("more", nextCursor);
                      }}
                    >
                      {loadingMore ? "Loading runs…" : "Load more runs"}
                    </Button>
                  </div>
                )}
              </div>

              {selectedWorkflow ? (
                <PlatformInspectorFrame
                  tabs={[{ id: "overview", label: "Run detail", icon: <Activity size={13} /> }]}
                  activeTab="overview"
                  onTabChange={() => undefined}
                  onClose={closeRun}
                  className="wb-run-inspector"
                  width="min(100%, 28rem)"
                >
                  <RunDetailsPanel
                    title={selectedWorkflow.status?.simulated ? "Local preview" : "Workflow run"}
                    workflowName={selectedWorkflow.metadata.name}
                    namespace={selectedWorkflow.metadata.namespace}
                    status={selectedWorkflow.status?.simulated ? "Preview only" : selectedWorkflow.status?.phase}
                    startedAt={
                      selectedWorkflow.status?.startedAt ||
                      selectedWorkflow.metadata.creationTimestamp
                    }
                    updatedAt={
                      selectedWorkflow.status?.finishedAt ||
                      selectedWorkflow.metadata.creationTimestamp
                    }
                    outputUri={getWorkflowOutputUri(selectedWorkflow)}
                    canViewLogs={runtime.shell.permissions.canViewLogs}
                    actions={
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          disabled={!canSubmit || busy}
                          onClick={() => void performAction(() => handleResubmitWorkflow(selectedWorkflow))}
                        >
                          <Play size={12} fill="currentColor" />
                          Resubmit
                        </Button>
                        {activeRun ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={!canSubmit || busy}
                            onClick={() => void performAction(async () => {
                              const { namespace, name } = selectedWorkflow.metadata;
                              const changed = suspended
                                ? await runtime.clients.workflows.resumeWorkflow(namespace, name)
                                : await runtime.clients.workflows.suspendWorkflow(namespace, name);
                              if (!changed) throw new Error(`Argo could not ${suspended ? "resume" : "suspend"} ${name}.`);
                              await loadRuns("refresh");
                            })}
                          >
                            {suspended ? "Resume" : "Suspend"}
                          </Button>
                        ) : null}
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={!canSubmit || busy}
                          onClick={() =>
                            openConfirmation({
                              title: "Delete workflow run?",
                              message: `This permanently removes ${selectedWorkflow.metadata.name} from namespace ${selectedWorkflow.metadata.namespace}.`,
                              confirmLabel: "Delete run",
                              tone: "danger",
                              onConfirm: async () => {
                                const { namespace, name } = selectedWorkflow.metadata;
                                if (!await runtime.clients.workflows.deleteWorkflow(namespace, name)) {
                                  throw new Error(`Argo could not delete ${name}.`);
                                }
                                inspectorTrigger.current = null;
                                closeRun();
                                await loadRuns("refresh");
                              },
                            })
                          }
                          className="text-[rgb(var(--wb-color-status-error))] hover:border-[rgb(var(--wb-color-status-error)/0.45)] hover:bg-[rgb(var(--wb-color-status-error)/0.06)] hover:text-[rgb(var(--wb-color-status-error))]"
                        >
                          <Trash2 size={12} />
                          Delete
                        </Button>
                        {canOpenNativeArgoUi ? (
                          <a
                            data-testid="workflow-inspector-link"
                            href={createArgoWorkflowHref(selectedWorkflow)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex h-7 items-center gap-1 rounded-lg border border-[rgb(var(--wb-color-border-subtle))] bg-[rgb(var(--wb-color-bg-surface))] px-2.5 text-xs font-medium text-[rgb(var(--wb-color-text-primary))] wb-shadow-control transition-colors hover:border-[rgb(var(--wb-color-border-strong))]"
                          >
                            Open in Argo
                            <ArrowUpRight size={12} />
                          </a>
                        ) : null}
                      </div>
                    }
                  />
                </PlatformInspectorFrame>
              ) : null}
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 overflow-hidden">
              <div className={cn("flex min-h-0 min-w-0 flex-1 flex-col", editorOpen && "wb-operations-behind-inspector")}>
                {templatesLoading ? (
                  <div className="flex min-h-0 flex-1 items-center justify-center text-[13px] text-[rgb(var(--wb-color-text-muted))]">
                    Loading templates…
                  </div>
                ) : templatesError ? (
                  <div role="alert" className="min-h-0 overflow-auto p-4 text-[13px] text-[rgb(var(--wb-color-status-error))] [overflow-wrap:anywhere]">
                    <p>{templatesError}</p>
                    <Button type="button" className="mt-2" variant="outline" size="sm" onClick={() => void loadTemplates()}>
                      <RefreshCcw size={13} /> Retry
                    </Button>
                  </div>
                ) : workflowTemplates.length === 0 ? (
                  <div className="wb-operations-empty">
                    <PlatformEmptyState
                      icon={<FolderCog size={20} />}
                      title="No workflow templates yet"
                      body={canManageWorkflowTemplates
                        ? "Publish a workflow in Pipelines or select New template to enter YAML."
                        : "This namespace has no published templates."}
                      action={
                        props.onOpenPipelines ? (
                          <Button type="button" size="sm" variant="outline" onClick={props.onOpenPipelines}>
                            <GitBranch size={13} />
                            Open Pipelines
                          </Button>
                        ) : undefined
                      }
                    />
                  </div>
                ) : filteredTemplates.length === 0 ? (
                  <div className="wb-operations-empty">
                    <PlatformEmptyState
                      icon={<FolderCog size={20} />}
                      title="No templates match your search"
                      body="Search by template name or entrypoint."
                      action={<Button type="button" size="sm" variant="outline" onClick={clearSearch}>Clear search</Button>}
                    />
                  </div>
                ) : (
                  <div className="wb-operations-table custom-scrollbar min-h-0 flex-1 overflow-auto">
                    <Table className="wb-template-table table-fixed">
                      <TableHeader className="sticky top-0 z-10">
                        <TableRow className="h-9 hover:bg-transparent">
                          <TableHead>
                            <span className="inline-flex items-center gap-1.5">
                              <FolderCog size={12} className="text-[rgb(var(--wb-color-text-muted))]" />
                              Name
                            </span>
                          </TableHead>
                          <TableHead>Entrypoint</TableHead>
                          <TableHead className="w-28">Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredTemplates.map((template) => (
                          <TableRow
                            key={template.metadata.name}
                            data-state={
                              selectedTemplateName === template.metadata.name ? "selected" : undefined
                            }
                            className="cursor-pointer"
                            onClick={event => {
                              if (!busy && template.metadata.name !== selectedTemplateName) {
                                inspect(event.currentTarget.querySelector("button"));
                                openTemplate(template);
                              }
                            }}
                          >
                            <TableCell className="font-medium">
                              <button
                                type="button"
                                aria-label={`Select template ${template.metadata.name}`}
                                aria-pressed={selectedTemplateName === template.metadata.name}
                                className="max-w-full whitespace-normal rounded-sm border-b border-[rgb(var(--wb-color-border-hairline))] pb-px text-left font-medium text-[rgb(var(--wb-color-text-primary))] outline-offset-4 transition-colors [overflow-wrap:anywhere] hover:border-[rgb(var(--wb-color-border-strong))] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[rgb(var(--wb-color-accent-primary))]"
                                disabled={busy}
                              >
                                {template.metadata.name}
                              </button>
                              <span className="wb-operation-summary whitespace-normal font-mono text-[11.5px] font-normal text-[rgb(var(--wb-color-text-muted))] [overflow-wrap:anywhere]">
                                {template.spec.entrypoint || "main"}
                              </span>
                            </TableCell>
                            <TableCell className="whitespace-normal [overflow-wrap:anywhere]">
                              <span className="inline-flex items-center rounded-[6px] border border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-base))] px-1.5 py-0.5 font-mono text-[11.5px] text-[rgb(var(--wb-color-text-secondary))]">
                                {template.spec.entrypoint || "main"}
                              </span>
                            </TableCell>
                            <TableCell>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                disabled={!canSubmit || busy || (template.metadata.name === selectedTemplateName && unsaved)}
                                className="h-7 px-2"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  void handleTemplateRun(template.metadata.name);
                                }}
                              >
                                <Play size={12} fill="currentColor" />
                                Run
                              </Button>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </div>

              {editorOpen ? (
                <PlatformInspectorFrame
                  tabs={[{ id: "edit", label: !canManageWorkflowTemplates ? "View template" : selectedTemplateName ? "Edit template" : "New template", icon: <FolderCog size={13} /> }]}
                  activeTab="edit"
                  onTabChange={() => undefined}
                  onClose={closeTemplate}
                  className="wb-template-inspector"
                  width="min(100%, 32rem)"
                >
                  <div className="custom-scrollbar flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto p-4">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <label className="space-y-1.5">
                        <span className="block text-[12px] font-medium tracking-[-0.01em] text-[rgb(var(--wb-color-text-secondary))]">
                          Name
                        </span>
                        <input
                          readOnly={!!selectedTemplateName || editingYaml || busy || !canManageWorkflowTemplates}
                          value={templateDraft.metadata.name}
                          onChange={(event) =>
                            setTemplateDraft({
                              ...templateDraft,
                              metadata: { ...templateDraft.metadata, name: event.target.value },
                            })
                          }
                          className={textInputClass}
                        />
                      </label>
                      <label className="space-y-1.5">
                        <span className="block text-[12px] font-medium tracking-[-0.01em] text-[rgb(var(--wb-color-text-secondary))]">
                          Entrypoint
                        </span>
                        <input
                          readOnly={editingYaml || busy || !canManageWorkflowTemplates}
                          value={templateDraft.spec.entrypoint ?? ""}
                          onChange={(event) =>
                            setTemplateDraft({
                              ...templateDraft,
                              spec: { ...templateDraft.spec, entrypoint: event.target.value },
                            })
                          }
                          className={textInputClass}
                        />
                      </label>
                    </div>
                    <div className="min-h-[22rem] flex-1 overflow-hidden rounded-xl border border-[rgb(var(--wb-color-border-subtle))]">
                      <YamlDocumentEditor
                        expandable
                        title="Template YAML"
                        value={templateYaml}
                        path={yamlModelPaths.workflowTemplate}
                        documentId={`${props.namespace}/${selectedTemplateName || ":new-template"}`}
                        schemaLabel="Official Argo schema"
                        helpText="Autocomplete and validation use the official Argo Workflow JSON schema."
                        applyLabel="Apply to form"
                        applySuccessMessage="Template YAML was applied to the form fields."
                        downloadFileName={`${templateDraft.metadata.name || "workflow-template"}.yaml`}
                        onApply={handleTemplateYamlApply}
                        onEditingChange={setEditingYaml}
                        readOnly={!canManageWorkflowTemplates || busy}
                        compact
                      />
                    </div>
                    <div className="flex flex-wrap gap-2 border-t border-[rgb(var(--wb-color-border-hairline))] pt-3">
                      {canManageWorkflowTemplates ? (
                        <Button type="button" size="sm" onClick={() => void performAction(handleTemplateSave)}
                          disabled={busy || editingYaml || !templateDraft.metadata.name.trim()}>
                          <Save size={13} />
                          {selectedTemplateName ? "Save" : "Create"}
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => selectedTemplateName && void handleTemplateRun(selectedTemplateName)}
                        disabled={!canSubmit || busy || unsaved}
                        title={unsaved ? "Save the template before running it." : undefined}
                      >
                        <Play size={12} fill="currentColor" />
                        Run
                      </Button>
                      {selectedTemplate && canManageWorkflowTemplates ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          className="text-[rgb(var(--wb-color-status-error))] hover:border-[rgb(var(--wb-color-status-error)/0.45)] hover:bg-[rgb(var(--wb-color-status-error)/0.06)] hover:text-[rgb(var(--wb-color-status-error))]"
                          onClick={() =>
                            openConfirmation({
                              title: "Delete workflow template?",
                              message: `This removes ${selectedTemplate.metadata.name} from namespace ${props.namespace}.`,
                              confirmLabel: "Delete template",
                              tone: "danger",
                              onConfirm: async () => {
                                if (!await platformResourceService.deleteWorkflowTemplate(props.namespace, selectedTemplate.metadata.name)) {
                                  throw new Error(`Argo could not delete ${selectedTemplate.metadata.name}.`);
                                }
                                closeTemplate();
                                await loadTemplates();
                              },
                            })
                          }
                        >
                          <Trash2 size={12} />
                          Delete
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </PlatformInspectorFrame>
              ) : null}
            </div>
          )}
        </div>
      </div>

      <ConfirmationDialog
        open={Boolean(confirmationDialog)}
        title={confirmationDialog?.title || ""}
        message={confirmationDialog?.message || ""}
        confirmLabel={confirmationDialog?.confirmLabel}
        tone={confirmationDialog?.tone}
        onClose={() => setConfirmationDialog(null)}
        onConfirm={() => confirmationDialog && void performAction(confirmationDialog.onConfirm)}
      />
    </>
  );
}
