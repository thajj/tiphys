import { getWorkflowRuntime, type WorkflowDraft } from "./runtime";

const scopedKey = (key: string) => {
  const { workspaceId, projectId } = getWorkflowRuntime().shell;
  return `${key}:${workspaceId}:${projectId}`;
};

const mirrorKey = "flowgo-draft-v3";

// Matching timestamps mean the server acknowledged this exact snapshot.
interface DraftMirror extends WorkflowDraft {
  baseSavedAt: number | null;
}

export const draftMirrorStorage = {
  save(draft: WorkflowDraft, baseSavedAt: number | null = null) {
    try {
      localStorage.setItem(scopedKey(mirrorKey), JSON.stringify({ ...draft, baseSavedAt }));
    } catch { /* Storage may be disabled or full. Remote saves still work. */ }
  },

  load(): DraftMirror {
    try {
      const mirror = JSON.parse(localStorage.getItem(scopedKey(mirrorKey)) || "null");
      if (Array.isArray(mirror?.sessions) && Number.isFinite(mirror.savedAt) &&
          (mirror.baseSavedAt === null || Number.isFinite(mirror.baseSavedAt))) {
        return mirror;
      }
    } catch { /* Try the legacy keys. */ }

    // The old two-key mirror has no revision. Only use it without a server draft.
    try {
      const sessions = JSON.parse(localStorage.getItem(scopedKey("flowgo-sessions-v2")) || "[]");
      const activeSessionId = localStorage.getItem(scopedKey("flowgo-active-id-v2"));
      if (Array.isArray(sessions)) return { sessions, activeSessionId, savedAt: 0, baseSavedAt: null };
    } catch { /* Storage may be unavailable or contain invalid JSON. */ }
    return { sessions: [], activeSessionId: null, savedAt: 0, baseSavedAt: null };
  },
};

export function resolveDraft(server: WorkflowDraft | null, local: DraftMirror, canEdit: boolean) {
  if (!server) return { draft: local, conflict: false };
  if (!canEdit || !local.sessions.length || local.savedAt <= server.savedAt || local.savedAt === local.baseSavedAt) {
    return { draft: server, conflict: false };
  }
  if (local.baseSavedAt === server.savedAt) return { draft: local, conflict: false };
  return { draft: server, conflict: true };
}

// React Flow measures nodes and updates selection on mount. Neither is an edit.
export function hasDraftChanges(previous: WorkflowDraft, draft: WorkflowDraft) {
  if (previous.activeSessionId !== draft.activeSessionId || previous.sessions.length !== draft.sessions.length) return true;
  return draft.sessions.some((session, i) => {
    const old = previous.sessions[i];
    if (session === old) return false;
    if (session.id !== old.id || session.name !== old.name || session.metadata !== old.metadata || session.spec !== old.spec ||
        session.nodes.length !== old.nodes.length || session.edges.length !== old.edges.length) return true;
    return session.nodes.some((node, index) => {
      const before = old.nodes[index];
      return node.id !== before.id || node.data !== before.data || node.sourcePosition !== before.sourcePosition ||
        node.position.x !== before.position.x || node.position.y !== before.position.y;
    }) || session.edges.some((edge, index) => {
      const before = old.edges[index];
      return edge.id !== before.id || edge.source !== before.source || edge.target !== before.target;
    });
  });
}
