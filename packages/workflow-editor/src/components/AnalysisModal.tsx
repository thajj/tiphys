import React from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import { Button, Dialog } from '@tiphys/ui-platform';

interface AnalysisModalProps {
  isOpen: boolean;
  onClose: () => void;
  result: string | null;
  isLoading: boolean;
}

const AnalysisModal: React.FC<AnalysisModalProps> = ({ isOpen, onClose, result, isLoading }) => (
  <Dialog
    open={isOpen}
    onClose={onClose}
    fullScreenOnMobile
    className="w-[min(100%,44rem)] md:max-h-[min(88vh,860px)] md:min-h-[min(64vh,640px)] max-md:h-full max-md:w-full max-md:max-w-none max-md:rounded-none"
    title={
      <span className="flex items-center gap-2">
        <Sparkles size={16} className="text-[rgb(var(--wb-color-accent-primary))]" />
        Workflow Analysis
      </span>
    }
    footer={<Button onClick={onClose}>Close Report</Button>}
  >
    {isLoading ? (
      <div className="flex min-h-[240px] flex-col items-center justify-center gap-3">
        <Loader2 size={28} className="animate-spin text-[rgb(var(--wb-color-accent-primary))]" />
        <p className="text-[13px] text-[rgb(var(--wb-color-text-secondary))]">
          Analyzing workflow structure and best practices…
        </p>
      </div>
    ) : (
      <div className="whitespace-pre-wrap text-[13px] leading-6 text-[rgb(var(--wb-color-text-primary))]">
        {result}
      </div>
    )}
  </Dialog>
);

export default AnalysisModal;
