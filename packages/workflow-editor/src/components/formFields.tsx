import React, { useId } from 'react';
import { cn } from '@tiphys/ui-platform';

export const fieldControlClassName =
  'w-full rounded-lg border border-[rgb(var(--wb-color-border-subtle))] bg-[rgb(var(--wb-color-bg-surface))] px-2.5 py-1.5 text-[13px] leading-5 text-[rgb(var(--wb-color-text-primary))] placeholder:text-[rgb(var(--wb-color-text-muted))] outline-none transition-colors hover:border-[rgb(var(--wb-color-border-strong))] focus-visible:border-[rgb(var(--wb-color-accent-primary))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgb(var(--wb-color-accent-primary)/0.2)] disabled:opacity-50';

type FieldShellProps = {
  label: string;
  helperText?: string;
  className?: string;
  children: (id: string) => React.ReactNode;
};

function FieldShell({ label, helperText, className, children }: FieldShellProps) {
  const id = useId();
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-[12px] font-medium tracking-[-0.01em] text-[rgb(var(--wb-color-text-secondary))]">
        {label}
      </label>
      {children(id)}
      {helperText ? (
        <p className="text-[11.5px] leading-relaxed text-[rgb(var(--wb-color-text-muted))]">{helperText}</p>
      ) : null}
    </div>
  );
}

type TextFieldProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'id'> & {
  label: string;
  helperText?: string;
  wrapperClassName?: string;
};

export function TextField({ label, helperText, wrapperClassName, className, ...props }: TextFieldProps) {
  return (
    <FieldShell label={label} helperText={helperText} className={wrapperClassName}>
      {(id) => <input id={id} className={cn(fieldControlClassName, className)} {...props} />}
    </FieldShell>
  );
}

type SelectFieldProps = Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'id'> & {
  label: string;
  helperText?: string;
  wrapperClassName?: string;
};

export function SelectField({ label, helperText, wrapperClassName, className, children, ...props }: SelectFieldProps) {
  return (
    <FieldShell label={label} helperText={helperText} className={wrapperClassName}>
      {(id) => (
        <select id={id} className={cn(fieldControlClassName, className)} {...props}>
          {children}
        </select>
      )}
    </FieldShell>
  );
}

type TextAreaFieldProps = Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'id'> & {
  label: string;
  helperText?: string;
  wrapperClassName?: string;
};

export function TextAreaField({ label, helperText, wrapperClassName, className, ...props }: TextAreaFieldProps) {
  return (
    <FieldShell label={label} helperText={helperText} className={wrapperClassName}>
      {(id) => <textarea id={id} className={cn(fieldControlClassName, 'resize-y', className)} {...props} />}
    </FieldShell>
  );
}
