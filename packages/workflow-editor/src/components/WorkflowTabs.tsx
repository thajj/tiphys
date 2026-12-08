import React, { useEffect, useRef, useState } from 'react';
import { Copy, Plus, X, FileCode } from 'lucide-react';
import { Button, Tooltip, cn } from '@tiphys/ui-platform';
import type { WorkflowSession } from '@tiphys/workflow-domain';

interface WorkflowTabsProps {
  sessions: WorkflowSession[];
  activeSessionId: string;
  onSwitch: (id: string) => void;
  onClose: (id: string, e: React.MouseEvent) => void;
  onAdd: () => void;
  onDuplicate?: () => void;
  onRename: (id: string, newName: string) => void;
}

const WorkflowTabs: React.FC<WorkflowTabsProps> = ({ sessions, activeSessionId, onSwitch, onClose, onAdd, onDuplicate, onRename }) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editingId && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editingId]);

  const startEditing = (event: React.MouseEvent, session: WorkflowSession) => {
    event.stopPropagation();
    setEditingId(session.id);
    setEditName(session.name);
  };

  const saveEdit = () => {
    if (editingId && editName.trim()) {
      onRename(editingId, editName.trim());
    }
    setEditingId(null);
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Enter') saveEdit();
    if (event.key === 'Escape') setEditingId(null);
  };

  return (
    <div className="flex h-9 items-center gap-2 bg-[rgb(var(--wb-color-bg-sidebar))] px-3">
      <div role="tablist" className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto no-scrollbar">
        {sessions.map((session) => {
          const isActive = session.id === activeSessionId;
          const isEditing = editingId === session.id;

          return (
            <div
              key={session.id}
              role="tab"
              tabIndex={0}
              aria-selected={isActive}
              onClick={() => onSwitch(session.id)}
              onDoubleClick={(event) => startEditing(event, session)}
              onKeyDown={(event) => {
                if (isEditing) return;
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  onSwitch(session.id);
                }
              }}
              className={cn(
                'flex h-[26px] min-w-24 max-w-[220px] shrink-0 cursor-pointer items-center gap-1.5 rounded-[7px] border px-2.5 text-[12px] font-medium tracking-[-0.01em] transition-[background-color,border-color,color,box-shadow] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgb(var(--wb-color-accent-primary)/0.35)]',
                isActive
                  ? 'border-[rgb(var(--wb-color-border-subtle))] bg-[rgb(var(--wb-color-bg-surface))] text-[rgb(var(--wb-color-text-primary))] wb-shadow-control'
                  : 'border-transparent text-[rgb(var(--wb-color-text-secondary))] hover:bg-[rgb(var(--wb-color-bg-surface-hover))] hover:text-[rgb(var(--wb-color-text-primary))]',
              )}
            >
              <FileCode
                size={13}
                className={cn(
                  'shrink-0',
                  isActive
                    ? 'text-[rgb(var(--wb-color-accent-primary))]'
                    : 'text-[rgb(var(--wb-color-text-muted))]',
                )}
              />
              {isEditing ? (
                <input
                  ref={inputRef}
                  value={editName}
                  onChange={(event) => setEditName(event.target.value)}
                  onBlur={saveEdit}
                  onKeyDown={handleKeyDown}
                  onClick={(event) => event.stopPropagation()}
                  className="h-5 min-w-[110px] rounded-[5px] border border-[rgb(var(--wb-color-accent-primary))] bg-[rgb(var(--wb-color-bg-surface))] px-1.5 text-[12px] text-[rgb(var(--wb-color-text-primary))] focus:outline-none"
                />
              ) : (
                <span className="truncate">{session.name || 'Untitled'}</span>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex shrink-0 items-center gap-0.5">
        {sessions.length > 1 && (
          <Tooltip label="Close current workflow" side="bottom">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Close current workflow"
              onClick={(event) => onClose(activeSessionId, event)}
              className="hover:bg-[rgb(var(--wb-color-status-error)/0.1)] hover:text-[rgb(var(--wb-color-status-error))]"
            >
              <X size={13} />
            </Button>
          </Tooltip>
        )}
        {onDuplicate ? (
          <Tooltip label="Duplicate" side="bottom">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Duplicate"
              title="Duplicate"
              onClick={onDuplicate}
            >
              <Copy size={13} />
            </Button>
          </Tooltip>
        ) : null}
        <Tooltip label="New Workflow" side="bottom">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="New workflow"
            title="New Workflow"
            onClick={onAdd}
          >
            <Plus size={14} />
          </Button>
        </Tooltip>
      </div>
    </div>
  );
};

export default WorkflowTabs;
