import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { readFileSync } from 'fs';
import { join } from 'path';
import { Spinner } from './Spinner';

describe('Spinner dynamic loading', () => {
  it('renders rotating icon with simple label', () => {
    const { container } = render(<Spinner label="Loading jobs..." />);
    expect(screen.getByText('Loading jobs...')).toBeTruthy();
    expect(screen.getByRole('status')).toBeTruthy();
    expect(container.querySelector('.animate-spin')).toBeTruthy();
  });

  it('global css defines rotation for every loading class used', () => {
    const css = readFileSync(join(process.cwd(), 'src/styles/global.css'), 'utf8');
    for (const cls of ['.animate-spin', '.spinning', '.spin', '.spinner', '.skeleton-line', '.skeleton-shimmer']) {
      expect(css).toContain(cls);
    }
    expect(css).toContain('@keyframes spin');
    expect(css).toContain('@keyframes skeleton-shimmer');
    // Reduced motion: loading still pulses, never static
    expect(css).toContain('@keyframes loading-pulse');
  });
});
