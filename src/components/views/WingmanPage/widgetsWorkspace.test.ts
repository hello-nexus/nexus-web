import { describe, expect, it } from 'vitest';
import type { WingmanWidget } from '../../../api/wingmanWidgets';
import { orderWidgets, widgetAskPrompt, widgetTextLimit } from './widgetsWorkspace';
import { MAX_ASK_CHARS } from './wingmanUtils';

const widget = (id: string, name: string): WingmanWidget => ({
  id, name, version: '1.0.0', sizes: ['2x2'], defaultSize: '2x2', sensorsRead: [], appData: false,
  requested: { hosts: [] }, approved: { hosts: [] }, pending: { hosts: [] }, errorCount: 0,
});
const cpu = widget('local.wingman.cpu', 'CPU');
const clock = widget('local.wingman.clock', 'Clock');
const t = (key: string, params?: Record<string, string | number>) => `${key}|${params?.request ?? ''}|${params?.id ?? ''}`;

describe('orderWidgets', () => {
  it('puts widgets touched this visit first, newest touch first, and keeps service order for the rest', () => {
    const other = widget('local.wingman.other', 'Other');
    expect(orderWidgets([other, clock, cpu], [cpu.id, clock.id]).map(w => w.id)).toEqual([cpu.id, clock.id, other.id]);
    expect(orderWidgets([other, clock, cpu], []).map(w => w.id)).toEqual([other.id, clock.id, cpu.id]);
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
