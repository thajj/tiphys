import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  defaultFeatureFlags,
  defaultPermissions,
  type WorkflowBuilderProps,
} from "@tiphys/platform-sdk";
import { PlatformThemeProvider } from "@tiphys/ui-platform";
import { SimulationEngine, parseYamlToWorkflow, type FlowNodeData, type Workflow, type WorkflowSession } from "@tiphys/workflow-domain";
import {
  sampleSessions,
  sampleWorkflowRuns,
} from "./testing/fixtures";
import {
  type AiApiClient,
  type DraftsApiClient,
  initializeWorkflowRuntime,
  getWorkflowRuntime,
  createFetchDraftsClient,
  type WorkflowTemplatesApiClient,
  type WorkflowsApiClient,
} from "./platform/runtime";
import { WorkflowBuilderApp, WorkflowBuilderPreviewApp } from "./WorkflowBuilderApp";
import { draftMirrorStorage } from "./platform/storage";
import { createStarterWorkflow } from "./workflows/starterWorkflow";

function createShell(overrides: Partial<WorkflowBuilderProps> = {}): WorkflowBuilderProps {
  return {
    basePath: "/",
    workspaceId: "test-workspace",
    projectId: "workflow-builder",
    namespaceScope: "ml-platform",
    featureFlags: defaultFeatureFlags,
    permissions: defaultPermissions,
    eventBus: {
      emit: vi.fn(),
    },
    telemetry: {
      track: vi.fn(),
    },
    ...overrides,
  };
}

function initializeTestRuntime(
  shell: WorkflowBuilderProps,
  workflowOverrides: Partial<WorkflowsApiClient> = {},
  draftsOverrides: Partial<DraftsApiClient> = {},
) {
  const workflows: WorkflowsApiClient = {
    async listWorkflowPage() {
      return { items: sampleWorkflowRuns };
    },
    async listWorkflows() {
      return sampleWorkflowRuns;
    },
    async listWorkflowTemplates() {
      return [];
    },
    async submitWorkflow(_namespace, workflow) {
      return workflow;
    },
    async getWorkflow() {
      return undefined;
    },
    async suspendWorkflow() {
      return true;
    },
    async resumeWorkflow() {
      return true;
    },
    async deleteWorkflow() {
      return true;
    },
    async getWorkflowLogs() {
      return "logs";
    },
    async streamWorkflowLogs() {
      throw new Error("stream unavailable");
    },
    ...workflowOverrides,
  };

  const workflowTemplates: WorkflowTemplatesApiClient = {
    async list() {
      return [];
    },
    async get() {
      return undefined;
    },
    async create(_namespace, template) {
      return template;
    },
    async update(_namespace, _name, template) {
      return template;
    },
    async delete() {
      return true;
    },
    async run(_namespace, name) {
      return {
        metadata: { name: `${name}-run`, namespace: shell.namespaceScope },
        spec: { entrypoint: "main", templates: [] },
        status: { phase: "Running" },
      };
    },
  };

  const ai: AiApiClient = {
    async generateWorkflow() {
      return "apiVersion: argoproj.io/v1alpha1";
    },
    async editNode(currentData) {
      return currentData;
    },
    async analyzeWorkflow() {
      return "Analysis complete";
    },
  };

  const drafts: DraftsApiClient = {
    async loadDraft() {
      return {
        sessions: structuredClone(sampleSessions),
        activeSessionId: sampleSessions[0].id,
        savedAt: Date.now(),
      };
    },
    async saveDraft(_workspaceId, _projectId, draft) {
      return draft;
    },
    ...draftsOverrides,
  };

  initializeWorkflowRuntime({
    shell,
    clients: {
      workflows,
      workflowTemplates,
      ai,
      drafts,
    },
  });
}

describe("WorkflowBuilder shell alignment", () => {
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    try {
      localStorage.clear();
    } catch { /* localStorage may be mocked to throw in storage-blocked tests */ }
  });

  it("recovers a draft reloaded during the autosave delay and saves the recovered change", async () => {
    const shell = createShell();
    const server = { sessions: sampleSessions, activeSessionId: sampleSessions[0].id, savedAt: 100 };
    const saveDraft = vi.fn<DraftsApiClient["saveDraft"]>(async (_workspace, _project, draft) => draft);
    initializeTestRuntime(shell, {}, { loadDraft: async () => structuredClone(server), saveDraft });
    const editor = <PlatformThemeProvider><WorkflowBuilderApp shell={shell} /></PlatformThemeProvider>;
    const first = render(editor);
    fireEvent.click(await screen.findByText("Extract Data"));
    const name = await screen.findByDisplayValue("Extract Data");
    vi.useFakeTimers();
    fireEvent.change(name, { target: { value: "Pending edit" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(599); });
    first.unmount();
    expect(saveDraft).not.toHaveBeenCalled();

    await act(async () => { render(editor); });
    expect(screen.getByText("Pending edit")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    expect(saveDraft).toHaveBeenCalledOnce();
    const saved = saveDraft.mock.calls[0][2];
    expect(saved.sessions[0].nodes[0].data.label).toBe("Pending edit");
    expect(draftMirrorStorage.load().baseSavedAt).toBe(saved.savedAt);
  });

  it("keeps the last server baseline when the client falls back to an unacknowledged browser backup", async () => {
    const shell = createShell();
    const backup = { sessions: structuredClone(sampleSessions), activeSessionId: sampleSessions[0].id, savedAt: 300 };
    backup.sessions[0].nodes[0].data.label = "Offline edit";
    initializeTestRuntime(shell, {}, { loadDraft: async () => structuredClone(backup) });
    draftMirrorStorage.save(backup, 100);
    render(<PlatformThemeProvider><WorkflowBuilderApp shell={shell} /></PlatformThemeProvider>);
    await screen.findByText("Offline edit");
    expect(draftMirrorStorage.load().baseSavedAt).toBe(100);
  });

  it("restores the previous browser mirror when loading the saved draft fails", async () => {
    const shell = createShell();
    initializeTestRuntime(shell, {}, { loadDraft: async () => { throw new Error("Offline"); } });
    const scope = shell.workspaceId + ":" + shell.projectId;
    localStorage.setItem("flowgo-sessions-v2:" + scope, JSON.stringify(sampleSessions));
    localStorage.setItem("flowgo-active-id-v2:" + scope, sampleSessions[0].id);
    render(<PlatformThemeProvider><WorkflowBuilderApp shell={shell} /></PlatformThemeProvider>);
    expect(await screen.findByText("Extract Data")).toBeTruthy();
    expect(draftMirrorStorage.load().savedAt).toBeGreaterThan(0);
  });

  it.each(["Open local copies", "Cancel"])("waits before saving conflicting changes when choosing %s", async choice => {
    const shell = createShell();
    const server = { sessions: [sampleSessions[0]], activeSessionId: sampleSessions[0].id, savedAt: 200 };
    const local = structuredClone(server);
    local.sessions[0].nodes[0].data.label = "Local edit";
    local.savedAt = 300;
    const saveDraft = vi.fn<DraftsApiClient["saveDraft"]>(async (_workspace, _project, draft) => draft);
    initializeTestRuntime(shell, {}, { loadDraft: async () => server, saveDraft });
    draftMirrorStorage.save(local, 100);
    render(<PlatformThemeProvider><WorkflowBuilderApp shell={shell} /></PlatformThemeProvider>);
    const button = await screen.findByRole("button", { name: choice });
    vi.useFakeTimers();
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(saveDraft).not.toHaveBeenCalled();
    expect(draftMirrorStorage.load().savedAt).toBe(300);

    fireEvent.click(button);
    expect(screen.queryByRole("dialog")).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    const restored = draftMirrorStorage.load();
    if (choice === "Cancel") {
      expect(saveDraft).not.toHaveBeenCalled();
      expect(restored.sessions).toEqual(server.sessions);
      fireEvent.click(screen.getByTitle("Duplicate"));
      await act(async () => { await vi.advanceTimersByTimeAsync(600); });
      expect(saveDraft).toHaveBeenCalledOnce();
    } else {
      expect(saveDraft).toHaveBeenCalledOnce();
      expect(restored.sessions.map(session => session.nodes[0].data.label)).toEqual(["Extract Data", "Local edit"]);
      expect(restored.sessions[0].id).not.toBe(restored.sessions[1].id);
      expect(restored.activeSessionId).toBe(restored.sessions[1].id);
    }
  });

  it("orders slow autosaves and only marks the latest edit as saved", async () => {
    const onDirtyStateChange = vi.fn();
    const shell = createShell({ onDirtyStateChange });
    const completions: Array<() => void> = [];
    const saveDraft = vi.fn((_workspaceId, _projectId, draft) => new Promise<typeof draft>(resolve => { completions.push(() => resolve(draft)); }));
    initializeTestRuntime(shell, {}, { saveDraft });
    render(<PlatformThemeProvider><WorkflowBuilderApp shell={shell} /></PlatformThemeProvider>);
    fireEvent.click(await screen.findByText("Extract Data"));
    const stepName = await screen.findByDisplayValue("Extract Data");
    vi.useFakeTimers();
    fireEvent.change(stepName, { target: { value: "First edit" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    expect(saveDraft).toHaveBeenCalledOnce();

    fireEvent.change(stepName, { target: { value: "Latest edit" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    expect(saveDraft).toHaveBeenCalledOnce();
    await act(async () => completions[0]());

    expect(onDirtyStateChange).not.toHaveBeenCalledWith(false);
    expect(saveDraft).toHaveBeenCalledTimes(2);
    expect(saveDraft.mock.calls[1][2].sessions[0].nodes[0].data.label).toBe("Latest edit");
    expect(draftMirrorStorage.load().baseSavedAt).toBe(saveDraft.mock.calls[0][2].savedAt);
    expect(draftMirrorStorage.load().savedAt).toBe(saveDraft.mock.calls[1][2].savedAt);
    await act(async () => completions[1]());
    expect(onDirtyStateChange).toHaveBeenLastCalledWith(false);
  });

  it("does not promise a backup when browser storage and the server both reject a draft", async () => {
    const onDirtyStateChange = vi.fn();
    const shell = createShell({ onDirtyStateChange });
    initializeTestRuntime(shell, {}, { saveDraft: createFetchDraftsClient(shell).saveDraft });
    render(<PlatformThemeProvider><WorkflowBuilderApp shell={shell} /></PlatformThemeProvider>);
    fireEvent.click(await screen.findByText("Extract Data"));
    const stepName = await screen.findByDisplayValue("Extract Data");
    localStorage.clear();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("Storage full", "QuotaExceededError"); });
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));
    vi.useFakeTimers();
    fireEvent.change(stepName, { target: { value: "Unsaved change" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });

    expect(screen.getByText("Draft could not be saved to the server. Keep this tab open and retry when connected.")).toBeTruthy();
    expect(screen.queryByText(/browser backup is retained/i)).toBeNull();
    expect(localStorage.length).toBe(0);
    expect(onDirtyStateChange).not.toHaveBeenCalledWith(false);
    expect(shell.telemetry.track).toHaveBeenCalledWith("drafts.local.save_failed");
  });

  it.each(["New Workflow", "Duplicate"])("preserves current canvas edits when using %s", async (action) => {
    const shell = createShell();
    initializeTestRuntime(shell);
    render(<PlatformThemeProvider><WorkflowBuilderApp shell={shell} /></PlatformThemeProvider>);

    fireEvent.click(await screen.findByText("Extract Data"));
    fireEvent.change(await screen.findByDisplayValue("Extract Data"), { target: { value: "Updated extraction" } });
    fireEvent.click(screen.getByTitle(action));

    if (action === "Duplicate") {
      expect(await screen.findByText("Updated extraction", { selector: ".react-flow__node h3" })).toBeTruthy();
    }
    fireEvent.click(screen.getByRole("tab", { name: "Training Pipeline" }));
    expect(await screen.findByText("Updated extraction", { selector: ".react-flow__node h3" })).toBeTruthy();
  });

  it("labels the development fallback without sending a cluster submission event", async () => {
    const emit = vi.fn();
    const shell = createShell({ eventBus: { emit } });
    initializeTestRuntime(shell, {
      async submitWorkflow(_namespace, workflow) {
        return { ...workflow, status: { phase: "Running", simulated: true } };
      },
    });
    render(<PlatformThemeProvider><WorkflowBuilderApp shell={shell} /></PlatformThemeProvider>);
    await screen.findByText("Extract Data");
    fireEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(await screen.findByText("Preview only")).toBeTruthy();
    expect(screen.getByRole("log").textContent).toContain("No cluster run was confirmed.");
    expect(emit).not.toHaveBeenCalledWith(expect.objectContaining({ type: "workflow.submitted" }));
  });

  it("submits directly to Argo without reporting a simulated success", async () => {
    const shell = createShell();
    const simulate = vi.spyOn(SimulationEngine, "simulateNode");
    const submitWorkflow = vi.fn(async (_namespace, workflow) => ({ ...workflow, metadata: { ...workflow.metadata, name: "model-training-live-123" } }));
    initializeTestRuntime(shell, { submitWorkflow });
    render(<PlatformThemeProvider><WorkflowBuilderApp shell={shell} /></PlatformThemeProvider>);

    await screen.findByText("Extract Data", { selector: ".react-flow__node h3" });
    fireEvent.click(screen.getByRole("button", { name: "Run" }));

    await waitFor(() => expect(submitWorkflow).toHaveBeenCalledOnce());
    expect(simulate).not.toHaveBeenCalled();
    expect((await screen.findAllByText("Submitted")).length).toBeGreaterThan(0);
    expect(screen.getByText(/model-training-live-123/)).toBeTruthy();
    expect(screen.queryByText("Succeeded")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "View runs" }));
    expect(shell.eventBus.emit).toHaveBeenCalledWith({ type: "navigation.requested", to: "workflows", source: "workspace" });
  });

  it("submits an imported workflow with visual edits patched into the original manifest", async () => {
    const parsed = parseYamlToWorkflow(`
apiVersion: argoproj.io/v1alpha1
kind: Workflow
metadata: { generateName: imported-, namespace: ml-platform }
spec:
  entrypoint: main
  onExit: cleanup
  templates:
    - name: main
      dag:
        tasks:
          - { name: build, template: build, continueOn: { failed: true } }
    - name: build
      podSpecPatch: '{"terminationGracePeriodSeconds": 5}'
      sidecars: [{ name: proxy, image: envoyproxy/envoy:v1.30 }]
      container: { image: example/build:1.0, command: [make, all] }
    - name: cleanup
      container: { image: busybox }
`)!;
    const session: WorkflowSession = JSON.parse(JSON.stringify({
      id: "imported-session", name: "imported", updatedAt: Date.now(), ...parsed,
    }));
    const shell = createShell();
    const submitWorkflow = vi.fn(async (_namespace, workflow) => ({ ...workflow, metadata: { ...workflow.metadata, name: "imported-1" } }));
    const saveDraft = vi.fn(async (_workspaceId, _projectId, draft) => draft);
    initializeTestRuntime(shell, { submitWorkflow }, {
      saveDraft,
      loadDraft: async () => ({ sessions: [session], activeSessionId: session.id, savedAt: Date.now() }),
    });
    render(<PlatformThemeProvider><WorkflowBuilderApp shell={shell} /></PlatformThemeProvider>);

    fireEvent.click(await screen.findByText("build"));
    fireEvent.change(await screen.findByDisplayValue("example/build:1.0"), { target: { value: "example/build:2.0" } });
    fireEvent.click(screen.getByRole("button", { name: "Run" }));

    await waitFor(() => expect(submitWorkflow).toHaveBeenCalledOnce());
    const manifest = submitWorkflow.mock.calls[0][1];
    expect(manifest.spec.onExit).toBe("cleanup");
    expect(manifest.spec.templates[0].dag.tasks[0]).toEqual({ name: "build", template: "build", continueOn: { failed: true } });
    expect(manifest.spec.templates[1]).toEqual({
      name: "build",
      podSpecPatch: '{"terminationGracePeriodSeconds": 5}',
      sidecars: [{ name: "proxy", image: "envoyproxy/envoy:v1.30" }],
      container: { image: "example/build:2.0", command: ["make", "all"] },
    });
    expect(manifest.spec.templates[2]).toEqual({ name: "cleanup", container: { image: "busybox" } });
    await waitFor(() => expect(saveDraft).toHaveBeenCalled());
    expect(saveDraft.mock.lastCall![2].sessions[0].spec.editorSource.document).toEqual(session.spec.editorSource!.document);
  });

  it.each(["empty canvas", "replace current"] as const)("runs a dropped WorkflowTemplate with its full spec (%s)", async mode => {
    const rawTemplate = {
      apiVersion: "argoproj.io/v1alpha1",
      kind: "WorkflowTemplate",
      metadata: { name: "shared-etl", namespace: "ml-platform", resourceVersion: "7" },
      spec: {
        entrypoint: "main",
        onExit: "cleanup",
        arguments: { parameters: [{ name: "env", value: "prod", enum: ["dev", "prod"] }] },
        volumes: [{ name: "scratch", emptyDir: {} }],
        templates: [
          { name: "main", dag: { tasks: [
            { name: "extract", template: "extract" },
            { name: "load", template: "load", depends: "extract.Succeeded" },
          ] } },
          { name: "extract", podSpecPatch: "{}", container: { image: "example/extract:1.0" } },
          { name: "load", retryStrategy: { limit: "2", expression: "true" }, container: { image: "example/load:1.0" } },
          { name: "cleanup", container: { image: "busybox" } },
        ],
      },
    };
    // jsdom does not implement modal dialogs.
    const shell = createShell();
    const submitWorkflow = vi.fn(async (_namespace, workflow) => ({ ...workflow, metadata: { ...workflow.metadata, name: "shared-etl-1" } }));
    const emptySession: WorkflowSession = { id: "empty", name: "empty", nodes: [], edges: [], metadata: { name: "empty", namespace: "ml-platform" }, spec: { entrypoint: "main", templates: [] }, updatedAt: Date.now() };
    initializeTestRuntime(shell, { submitWorkflow }, mode === "empty canvas"
      ? { loadDraft: async () => ({ sessions: [emptySession], activeSessionId: "empty", savedAt: Date.now() }) }
      : {});
    const { container } = render(<PlatformThemeProvider><WorkflowBuilderApp shell={shell} /></PlatformThemeProvider>);
    if (mode === "replace current") await screen.findByText("Extract Data");
    else await screen.findByRole("tab", { name: "empty" });
    const canvas = await screen.findByRole("region", { name: "Workflow canvas" });
    if (mode === "empty canvas") {
      await screen.findByRole("heading", { name: "Start a workflow" });
      expect(container.querySelector(".react-flow")).toBeNull();
    } else {
      await waitFor(() => expect(container.querySelector(".react-flow__viewport")).toBeTruthy());
    }

    const payload = JSON.stringify({ name: "shared-etl", namespace: "ml-platform", rawTemplate });
    fireEvent.drop(canvas, {
      clientX: 200, clientY: 200,
      dataTransfer: { files: [], getData: (key: string) => key === "application/reactflow" ? "workflow-template" : key === "application/payload" ? payload : "" },
    });
    if (mode === "replace current") fireEvent.click(await screen.findByRole("button", { name: /Replace Current/ }));
    expect(await screen.findByText("extract")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Run" }));

    await waitFor(() => expect(submitWorkflow).toHaveBeenCalledOnce());
    const manifest = submitWorkflow.mock.calls[0][1];
    expect(manifest.kind).toBe("Workflow");
    expect(manifest.metadata).toEqual({ generateName: "shared-etl-", namespace: "ml-platform" });
    expect(manifest.spec).toEqual(rawTemplate.spec);
  });

  it("keeps an early paste pending until the saved draft has loaded", async () => {
    const shell = createShell();
    let finish!: () => void;
    const loading = new Promise<void>(resolve => { finish = resolve; });
    initializeTestRuntime(shell, {}, {
      loadDraft: async () => {
        await loading;
        return { sessions: sampleSessions, activeSessionId: sampleSessions[0].id, savedAt: Date.now() };
      },
    });
    render(<PlatformThemeProvider><WorkflowBuilderApp shell={shell} /></PlatformThemeProvider>);
    const imported = "apiVersion: argoproj.io/v1alpha1\nkind: Workflow\nmetadata: { name: early }\nspec:\n  entrypoint: early-step\n  templates:\n    - name: early-step\n      container: { image: busybox }\n";
    fireEvent.paste(window, { clipboardData: { getData: () => imported } });
    expect(screen.queryByRole("button", { name: /Replace Current/ })).toBeNull();
    finish();
    expect(await screen.findByText("Extract Data")).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: /Replace Current/ }));
    expect(await screen.findByText("early-step")).toBeTruthy();
    expect(screen.queryByText("Extract Data")).toBeNull();
  });

  it("starts a fresh undo history when an import replaces the workflow", async () => {
    const shell = createShell();
    initializeTestRuntime(shell);
    render(<PlatformThemeProvider><WorkflowBuilderApp shell={shell} /></PlatformThemeProvider>);
    await screen.findByText("Extract Data");
    fireEvent.click(screen.getByRole("button", { name: "Auto-arrange layout" }));
    expect((screen.getByRole("button", { name: "Undo" }) as HTMLButtonElement).disabled).toBe(false);

    const imported = "apiVersion: argoproj.io/v1alpha1\nkind: Workflow\nmetadata: { name: imported }\nspec:\n  entrypoint: build\n  templates:\n    - name: build\n      podSpecPatch: '{}'\n      container: { image: busybox }\n";
    fireEvent.paste(window, { clipboardData: { getData: () => imported } });
    fireEvent.click(await screen.findByRole("button", { name: /Replace Current/ }));
    expect(await screen.findByText("build")).toBeTruthy();
    // Undoing into the previous graph would pair it with the new import's source document.
    expect((screen.getByRole("button", { name: "Undo" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("groups typing by field and restores edits separately from layout across tab switches", async () => {
    const shell = createShell();
    initializeTestRuntime(shell);
    render(<PlatformThemeProvider><WorkflowBuilderApp shell={shell} /></PlatformThemeProvider>);
    fireEvent.click(await screen.findByText("Extract Data", { selector: ".react-flow__node h3" }));
    const image = await screen.findByDisplayValue("python:3.11");
    image.focus();
    fireEvent.change(image, { target: { value: "python:3." } });
    fireEvent.change(image, { target: { value: "python:3.12" } });
    image.blur();
    fireEvent.click(screen.getByRole("button", { name: "Auto-arrange layout" }));
    fireEvent.change(screen.getByDisplayValue("python:3.12"), { target: { value: "python:3.13" } });
    const undo = screen.getByRole("button", { name: "Undo" });
    fireEvent.click(undo);
    expect(await screen.findByDisplayValue("python:3.12")).toBeTruthy();
    fireEvent.click(undo);
    expect(await screen.findByDisplayValue("python:3.12")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "ETL Pipeline" }));
    expect(undo).toBeDisabled();
    fireEvent.click(screen.getByRole("tab", { name: "Training Pipeline" }));
    fireEvent.click(screen.getByText("Extract Data", { selector: ".react-flow__node h3" }));
    fireEvent.click(undo);
    expect(await screen.findByDisplayValue("python:3.11")).toBeTruthy();
    expect(undo).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(await screen.findByDisplayValue("python:3.12")).toBeTruthy();
  });

  it("deletes the step chosen in rehearsal and restores it and its connections in one undo", async () => {
    const shell = createShell();
    initializeTestRuntime(shell);
    render(<PlatformThemeProvider><WorkflowBuilderApp shell={shell} /></PlatformThemeProvider>);
    const first = (await screen.findByText("Extract Data", { selector: ".react-flow__node h3" })).closest(".react-flow__node")!;
    fireEvent.keyDown(first, { key: "Enter" });
    fireEvent.keyUp(first, { key: "Enter" });
    expect(first).toHaveClass("selected");
    fireEvent.click(screen.getByRole("tab", { name: "Rehearse" }));
    fireEvent.click(screen.getByRole("button", { name: "Inspect Train Model" }));
    fireEvent.click(screen.getByRole("button", { name: "Open step in editor" }));
    const current = await screen.findByDisplayValue("Train Model");
    expect(first).not.toHaveClass("selected");
    expect(screen.getByText("Train Model", { selector: ".react-flow__node h3" }).closest(".react-flow__node")).toHaveClass("selected");
    fireEvent.change(current, { target: { value: "Produce model" } });
    fireEvent.keyDown(document.body, { key: "Delete", code: "Delete" });
    fireEvent.keyUp(document.body, { key: "Delete", code: "Delete" });
    const graph = (): WorkflowSession => draftMirrorStorage.load().sessions[0];
    expect(graph().nodes.map(node => node.data.label)).toEqual(["Extract Data"]);
    expect(graph().edges).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(graph().nodes[1].data.label).toBe("Produce model");
    expect(graph().edges).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(graph().nodes).toHaveLength(1);
    expect(graph().edges).toHaveLength(0);
  });

  it("keeps dependency highlighting out of the draft and recomputes it after changes", async () => {
    const shell = createShell();
    const starter = createStarterWorkflow(shell.namespaceScope)!;
    const session = { ...sampleSessions[0], ...starter };
    initializeTestRuntime(shell, {}, {
      loadDraft: async () => ({ sessions: [session], activeSessionId: session.id, savedAt: Date.now() }),
    });
    render(<PlatformThemeProvider><WorkflowBuilderApp shell={shell} /></PlatformThemeProvider>);
    fireEvent.click(await screen.findByText("validate", { selector: ".react-flow__node h3" }));
    const sibling = screen.getByText("transform", { selector: ".react-flow__node h3" }).closest(".react-flow__node")!;
    expect(sibling).toHaveStyle({ opacity: "0.35" });
    expect(draftMirrorStorage.load().sessions[0].nodes[2].style).toBeUndefined();
    const trace = screen.getByRole("button", { name: "Trace dependencies" });
    fireEvent.click(trace);
    expect(sibling).toHaveStyle({ opacity: "1" });
    fireEvent.click(trace);
    expect(sibling).toHaveStyle({ opacity: "0.35" });
  });

  it("retains the imported namespace and labels when renaming a replaced workflow tab", async () => {
    const shell = createShell();
    initializeTestRuntime(shell);
    render(<PlatformThemeProvider><WorkflowBuilderApp shell={shell} /></PlatformThemeProvider>);
    await screen.findByText("Extract Data", { selector: ".react-flow__node h3" });
    const imported = "apiVersion: argoproj.io/v1alpha1\nkind: Workflow\nmetadata: { name: imported, namespace: custom, labels: { project: beta } }\nspec:\n  entrypoint: build\n  templates:\n    - name: build\n      container: { image: busybox }\n";
    fireEvent.paste(window, { clipboardData: { getData: () => imported } });
    fireEvent.click(await screen.findByRole("button", { name: /Replace Current/ }));
    fireEvent.doubleClick(await screen.findByRole("tab", { name: "imported" }));
    const name = screen.getByDisplayValue("imported");
    fireEvent.change(name, { target: { value: "renamed" } });
    fireEvent.keyDown(name, { key: "Enter" });
    expect(draftMirrorStorage.load().sessions[0].metadata).toMatchObject({
      name: "renamed", namespace: "custom", labels: { project: "beta" },
    });
  });

  it("loads a server draft when browser storage access is blocked", async () => {
    const shell = createShell();
    initializeTestRuntime(shell);
    vi.spyOn(window, "localStorage", "get").mockImplementation(() => { throw new DOMException("Storage blocked", "SecurityError"); });
    render(<PlatformThemeProvider><WorkflowBuilderApp shell={shell} /></PlatformThemeProvider>);
    expect(await screen.findByText("Extract Data")).toBeTruthy();
    fireEvent.click(screen.getByTestId("platform-theme-toggle"));
    expect(screen.getByTestId("platform-theme-provider").getAttribute("data-wb-theme")).toBe("dark");
  });

  it("ignores an old workflow's AI response when a new workflow reuses its node IDs", async () => {
    const shell = createShell();
    initializeTestRuntime(shell);
    let complete!: (data: FlowNodeData) => void;
    getWorkflowRuntime().clients.ai.editNode = vi.fn(() => new Promise<FlowNodeData>(resolve => { complete = resolve; }));
    render(<PlatformThemeProvider><WorkflowBuilderApp shell={shell} /></PlatformThemeProvider>);
    fireEvent.click(await screen.findByText("Extract Data"));
    fireEvent.click(screen.getByRole("button", { name: "Edit with AI" }));
    fireEvent.change(screen.getByPlaceholderText(/^e.g. Change image/), { target: { value: "Upgrade the image" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply AI instruction" }));

    fireEvent.click(screen.getByTitle("Duplicate"));
    fireEvent.click(await screen.findByText("Extract Data", { selector: ".react-flow__node h3" }));
    await act(async () => complete({ ...sampleSessions[0].nodes[0].data, label: "AI from original workflow" }));
    expect(screen.getByDisplayValue("Extract Data")).toBeTruthy();
    expect(screen.queryByText("AI from original workflow")).toBeNull();
    expect(screen.queryByDisplayValue("AI from original workflow")).toBeNull();
  });

  it("shows the actual Argo error when submission fails", async () => {
    const shell = createShell();
    initializeTestRuntime(shell, { async submitWorkflow() { throw new Error("Argo denied the workflow service account"); } });
    render(<PlatformThemeProvider><WorkflowBuilderApp shell={shell} /></PlatformThemeProvider>);

    await screen.findByText("Extract Data", { selector: ".react-flow__node h3" });
    fireEvent.click(screen.getByRole("button", { name: "Run" }));

    expect(await screen.findByText(/Argo denied the workflow service account/)).toBeTruthy();
    expect(screen.getAllByText("Failed").length).toBeGreaterThan(0);
  });

  it("keeps simulation limited to Dry Run without submitting a workflow", async () => {
    const shell = createShell();
    const simulate = vi.spyOn(SimulationEngine, "simulateNode").mockResolvedValue({ logs: ["simulated step"], duration: 0 });
    const submitWorkflow = vi.fn();
    initializeTestRuntime(shell, { submitWorkflow });
    render(<PlatformThemeProvider><WorkflowBuilderApp shell={shell} /></PlatformThemeProvider>);

    await screen.findByText("Extract Data", { selector: ".react-flow__node h3" });
    fireEvent.click(screen.getByRole("button", { name: "Dry run" }));

    expect((await screen.findAllByText("Dry Run Succeeded")).length).toBeGreaterThan(0);
    expect(simulate).toHaveBeenCalledTimes(sampleSessions[0].nodes.length);
    expect(submitWorkflow).not.toHaveBeenCalled();
  });

  it("keeps simulated phases out of duplicate drafts and clears the previous tab's output", async () => {
    const shell = createShell();
    const saveDraft = vi.fn<DraftsApiClient["saveDraft"]>(async (_workspace, _project, draft) => draft);
    initializeTestRuntime(shell, {}, { saveDraft });
    render(<PlatformThemeProvider><WorkflowBuilderApp shell={shell} /></PlatformThemeProvider>);
    await screen.findByText("Extract Data");
    vi.useFakeTimers();
    fireEvent.click(screen.getByRole("button", { name: "Dry run" }));
    expect(screen.getByText("Simulating")).toBeTruthy();
    await act(async () => { await vi.advanceTimersByTimeAsync(8000); });
    expect(screen.getAllByText("Simulated")).toHaveLength(2);
    fireEvent.click(screen.getByTitle("Duplicate"));
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });

    expect(screen.queryByText("Simulated")).toBeNull();
    expect(screen.queryByText(/Workflow simulation completed/)).toBeNull();
    expect(screen.getByText("Ready")).toBeTruthy();
    const saved = saveDraft.mock.calls.at(-1)![2];
    const phases = saved.sessions.flatMap(session => session.nodes.map(node => node.data.status));
    expect(phases).toEqual(["Pending", "Pending", "Pending", "Pending"]);
  });

  it("stops the original dry run when switching to a duplicate with the same step IDs", async () => {
    const shell = createShell();
    initializeTestRuntime(shell);
    render(<PlatformThemeProvider><WorkflowBuilderApp shell={shell} /></PlatformThemeProvider>);
    await screen.findByText("Extract Data");
    vi.useFakeTimers();
    fireEvent.click(screen.getByRole("button", { name: "Dry run" }));
    fireEvent.click(screen.getByTitle("Duplicate"));
    await act(async () => { await vi.advanceTimersByTimeAsync(8000); });

    expect(screen.getByText("Ready")).toBeTruthy();
    expect(screen.queryByText("Simulated")).toBeNull();
    expect(screen.queryByText(/Local dry run/)).toBeNull();
    expect((screen.getByRole("button", { name: "Dry run" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("reports an accepted submission to the host without changing a replacement workflow", async () => {
    const shell = createShell();
    let complete!: (value: Workflow) => void;
    initializeTestRuntime(shell, { submitWorkflow: () => new Promise(resolve => { complete = resolve; }) });
    render(<PlatformThemeProvider><WorkflowBuilderApp shell={shell} /></PlatformThemeProvider>);
    await screen.findByText("Extract Data", { selector: ".react-flow__node h3" });
    fireEvent.click(screen.getByRole("button", { name: "Run" }));
    const yaml = "kind: Workflow\nmetadata: { name: replacement }\nspec:\n  entrypoint: next\n  templates:\n    - name: next\n      container: { image: busybox }\n";
    fireEvent.paste(window, { clipboardData: { getData: () => yaml } });
    fireEvent.click(await screen.findByRole("button", { name: /Replace Current/ }));
    await screen.findByRole("heading", { name: "replacement" });
    fireEvent.click(screen.getByRole("button", { name: "Dry run" }));
    await act(async () => complete(sampleWorkflowRuns[0]));

    expect(shell.eventBus.emit).toHaveBeenCalledWith(expect.objectContaining({
      type: "workflow.submitted", workflowName: sampleWorkflowRuns[0].metadata.name,
    }));
    expect(screen.queryByText("Submitted")).toBeNull();
    expect(screen.getByText("Simulating")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Run" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("checks the graph before fetching a revision for a template update", async () => {
    const shell = createShell();
    const draft = { ...sampleSessions[0], edges: [] };
    initializeTestRuntime(shell, {}, {
      loadDraft: async () => ({ sessions: [draft], activeSessionId: draft.id, savedAt: Date.now() }),
    });
    const templates = getWorkflowRuntime().clients.workflowTemplates;
    templates.get = vi.fn();
    templates.update = vi.fn();
    render(<PlatformThemeProvider><WorkflowBuilderApp shell={shell} /></PlatformThemeProvider>);
    await screen.findByText("Extract Data");
    fireEvent.click(screen.getByRole("button", { name: "Update template" }));
    expect(screen.getByText(/multiple steps but no connections/)).toBeTruthy();
    expect(templates.get).not.toHaveBeenCalled();
    expect(templates.update).not.toHaveBeenCalled();
  });

  it("loads the current Argo revision before replacing a template from a pipeline", async () => {
    const shell = createShell();
    initializeTestRuntime(shell);
    const runtime = getWorkflowRuntime();
    runtime.clients.workflowTemplates.get = vi.fn(async (_namespace, name) => ({
      metadata: { name, namespace: shell.namespaceScope, resourceVersion: "current-revision" },
      spec: { entrypoint: "main", templates: [] },
    }));
    const update = vi.fn(async (_namespace, _name, template) => template);
    runtime.clients.workflowTemplates.update = update;
    render(<PlatformThemeProvider><WorkflowBuilderPreviewApp shell={shell} /></PlatformThemeProvider>);
    await screen.findByText("Extract Data", { selector: ".react-flow__node h3" });
    fireEvent.click(screen.getByRole("button", { name: "Update template" }));
    await waitFor(() => expect(update).toHaveBeenCalledWith(shell.namespaceScope, expect.any(String), expect.objectContaining({ metadata: expect.objectContaining({ resourceVersion: "current-revision" }) })));
  });
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("renders preview chrome and emits future-ready navigation events", async () => {
    const emit = vi.fn();
    const shell = createShell({ eventBus: { emit } });
    initializeTestRuntime(shell);

    render(
      <PlatformThemeProvider>
        <WorkflowBuilderPreviewApp shell={shell} />
      </PlatformThemeProvider>,
    );

    expect(await screen.findByTestId("platform-preview-rail")).toBeTruthy();
    expect(screen.queryByTestId("platform-preview-topbar")).toBeNull();
    expect(screen.getByRole("heading", { name: /model-training/i })).toBeTruthy();

    fireEvent.click(screen.getByTestId("platform-rail-item-workflows"));

    expect(emit).toHaveBeenCalledWith({
      type: "navigation.requested",
      to: "workflows",
      source: "rail",
    });
  });

  it("routes the left-rail profile entry to a dedicated user profile page", async () => {
    const emit = vi.fn();
    const shell = createShell({ eventBus: { emit } });
    initializeTestRuntime(shell);

    render(
      <PlatformThemeProvider>
        <WorkflowBuilderPreviewApp shell={shell} />
      </PlatformThemeProvider>,
    );

    fireEvent.click(await screen.findByTestId("platform-rail-item-profile"));

    expect(await screen.findByRole("heading", { name: "Profile" })).toBeTruthy();
    expect(
      screen.getByText(/Preferences are stored in this browser and reused the next time the builder opens/i),
    ).toBeTruthy();
    expect(screen.getByText("Runtime metadata available to this builder session.")).toBeTruthy();

    expect(emit).toHaveBeenCalledWith({
      type: "navigation.requested",
      to: "profile",
      source: "rail",
    });
  });

  it("removes the dashboard rail entry and redirects stale dashboard routes to pipelines", async () => {
    const emit = vi.fn();
    const shell = createShell({ activeSection: "dashboard", eventBus: { emit } });
    initializeTestRuntime(shell);

    render(
      <PlatformThemeProvider>
        <WorkflowBuilderPreviewApp shell={shell} />
      </PlatformThemeProvider>,
    );

    expect(screen.queryByTestId("platform-rail-item-dashboard")).toBeNull();
    expect(screen.queryByTestId("dashboard-section")).toBeNull();
    expect(await screen.findByTestId("platform-rail-item-pipelines")).toBeTruthy();
    expect(await screen.findByText("Training Pipeline")).toBeTruthy();

    fireEvent.click(screen.getByTestId("platform-rail-item-workflows"));
    expect(await screen.findByTestId("workflows-section")).toBeTruthy();
    expect(emit).toHaveBeenCalledWith({
      type: "navigation.requested",
      to: "workflows",
      source: "rail",
    });
  });

  it("keeps production mounts embedded and preserves editor state across workspace tabs", async () => {
    const shell = createShell();
    initializeTestRuntime(shell);

    render(
      <PlatformThemeProvider>
        <WorkflowBuilderApp shell={shell} />
      </PlatformThemeProvider>,
    );

    expect(await screen.findByText("Training Pipeline")).toBeTruthy();
    expect(screen.queryByTestId("platform-preview-rail")).toBeNull();
    expect(await screen.findByText("Extract Data")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: /^Executions$/i }));
    expect(await screen.findByRole("heading", { name: "No execution logs yet" })).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: /^Editor$/i }));
    expect(await screen.findByText("Extract Data")).toBeTruthy();
  });

  it("removes the metrics workspace tab from the pipeline editor", async () => {
    const shell = createShell();
    initializeTestRuntime(shell);

    render(
      <PlatformThemeProvider>
        <WorkflowBuilderApp shell={shell} />
      </PlatformThemeProvider>,
    );

    expect(await screen.findByText("Training Pipeline")).toBeTruthy();
    expect(screen.queryByRole("tab", { name: /metrics/i })).toBeNull();
  });

  it("removes metrics from the profile workspace preferences", async () => {
    const shell = createShell();
    initializeTestRuntime(shell);

    render(
      <PlatformThemeProvider>
        <WorkflowBuilderPreviewApp shell={shell} />
      </PlatformThemeProvider>,
    );

    fireEvent.click(await screen.findByTestId("platform-rail-item-profile"));

    expect(await screen.findByRole("heading", { name: "Profile" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /metrics/i })).toBeNull();
  });

  it("downgrades stale metrics workspace preferences back to the pipeline view", async () => {
    localStorage.setItem(
      "wb-profile-experience-preferences",
      JSON.stringify({
        preferredHomeSection: "pipelines",
        preferredPipelineView: "metrics",
      }),
    );
    const shell = createShell();
    initializeTestRuntime(shell);

    render(
      <PlatformThemeProvider>
        <WorkflowBuilderApp shell={shell} />
      </PlatformThemeProvider>,
    );

    expect(await screen.findByText("Extract Data")).toBeTruthy();
    expect(screen.queryByRole("tab", { name: /metrics/i })).toBeNull();
    expect(screen.getByRole("tab", { name: /^Editor$/i }).getAttribute("aria-selected")).toBe(
      "true",
    );
  });

  it("keeps feature-flag and permission notices visible in the cloned shell", async () => {
    const shell = createShell({
      featureFlags: {
        ...defaultFeatureFlags,
        aiAssistant: false,
      },
      permissions: {
        ...defaultPermissions,
        canEditWorkflow: false,
        canSubmitWorkflow: false,
        canUseAI: false,
      },
    });
    initializeTestRuntime(shell);

    render(
      <PlatformThemeProvider>
        <WorkflowBuilderApp shell={shell} />
      </PlatformThemeProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("Read-only mode")).toBeTruthy();
      expect(screen.getByText("Submission disabled")).toBeTruthy();
      expect(screen.getByText("AI disabled")).toBeTruthy();
    });

    fireEvent.click(await screen.findByText("Extract Data"));
    const editWithAi = screen.getByRole("button", { name: "Edit with AI" }) as HTMLButtonElement;
    expect(editWithAi.disabled).toBe(true);
    expect(screen.getByDisplayValue("python:3.11")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Delete step" })).toBeDisabled();
    const logic = screen.getByRole("tab", { name: "Logic" });
    fireEvent.click(logic);
    expect(logic).toHaveAttribute("aria-selected", "true");
    expect(screen.getByPlaceholderText("{{steps.prev-step.outputs.result}} == true")).toBeDisabled();
    expect(screen.getAllByText("AI disabled").length).toBeGreaterThanOrEqual(2);
  });

  it("toggles between light and dark platform themes from the builder chrome", async () => {
    const shell = createShell({ activeSection: "pipelines" });
    initializeTestRuntime(shell);

    render(
      <PlatformThemeProvider>
        <WorkflowBuilderApp shell={shell} />
      </PlatformThemeProvider>,
    );

    expect(await screen.findByText("Training Pipeline")).toBeTruthy();

    const themeProvider = screen.getByTestId("platform-theme-provider");
    expect(themeProvider.getAttribute("data-wb-theme")).toBe("light");

    fireEvent.click(screen.getByTestId("platform-theme-toggle"));

    expect(themeProvider.getAttribute("data-wb-theme")).toBe("dark");
  });

  it("surfaces Argo template errors instead of rendering a silent empty state", async () => {
    const shell = createShell();
    initializeTestRuntime(shell, {
      async listWorkflowTemplates() {
        throw new Error("token not valid");
      },
    });

    render(
      <PlatformThemeProvider>
        <WorkflowBuilderApp shell={shell} />
      </PlatformThemeProvider>,
    );

    expect(await screen.findByText("Training Pipeline")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Library" }));
    fireEvent.click(screen.getByTitle("Templates"));

    await waitFor(() => {
      expect(screen.getByText("Templates unavailable")).toBeTruthy();
      expect(screen.getByText("token not valid")).toBeTruthy();
    });
  });

  it("renders the workflows section in preview mode and opens inspector details", async () => {
    const listWorkflowPage = vi.fn(async (query?: { phases?: string[] }) => {
      const items =
        query?.phases && query.phases.length > 0
          ? sampleWorkflowRuns.filter((workflow) => query.phases?.includes(workflow.status?.phase || ""))
          : sampleWorkflowRuns;
      return {
        items,
        resourceVersion: "42",
      };
    });
    vi.stubEnv("VITE_ARGO_UI_URL", "https://argo.example");
    const shell = createShell();
    initializeTestRuntime(shell, {
      async listWorkflowPage(query) {
        return listWorkflowPage(query);
      },
      async listWorkflows() {
        return sampleWorkflowRuns;
      },
    });

    render(
      <PlatformThemeProvider>
        <WorkflowBuilderPreviewApp shell={shell} />
      </PlatformThemeProvider>,
    );

    fireEvent.click(await screen.findByTestId("platform-rail-item-workflows"));

    expect(await screen.findByRole("heading", { name: "Workflows" })).toBeTruthy();
    expect(await screen.findByTestId("workflow-row-data-runnable-sim-a1b2c", {}, { timeout: 3000 })).toBeTruthy();

    fireEvent.click(screen.getByTestId("workflow-phase-filter-Succeeded"));

    await waitFor(() => {
      expect(listWorkflowPage).toHaveBeenLastCalledWith(
        expect.objectContaining({
          namespace: "ml-platform",
          phases: ["Succeeded"],
        }),
      );
    });

    fireEvent.click(screen.getByTestId("workflow-row-data-runnable-sim-a1b2c"));

    await waitFor(() => {
      expect(screen.getByTestId("workflow-inspector-link").getAttribute("href")).toEqual(
        "https://argo.example/workflows/ml-platform/data-runnable-sim-a1b2c",
      );
    });
  });

  it("omits the native Argo inspector link when VITE_ARGO_UI_URL is unset", async () => {
    const shell = createShell();
    initializeTestRuntime(shell, {
      async listWorkflowPage() {
        return { items: sampleWorkflowRuns, resourceVersion: "42" };
      },
      async listWorkflows() {
        return sampleWorkflowRuns;
      },
    });

    render(
      <PlatformThemeProvider>
        <WorkflowBuilderPreviewApp shell={shell} />
      </PlatformThemeProvider>,
    );

    fireEvent.click(await screen.findByTestId("platform-rail-item-workflows"));
    expect(await screen.findByTestId("workflow-row-data-runnable-sim-a1b2c")).toBeTruthy();
    fireEvent.click(screen.getByTestId("workflow-row-data-runnable-sim-a1b2c"));

    await waitFor(() => {
      expect(screen.queryByTestId("workflow-inspector-link")).toBeNull();
    });
  });

  it("loads additional workflow pages while search is active until a match is found", async () => {
    const pagedClient = vi.fn(async ({ cursor }: { cursor?: string }) => {
      if (!cursor) {
        return {
          items: [sampleWorkflowRuns[0]],
          nextCursor: "page-2",
          resourceVersion: "7",
        };
      }

      return {
        items: [sampleWorkflowRuns[2]],
        resourceVersion: "7",
      };
    });
    const shell = createShell();
    initializeTestRuntime(shell, {
      async listWorkflowPage(query) {
        return pagedClient(query);
      },
      async listWorkflows() {
        return sampleWorkflowRuns;
      },
    });

    render(
      <PlatformThemeProvider>
        <WorkflowBuilderPreviewApp shell={shell} />
      </PlatformThemeProvider>,
    );

    fireEvent.click(await screen.findByTestId("platform-rail-item-workflows"));
    expect(await screen.findByTestId("workflow-row-data-runnable-sim-a1b2c", {}, { timeout: 3000 })).toBeTruthy();

    fireEvent.change(screen.getByTestId("workflows-search-input"), {
      target: { value: "live" },
    });

    await waitFor(() => {
      expect(pagedClient).toHaveBeenCalledWith(
        expect.objectContaining({
          cursor: "page-2",
        }),
      );
    });

    expect(await screen.findByTestId("workflow-row-data-runnable-live-g7h8i", {}, { timeout: 3000 })).toBeTruthy();
  });

  it("loads the starter pipeline from the empty canvas launcher and offers dismissible next steps", async () => {
    const shell = createShell();
    const emptySession: WorkflowSession = {
      id: "fresh",
      name: "Workflow 1",
      nodes: [],
      edges: [],
      metadata: { name: "new-workflow-1", namespace: "ml-platform" },
      spec: { entrypoint: "main", templates: [] },
      updatedAt: Date.now(),
    };
    initializeTestRuntime(shell, {}, {
      loadDraft: async () => ({ sessions: [emptySession], activeSessionId: "fresh", savedAt: Date.now() }),
    });

    render(
      <PlatformThemeProvider>
        <WorkflowBuilderApp shell={shell} />
      </PlatformThemeProvider>,
    );

    expect(await screen.findByTestId("empty-canvas-launcher")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Auto-arrange layout" })).toBeNull();
    expect((screen.getByRole("button", { name: "Publish template" }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: /Try starter pipeline/i }));

    expect(await screen.findByText("collect")).toBeTruthy();
    expect(screen.getByText("publish")).toBeTruthy();
    expect(screen.queryByTestId("empty-canvas-launcher")).toBeNull();
    expect(screen.getByRole("button", { name: "Auto-arrange layout" })).toBeTruthy();
    expect(screen.getByTestId("starter-next-steps")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Dismiss starter guide" }));
    expect(screen.queryByTestId("starter-next-steps")).toBeNull();
  });

  it("allows adding a step from Library with a single click", async () => {
    const shell = createShell();
    const emptySession: WorkflowSession = {
      id: "fresh",
      name: "Workflow 1",
      nodes: [],
      edges: [],
      metadata: { name: "new-workflow-1", namespace: "ml-platform" },
      spec: { entrypoint: "main", templates: [] },
      updatedAt: Date.now(),
    };
    initializeTestRuntime(shell, {}, {
      loadDraft: async () => ({ sessions: [emptySession], activeSessionId: "fresh", savedAt: Date.now() }),
    });

    render(
      <PlatformThemeProvider>
        <WorkflowBuilderApp shell={shell} />
      </PlatformThemeProvider>,
    );

    fireEvent.click(await screen.findByRole("button", { name: /Add step/i }));
    fireEvent.click(await screen.findByRole("button", { name: "Add Container step" }));

    expect(await screen.findByDisplayValue("alpine:latest")).toBeTruthy();
    expect(screen.queryByTestId("empty-canvas-launcher")).toBeNull();
  });

  it("differentiates first-use and filtered empty states in Workflows", async () => {
    const emit = vi.fn();
    const shell = createShell({ eventBus: { emit } });
    initializeTestRuntime(shell, {
      async listWorkflowPage() {
        return { items: [], resourceVersion: "1" };
      },
      async listWorkflows() {
        return [];
      },
    });

    render(
      <PlatformThemeProvider>
        <WorkflowBuilderPreviewApp shell={shell} />
      </PlatformThemeProvider>,
    );

    fireEvent.click(await screen.findByTestId("platform-rail-item-workflows"));
    expect(await screen.findByText("No workflow runs yet")).toBeTruthy();

    fireEvent.change(screen.getByTestId("workflows-search-input"), {
      target: { value: "nightly" },
    });
    expect(await screen.findByText("No runs match these filters")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Clear filters/i }));
    expect(await screen.findByText("No workflow runs yet")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Open Pipelines/i }));
    expect(emit).toHaveBeenCalledWith({
      type: "navigation.requested",
      to: "pipelines",
      source: "workspace",
    });
  });

  it("safely serializes special-character namespaces in the starter workflow", () => {
    const parsed = createStarterWorkflow('team: dev #1');
    expect(parsed).not.toBeNull();
    expect(parsed!.metadata.namespace).toBe('team: dev #1');
    expect(parsed!.nodes).toHaveLength(4);
    expect(createStarterWorkflow("   ")!.metadata.namespace).toBe("default");
  });
});
