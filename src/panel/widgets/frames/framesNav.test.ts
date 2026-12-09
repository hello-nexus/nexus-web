import { describe, it, expect } from 'vitest';
import { onOpenFramesGame, requestOpenFramesGame, resolveFramesTab } from './framesNav';

describe('framesNav', () => {
  it('announces the gameKey via the window event, and stops after unsubscribe', () => {
    const received: string[] = [];
    const off = onOpenFramesGame(gameKey => { received.push(gameKey); });

    requestOpenFramesGame('steam:730');
    expect(received).toEqual(['steam:730']);

    off();
    requestOpenFramesGame('steam:440');
    expect(received).toEqual(['steam:730']);
  });

  it('is a no-op with no listener registered', () => {
    expect(() => requestOpenFramesGame('steam:730')).not.toThrow();
  });

  it('resolves tabs, sending the retired reports tab to History and treating anything else as a gameKey', () => {
    expect(resolveFramesTab(null)).toEqual({ activeTab: 'history', selectedGameKey: null });
    expect(resolveFramesTab('history')).toEqual({ activeTab: 'history', selectedGameKey: null });
    expect(resolveFramesTab('reports')).toEqual({ activeTab: 'history', selectedGameKey: null });
    expect(resolveFramesTab('discover')).toEqual({ activeTab: 'discover', selectedGameKey: null });
    expect(resolveFramesTab('steam:730')).toEqual({ activeTab: 'history', selectedGameKey: 'steam:730' });
  });
});
