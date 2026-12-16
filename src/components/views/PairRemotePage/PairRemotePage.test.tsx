import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../common/PairRemote/PairRemoteContent', () => ({
  PairRemoteContent: (p: { layout: string; active: boolean; connectedCount?: number }) => (
    <div data-testid="pair-content" data-layout={p.layout} data-active={String(p.active)} data-count={p.connectedCount} />
  ),
}));
vi.mock('../ServiceRequired', () => ({ ServiceRequired: () => <div data-testid="service-required" /> }));

import { PairRemotePage } from './PairRemotePage';

const base = { connectedCount: 3, remoteEnabled: true, onRemoteEnabledChange: vi.fn() };

describe('PairRemotePage', () => {
  it('renders the pairing content in the grid layout when the service is online', () => {
    render(<PairRemotePage serviceOnline {...base} />);
    const content = screen.getByTestId('pair-content');
    expect(content).toHaveAttribute('data-layout', 'grid');
    expect(content).toHaveAttribute('data-active', 'true');
    expect(content).toHaveAttribute('data-count', '3');
  });

  it('asks for the service while it is offline', () => {
    render(<PairRemotePage serviceOnline={false} {...base} />);
    expect(screen.getByTestId('service-required')).toBeInTheDocument();
    expect(screen.queryByTestId('pair-content')).toBeNull();
  });
});
