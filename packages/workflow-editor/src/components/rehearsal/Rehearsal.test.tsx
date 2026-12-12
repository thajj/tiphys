import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createStarterWorkflow } from '../../workflows/starterWorkflow';
import { Rehearsal } from './Rehearsal';

function setup() {
  const { nodes, edges, spec } = createStarterWorkflow('workflows');
  render(<Rehearsal nodes={nodes} edges={edges} spec={spec} starter />);
}

const button = (name: string) => screen.getByRole('button', { name });

describe('Rehearsal controls', () => {
  it('moves the timeline focus, graph selection and settings together', () => {
    setup();
    const first = button('Inspect collect');
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    const validate = button('Inspect validate');
    expect(validate).toHaveFocus();
    expect(validate.tabIndex).toBe(0);
    expect(first.tabIndex).toBe(-1);
    expect(button('Select validate, succeeded')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('heading', { name: 'validate' })).toBeVisible();
    fireEvent.keyDown(validate, { key: 'End' });
    expect(button('Inspect publish')).toHaveFocus();
    fireEvent.keyDown(button('Inspect publish'), { key: 'Home' });
    expect(first).toHaveFocus();
  });

  it('restores a blocked step without discarding its duration override', () => {
    setup();
    fireEvent.click(button('Inspect publish'));
    const duration = () => screen.getByRole('spinbutton', { name: 'Duration in seconds' });
    fireEvent.change(duration(), { target: { value: '10' } });
    fireEvent.click(button('Inspect validate'));
    fireEvent.click(button('Fail step'));
    fireEvent.click(button('Inspect publish'));
    expect(duration()).toBeDisabled();
    fireEvent.click(button('Restore validate'));
    expect(duration()).toBeEnabled();
    expect(duration()).toHaveValue(10);
    expect(screen.getByLabelText('Scenario duration')).toHaveTextContent('26s');
  });

  it('rejects fractional parallelism and reverts an edit with Escape', () => {
    setup();
    const limit = screen.getByRole('spinbutton', { name: 'Parallel steps' });
    const total = screen.getByLabelText('Scenario duration');
    fireEvent.focus(limit);
    fireEvent.change(limit, { target: { value: '1.5' } });
    expect(limit).toHaveAccessibleDescription(/whole number/);
    expect(total).toHaveTextContent('24s');
    fireEvent.change(limit, { target: { value: '1' } });
    expect(total).toHaveTextContent('32s');
    fireEvent.keyDown(limit, { key: 'Escape' });
    expect(limit).toHaveValue(null);
    expect(total).toHaveTextContent('24s');
  });
});
