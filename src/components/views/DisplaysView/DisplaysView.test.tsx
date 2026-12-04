import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { TopologyDisplay } from '../../../api/displays';
import { DisplaysView } from './DisplaysView';

const display: TopologyDisplay = {
  id: 'd1', number: 1, name: 'DELL U2723QE', manufacturer: 'DEL', model: 'U2723QE', bounds: null, resolution: { width: 1920, height: 1080 },
  scaleFactor: null, dpi: null, isPrimary: true, isInternal: false, isTouch: false, orientation: '', isY70: false,
  ddcEnabled: true, hostingSupported: true, ownedByDevicePanel: false, assignedPanelDeviceId: 'panel-1', assignedPanelName: 'DELL',
};

vi.mock('../../../hooks/useDisplayTopology', () => ({
  useDisplayTopology: () => ({
    topology: { hostingSupported: true, displays: [display], hint: '' },
    loading: false,
    refresh: vi.fn(),
  }),
}));

vi.mock('./DisplayBrightnessRow', () => ({ DisplayBrightnessRow: () => null }));

describe('DisplaysView with the Nexus panel on', () => {
  it('offers no Add widget button; widgets are added on the panel itself', () => {
    render(<DisplaysView serviceOnline onDeviceSelect={vi.fn()} />);
    expect(screen.getByRole('switch', { name: 'displays.panel.active' })).toBeChecked();
    expect(screen.queryByText(/addWidget/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /addWidget/i })).toBeNull();
  });
});
