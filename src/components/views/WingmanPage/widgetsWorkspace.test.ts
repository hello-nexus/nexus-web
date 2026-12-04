import { describe, expect, it } from 'vitest';
import type { WingmanExchange } from '../../../api/wingman';
import type { WingmanWidget } from '../../../api/wingmanWidgets';
import { orderWidgets, widgetAskPrompt, widgetExchangeIds, widgetTextLimit } from './widgetsWorkspace';
import { MAX_ASK_CHARS } from './wingmanUtils';

const widget = (id: string, name: string): WingmanWidget => ({
  id, name, version: '1.0.0', sizes: ['2x2'], defaultSize: '2x2', sensorsRead: [], appData: false,
  requested: { hosts: [], actions: [] }, approved: { hosts: [], actions: [] }, pending: { hosts: [], actions: [] }, errorCount: 0,
});
const exchange = (id: string, tool: string, args: Record<string, unknown>, ok = true, summary = ''): WingmanExchange => ({
  id, ts: '2026-12-01T10:00:00Z', question: 'q', answer: 'a', provider: 'p', model: 'm', effort: 'low', durationMs: 1, error: null,
  actions: [{ tool, args, ok, summary, ts: '2026-12-01T10:00:00Z' }],
} as unknown as WingmanExchange);

const cpu = widget('local.wingman.cpu', 'CPU');
const clock = widget('local.wingman.clock', 'Clock');
const t = (key: string, params?: Record<string, string | number>) => `${key}|${params?.request ?? ''}|${params?.id ?? ''}`;

describe('widgetExchangeIds', () => {
  it('reads the written id from the start of the action summary, even when the summary is cut short', () => {
    const exchanges = [
      exchange('e1', 'create_widget', { name: 'CPU' }, true, '{"ok":true,"id":"local.wingman.cpu","version":"1.0.0","placement":"requ'),
      exchange('e2', 'update_widget', { id: 'local.wingman.cpu' }),
    ];
    expect(widgetExchangeIds(exchanges, [cpu, clock]).get(cpu.id)).toBe('e2');
    expect(widgetExchangeIds(exchanges, [cpu, clock]).has(clock.id)).toBe(false);
  });

  it('never matches a widget whose id only starts with the written one', () => {
    const longer = widget('local.wingman.cpu-temp', 'CPU temp');
    const exchanges = [exchange('e1', 'create_widget', {}, true, '{"ok":true,"id":"local.wingman.cpu","version":"1.0.0"')];
    const ids = widgetExchangeIds(exchanges, [cpu, longer]);
    expect(ids.get(cpu.id)).toBe('e1');
    expect(ids.has(longer.id)).toBe(false);
  });

  it('falls back to the slug a create passed, expanded to the full id', () => {
    const exchanges = [exchange('e1', 'create_widget', { id: 'clock' })];
    expect(widgetExchangeIds(exchanges, [clock]).get(clock.id)).toBe('e1');
  });

  it('ignores failed writes and other tools', () => {
    const exchanges = [exchange('e1', 'create_widget', { id: 'cpu' }, false), exchange('e2', 'list_widgets', { id: 'cpu' })];
    expect(widgetExchangeIds(exchanges, [cpu]).size).toBe(0);
  });
});

describe('orderWidgets', () => {
  it('puts the most recently written widget first and keeps service order for the rest', () => {
    const other = widget('local.wingman.other', 'Other');
    const exchanges = [exchange('e1', 'create_widget', { id: 'clock' }), exchange('e2', 'create_widget', { id: 'cpu' })];
    const ids = widgetExchangeIds(exchanges, [other, clock, cpu]);
    expect(orderWidgets([other, clock, cpu], exchanges, ids).map(w => w.id)).toEqual([cpu.id, clock.id, other.id]);
  });
});

describe('widget ask text', () => {
  it('asks to update a target widget and to create otherwise', () => {
    expect(widgetAskPrompt(t, 'x', cpu)).toBe('wingman.widgets.askUpdate|x|local.wingman.cpu');
    expect(widgetAskPrompt(t, 'x', null)).toBe('wingman.widgets.askCreate|x|');
  });

  it('keeps the whole ask under the limit', () => {
    const limit = widgetTextLimit(t, cpu);
    expect(limit + widgetAskPrompt(t, '', cpu).length).toBeLessThanOrEqual(MAX_ASK_CHARS);
  });
});
