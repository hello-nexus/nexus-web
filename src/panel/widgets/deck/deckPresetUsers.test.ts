import { describe, it, expect, vi, beforeEach } from 'vitest';
import { findOtherDeckPresetUsage, findOtherDeckPresetUsers } from './deckPresetUsers';

const mockInstances = vi.fn();
const mockDecks = vi.fn();
const mockPanels = vi.fn();
const mockPrefs = vi.fn();
vi.mock('../../../api/deck', () => ({ getDeckInstances: () => mockInstances() }));
vi.mock('../../../api/streamdeck', () => ({ getStreamDecks: () => mockDecks() }));
vi.mock('../../../api/panel', () => ({ fetchPanelDevices: () => mockPanels() }));
vi.mock('../../../api/profiles', () => ({ fetchPreferences: () => mockPrefs() }));

const layoutWith = (...ids: string[]) => ({ pages: [{ id: 'pg', widgets: ids.map(id => ({ id, type: 'deck' })) }] });

beforeEach(() => {
  vi.clearAllMocks();
  mockDecks.mockResolvedValue([{ instanceId: 'streamdeck:SN1', name: 'Stream Deck +' }]);
  mockPrefs.mockResolvedValue({ panel: { dashboardLayout: layoutWith('dash-1') } });
  mockPanels.mockResolvedValue({
    devices: [
      { id: 'y70', displayName: 'HYTE Y70', layout: { pages: [], docked: { id: 'dock-1', type: 'deck' } } },
      { id: 'strip', displayName: '', portraitLayout: layoutWith('port-1') },
    ],
  });
});

describe('findOtherDeckPresetUsers', () => {
  it('names every other deck and widget on the preset, skipping itself and other presets', async () => {
    mockInstances.mockResolvedValue({
      'widget:self': { mode: 'custom', activePresetId: 'x' },
      'streamdeck:SN1': { mode: 'custom', activePresetId: 'x' },
      'widget:dash-1': { mode: 'custom', activePresetId: 'x' },
      'widget:dock-1': { mode: 'custom', activePresetId: 'x' },
      'widget:port-1': { mode: 'custom', activePresetId: 'x' },
      'widget:elsewhere': { mode: 'custom', activePresetId: 'y' },
    });
    expect(await findOtherDeckPresetUsers('x', 'widget:self', 'Dashboard')).toEqual(['Stream Deck +', 'Dashboard', 'HYTE Y70', 'strip']);
  });

  it('leaves out a widget no layout holds any more', async () => {
    mockInstances.mockResolvedValue({
      'widget:self': { mode: 'custom', activePresetId: 'x' },
      'widget:removed': { mode: 'custom', activePresetId: 'x' },
    });
    expect(await findOtherDeckPresetUsers('x', 'widget:self', 'Dashboard')).toEqual([]);
  });

  it('fetches nothing else when no other instance uses the preset', async () => {
    mockInstances.mockResolvedValue({ 'streamdeck:SN1': { mode: 'custom', activePresetId: 'x' } });
    expect(await findOtherDeckPresetUsers('x', 'streamdeck:SN1', 'Dashboard')).toEqual([]);
    expect(mockDecks).not.toHaveBeenCalled();
    expect(mockPanels).not.toHaveBeenCalled();
    expect(mockPrefs).not.toHaveBeenCalled();
  });
});

describe('findOtherDeckPresetUsage', () => {
  it('counts every other user, including two widgets on one layout that share a name', async () => {
    mockPrefs.mockResolvedValue({ panel: { dashboardLayout: layoutWith('dash-1', 'dash-2') } });
    mockInstances.mockResolvedValue({
      'widget:self': { mode: 'custom', activePresetId: 'x' },
      'streamdeck:SN1': { mode: 'custom', activePresetId: 'x' },
      'widget:dash-1': { mode: 'custom', activePresetId: 'x' },
      'widget:dash-2': { mode: 'custom', activePresetId: 'x' },
      'widget:removed': { mode: 'custom', activePresetId: 'x' },
    });
    expect(await findOtherDeckPresetUsage('x', 'widget:self', 'Dashboard')).toEqual({ count: 3, names: ['Stream Deck +', 'Dashboard'] });
  });

  it('is empty when nothing else uses the preset', async () => {
    mockInstances.mockResolvedValue({ 'widget:self': { mode: 'custom', activePresetId: 'x' } });
    expect(await findOtherDeckPresetUsage('x', 'widget:self', 'Dashboard')).toEqual({ count: 0, names: [] });
  });
});
