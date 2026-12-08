import React, { useId, useState } from 'react';
import { geminiService } from '../services/geminiService';
import { ArrowUp, Loader2, Sparkles } from 'lucide-react';
import { Button } from '@tiphys/ui-platform';
import { getWorkflowRuntime } from '../platform/runtime';

interface AIAssistantProps {
  onGenerate: (yaml: string) => void;
}

const STARTER_PROMPTS = [
  {
    title: 'Parallel ETL pipeline',
    prompt: 'Create a four-step Python pipeline: collect sample records, validate and transform them in parallel, then publish a summary.',
  },
  {
    title: 'Build, test & approval gate',
    prompt: 'Build a container image, run unit and integration tests in parallel, suspend for manual approval, then deploy.',
  },
  {
    title: 'Fan-out batch processor',
    prompt: 'Generate a JSON list of partitions, process each partition in parallel with a loop step, then aggregate the results.',
  },
] as const;

const AIAssistant: React.FC<AIAssistantProps> = ({ onGenerate }) => {
  const promptId = useId();
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canUseAI = getWorkflowRuntime().shell.featureFlags.aiAssistant && getWorkflowRuntime().shell.permissions.canUseAI;

  const handleGenerate = async () => {
    if (loading || !prompt.trim() || !canUseAI) return;

    setLoading(true);
    setError(null);

    try {
      const yamlContent = await geminiService.generateWorkflow(prompt);
      onGenerate(yamlContent);
      setPrompt('');
    } catch {
      setError('Failed to generate workflow through the platform AI gateway. Please try again later.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-[rgb(var(--wb-color-bg-surface))]">
      <div className="border-b border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-sidebar))] px-4 py-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] border border-[rgb(var(--wb-node-blue-border))] bg-[rgb(var(--wb-node-blue-bg))] text-[rgb(var(--wb-node-blue-fg))]">
            <Sparkles size={14} />
          </div>
          <div className="min-w-0">
            <h2 className="text-[13.5px] font-semibold tracking-[-0.01em] text-[rgb(var(--wb-color-text-primary))]">
              AI Assistant
            </h2>
            <p className="text-[12px] text-[rgb(var(--wb-color-text-muted))]">
              Draft an Argo workflow from a plain-language description.
            </p>
          </div>
        </div>
      </div>

      <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <div className="flex flex-col gap-3">
          {!canUseAI && (
            <div
              role="alert"
              className="rounded-lg border border-[rgb(var(--wb-node-amber-border))] bg-[rgb(var(--wb-node-amber-bg))] px-3 py-2.5 text-[12.5px] text-[rgb(var(--wb-node-amber-fg))]"
            >
              AI assistance is disabled by the platform for this environment or role.
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-[rgb(var(--wb-color-status-error)/0.3)] bg-[rgb(var(--wb-color-status-error)/0.08)] px-3 py-2.5 text-[12.5px] text-[rgb(var(--wb-color-status-error))]"
            >
              {error}
            </div>
          )}

          <div>
            <p className="mb-2 text-[11.5px] font-medium text-[rgb(var(--wb-color-text-muted))]">
              Try an example prompt
            </p>
            <div className="flex flex-col gap-1.5">
              {STARTER_PROMPTS.map((example) => (
                <button
                  key={example.title}
                  type="button"
                  disabled={!canUseAI || loading}
                  onClick={() => setPrompt(example.prompt)}
                  className="group rounded-lg border border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-base))] px-3 py-2 text-left transition-colors hover:border-[rgb(var(--wb-color-border-strong))] hover:bg-[rgb(var(--wb-color-bg-surface-hover))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgb(var(--wb-color-accent-primary))] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span className="block text-[12.5px] font-medium text-[rgb(var(--wb-color-text-primary))]">
                    {example.title}
                  </span>
                  <span className="mt-0.5 line-clamp-2 block text-[11.5px] leading-snug text-[rgb(var(--wb-color-text-muted))]">
                    {example.prompt}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="border-t border-[rgb(var(--wb-color-border-hairline))] bg-[rgb(var(--wb-color-bg-sidebar))] p-3.5">
        <div className="rounded-xl border border-[rgb(var(--wb-color-border-subtle))] bg-[rgb(var(--wb-color-bg-surface))] p-2.5 wb-shadow-e1 transition-colors focus-within:border-[rgb(var(--wb-color-accent-primary))] focus-within:ring-2 focus-within:ring-[rgb(var(--wb-color-accent-primary)/0.16)]">
          <label
            htmlFor={promptId}
            className="mb-1.5 block text-[11.5px] font-medium tracking-[-0.01em] text-[rgb(var(--wb-color-text-muted))]"
          >
            Describe the workflow
          </label>
          <textarea
            id={promptId}
            rows={4}
            className="max-h-44 w-full resize-none border-0 bg-transparent p-0 text-[13px] leading-relaxed text-[rgb(var(--wb-color-text-primary))] outline-none placeholder:text-[rgb(var(--wb-color-text-muted))]"
            placeholder="Describe steps, branches, images, or schedules…"
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                void handleGenerate();
              }
            }}
          />

          <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[rgb(var(--wb-color-border-hairline))] pt-2.5">
            <span className="truncate text-[11px] text-[rgb(var(--wb-color-text-muted))]">
              <kbd className="wb-kbd mr-1">Enter</kbd> to generate
            </span>
            <Button
              size="sm"
              onClick={() => {
                void handleGenerate();
              }}
              disabled={loading || !prompt.trim() || !canUseAI}
              className="h-7 shrink-0 whitespace-nowrap rounded-[7px] px-2.5 text-[12px]"
            >
              {loading ? <Loader2 size={13} className="animate-spin" /> : <ArrowUp size={13} />}
              <span>{loading ? 'Generating…' : 'Generate Workflow'}</span>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AIAssistant;
