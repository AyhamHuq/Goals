import { render, screen } from '@testing-library/react';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';

vi.mock('../../utils/errorReporter', () => ({ reportError: vi.fn() }));

import { reportError } from '../../utils/errorReporter';
import { ErrorBoundary } from '../ErrorBoundary';

function Thrower(): never {
  throw new Error('render exploded');
}

beforeEach(() => {
  vi.mocked(reportError).mockReset();
  // React logs caught render errors to console.error
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('ErrorBoundary', () => {
  it('shows the fallback and reports the render error with its component stack', () => {
    render(
      <ErrorBoundary>
        <Thrower />
      </ErrorBoundary>,
    );
    expect(screen.getByText('Something went wrong')).toBeInTheDocument();
    expect(screen.getByText('render exploded')).toBeInTheDocument();
    expect(reportError).toHaveBeenCalledTimes(1);
    expect(reportError).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'render',
        message: 'render exploded',
        stack: expect.stringContaining('render exploded'),
        componentStack: expect.stringContaining('Thrower'),
      }),
    );
  });

  it('reports nothing and renders its children when nothing throws', () => {
    render(
      <ErrorBoundary>
        <p>all good</p>
      </ErrorBoundary>,
    );
    expect(screen.getByText('all good')).toBeInTheDocument();
    expect(reportError).not.toHaveBeenCalled();
  });
});
