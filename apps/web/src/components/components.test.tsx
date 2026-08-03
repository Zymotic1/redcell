import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { EmptyState } from './EmptyState.tsx';
import { BrandMark } from './BrandMark.tsx';

describe('EmptyState', () => {
  it('renders title, body and optional action (the live-data-only pattern)', () => {
    render(
      <EmptyState title="No engagements yet" action={<button>Create</button>}>
        Create one to begin.
      </EmptyState>,
    );
    expect(screen.getByText('No engagements yet')).toBeInTheDocument();
    expect(screen.getByText('Create one to begin.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create' })).toBeInTheDocument();
  });
});

describe('BrandMark', () => {
  it('renders the brand name', () => {
    render(<BrandMark />);
    expect(screen.getByText('RedCell')).toBeInTheDocument();
  });
});
