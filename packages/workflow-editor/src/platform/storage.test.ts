import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getWorkflowRuntime, initializeWorkflowRuntime } from "./runtime";
import { draftMirrorStorage, resolveDraft } from "./storage";
import { sampleSessions } from "../testing/fixtures";

describe("browser draft isolation", () => {
  const runtime = getWorkflowRuntime();
  beforeEach(() => { localStorage.clear(); initializeWorkflowRuntime(runtime); });
  afterEach(() => vi.restoreAllMocks());
  it("does not restore another user's draft on a shared browser", () => {
    initializeWorkflowRuntime({ ...runtime, shell: { ...runtime.shell, workspaceId: "alice" } });
    draftMirrorStorage.save({ sessions: [], activeSessionId: "alice-session", savedAt: 1 });
    initializeWorkflowRuntime({ ...runtime, shell: { ...runtime.shell, workspaceId: "bob" } });
    expect(draftMirrorStorage.load().activeSessionId).toBeNull();
    initializeWorkflowRuntime({ ...runtime, shell: { ...runtime.shell, workspaceId: "alice" } });
    expect(draftMirrorStorage.load().activeSessionId).toBe("alice-session");
  });
  it("ignores corrupt backups and clears stale active-session identifiers", () => {
    localStorage.setItem(`flowgo-sessions-v2:${runtime.shell.workspaceId}:${runtime.shell.projectId}`, "{invalid");
    expect(draftMirrorStorage.load().sessions).toEqual([]);
    draftMirrorStorage.save({ sessions: [], activeSessionId: "old", savedAt: 1 });
    draftMirrorStorage.save({ sessions: [], activeSessionId: null, savedAt: 2 });
    expect(draftMirrorStorage.load().activeSessionId).toBeNull();
  });
});

describe("draft recovery", () => {
  const runtime = getWorkflowRuntime();
  const session = sampleSessions[0];
  const draft = { sessions: [session], activeSessionId: session.id, savedAt: 20 };
  beforeEach(() => {
    localStorage.clear();
    initializeWorkflowRuntime(runtime);
  });

  it("stores the complete snapshot and its server baseline in one write", () => {
    draftMirrorStorage.save(draft, 10);
    expect(localStorage.length).toBe(1);
    expect(draftMirrorStorage.load()).toEqual({ ...draft, baseSavedAt: 10 });
  });

  it("keeps legacy sessions usable when the server has no draft", () => {
    const scope = runtime.shell.workspaceId + ":" + runtime.shell.projectId;
    localStorage.setItem("flowgo-sessions-v2:" + scope, JSON.stringify([session]));
    localStorage.setItem("flowgo-active-id-v2:" + scope, session.id);
    const local = draftMirrorStorage.load();
    expect(resolveDraft(null, local, true).draft).toMatchObject({ sessions: [session], activeSessionId: session.id });
    expect(resolveDraft(draft, local, true).draft).toBe(draft);
  });

  it("only recovers newer unsaved edits against the same server revision", () => {
    const local = { ...draft, savedAt: 30, baseSavedAt: 20 };
    expect(resolveDraft(draft, local, true)).toEqual({ draft: local, conflict: false });
    expect(resolveDraft(draft, { ...local, baseSavedAt: 10 }, true)).toEqual({ draft, conflict: true });
    expect(resolveDraft(draft, { ...local, baseSavedAt: 30 }, true)).toEqual({ draft, conflict: false });
    expect(resolveDraft(draft, { ...local, savedAt: 15 }, true)).toEqual({ draft, conflict: false });
    expect(resolveDraft(draft, local, false)).toEqual({ draft, conflict: false });
  });
});
