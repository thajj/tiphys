import React from 'react';
import { CopyPlus, FileInput, Replace } from 'lucide-react';
import { Button, Dialog } from '@tiphys/ui-platform';

interface ImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onReplace: () => void;
  onNewTab: () => void;
  fileName?: string;
}

const ImportModal: React.FC<ImportModalProps> = ({ isOpen, onClose, onReplace, onNewTab, fileName }) => (
  <Dialog
    open={isOpen}
    onClose={onClose}
    fullScreenOnMobile
    className="w-[min(100%,34rem)]"
    title={
      <span className="flex items-center gap-2">
        <FileInput size={16} className="text-[rgb(var(--wb-color-text-secondary))]" />
        Import Workflow
      </span>
    }
  >
    <p className="mb-4 text-[13px] leading-relaxed text-[rgb(var(--wb-color-text-secondary))]">
      We detected a workflow configuration
      {fileName ? (
        <span className="mx-1.5 rounded-[5px] border border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-surface-subtle))] px-1.5 py-0.5 font-mono text-[12px] font-medium text-[rgb(var(--wb-color-text-primary))]">
          {fileName}
        </span>
      ) : null}
      . How would you like to handle this import?
    </p>

    <div className="flex flex-col gap-2.5">
      <Button
        variant="outline"
        onClick={onNewTab}
        className="h-auto justify-start gap-3 rounded-xl px-3.5 py-3 text-left"
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] border border-[rgb(var(--wb-node-blue-border))] bg-[rgb(var(--wb-node-blue-bg))] text-[rgb(var(--wb-node-blue-fg))]">
          <CopyPlus size={16} />
        </span>
        <span className="flex min-w-0 flex-col whitespace-normal">
          <span className="text-[13px] font-semibold text-[rgb(var(--wb-color-text-primary))]">Open in New Tab</span>
          <span className="text-[12px] font-normal text-[rgb(var(--wb-color-text-secondary))]">
            Keep your current work and open this workflow in a separate tab.
          </span>
        </span>
      </Button>

      <Button
        variant="outline"
        onClick={onReplace}
        className="h-auto justify-start gap-3 rounded-xl border-[rgb(var(--wb-node-amber-border))] px-3.5 py-3 text-left hover:border-[rgb(var(--wb-color-status-warning))] hover:bg-[rgb(var(--wb-node-amber-bg))]"
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] border border-[rgb(var(--wb-node-amber-border))] bg-[rgb(var(--wb-node-amber-bg))] text-[rgb(var(--wb-node-amber-fg))]">
          <Replace size={16} />
        </span>
        <span className="flex min-w-0 flex-col whitespace-normal">
          <span className="text-[13px] font-semibold text-[rgb(var(--wb-color-text-primary))]">Replace Current</span>
          <span className="text-[12px] font-normal text-[rgb(var(--wb-color-text-secondary))]">
            Overwrite the current active workflow with the imported data.
          </span>
        </span>
      </Button>
    </div>
  </Dialog>
);

export default ImportModal;
