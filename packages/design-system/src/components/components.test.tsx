import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SeverityChip } from './Severity.tsx';
import { AuthorizationBadge } from './AuthorizationBadge.tsx';
import { StatusPill } from './StatusPill.tsx';
import { StatTile } from './StatTile.tsx';

describe('SeverityChip', () => {
  it('renders the label and severity class', () => {
    render(<SeverityChip level="critical" />);
    const el = screen.getByText('Critical');
    expect(el).toHaveClass('rc-sev', 'rc-sev--critical');
    expect(el).toHaveAttribute('data-severity', 'critical');
  });
});

describe('AuthorizationBadge', () => {
  it('shows Authorized with success tone', () => {
    render(<AuthorizationBadge state="authorized" />);
    const el = screen.getByRole('status');
    expect(el).toHaveClass('rc-pill--success');
    expect(el).toHaveAttribute('data-auth-state', 'authorized');
  });

  it('shows expired with danger tone (the trust signal must read red)', () => {
    render(<AuthorizationBadge state="expired" />);
    expect(screen.getByRole('status')).toHaveClass('rc-pill--danger');
  });
});

describe('StatusPill', () => {
  it('applies the requested tone', () => {
    render(<StatusPill tone="accent">Running</StatusPill>);
    expect(screen.getByText('Running')).toHaveClass('rc-pill--accent');
  });
});

describe('StatTile', () => {
  it('renders label, value and sub', () => {
    render(<StatTile label="Open findings" value={12} sub="+3 this week" />);
    expect(screen.getByText('Open findings')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('+3 this week')).toBeInTheDocument();
  });
});
