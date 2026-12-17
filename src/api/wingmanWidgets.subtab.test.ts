import { describe, expect, it } from 'vitest';
import { parseWingmanSubtab, wingmanEditSubtab, wingmanEffectEditSubtab } from './wingmanWidgets';

describe('Wingman page subtab', () => {
  it('round-trips a widget id into the Widgets tab with that widget selected', () => {
    expect(parseWingmanSubtab(wingmanEditSubtab('local.wingman.cpu'))).toEqual({ tab: 'widgets', widgetId: 'local.wingman.cpu', effectId: null });
  });
  it('round-trips a lighting effect id into the Lighting effects tab with that effect selected', () => {
    expect(parseWingmanSubtab(wingmanEffectEditSubtab('wmbeacon'))).toEqual({ tab: 'lighting', widgetId: null, effectId: 'wmbeacon' });
  });
  it('names the Widgets tab alone, or the chat tab', () => {
    expect(parseWingmanSubtab('widgets')).toEqual({ tab: 'widgets', widgetId: null, effectId: null });
    expect(parseWingmanSubtab('chat')).toEqual({ tab: 'chat', widgetId: null, effectId: null });
    expect(parseWingmanSubtab('scan')).toEqual({ tab: 'scan', widgetId: null, effectId: null });
    expect(parseWingmanSubtab('lighting')).toEqual({ tab: 'lighting', widgetId: null, effectId: null });
  });
  it('ignores an empty or unknown subtab and an id that is not a Wingman widget', () => {
    expect(parseWingmanSubtab(null)).toEqual({ tab: null, widgetId: null, effectId: null });
    expect(parseWingmanSubtab('other')).toEqual({ tab: null, widgetId: null, effectId: null });
    expect(parseWingmanSubtab('widgets:com.example.app')).toEqual({ tab: 'widgets', widgetId: null, effectId: null });
  });
});
