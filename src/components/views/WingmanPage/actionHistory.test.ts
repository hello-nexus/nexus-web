import { describe, expect, it } from 'vitest';
import type { WingmanAction, WingmanExchange } from '../../../api/wingman';
import { describeAction, historyEntries, isHistoryAction } from './actionHistory';

const t = (key: string, params?: Record<string, string | number>) =>
  params ? `${key} ${Object.entries(params).map(([k, v]) => `${k}=${v}`).join(' ')}` : key;

const action = (tool: string, args: Record<string, unknown> = {}, ok = true, ts = '2026-11-04T10:00:00Z'): WingmanAction => ({ tool, args, ok, summary: '', ts });

describe('isHistoryAction', () => {
  it('keeps successful changing tools and drops reads and failures', () => {
    expect(isHistoryAction(action('set_static_color'))).toBe(true);
    expect(isHistoryAction(action('apply_profile'))).toBe(true);
    expect(isHistoryAction(action('get_lighting_state'))).toBe(false);
    expect(isHistoryAction(action('list_profiles'))).toBe(false);
    expect(isHistoryAction(action('query_events'))).toBe(false);
    expect(isHistoryAction(action('set_brightness', {}, false))).toBe(false);
  });
});

describe('historyEntries', () => {
  it('flattens changes across exchanges, newest first, keeping the owning exchange id', () => {
    const exchange = (id: string, actions: WingmanAction[]) => ({ id, actions }) as WingmanExchange;
    const entries = historyEntries([
      exchange('a', [action('get_sensors'), action('stop_lighting', {}, true, '2026-11-04T09:00:00Z')]),
      exchange('b', [action('set_brightness', { percent: 20 }, true, '2026-11-04T12:00:00Z')]),
    ]);
    expect(entries.map((e) => [e.exchangeId, e.action.tool])).toEqual([['b', 'set_brightness'], ['a', 'stop_lighting']]);
  });
});

describe('describeAction', () => {
  it('builds a translated description from the tool and its key args', () => {
    expect(describeAction(t, action('set_static_color', { color: ' yellow ' }))).toBe('wingman.history.lightingColor color=yellow');
    expect(describeAction(t, action('set_brightness', { percent: 59.6 }))).toBe('wingman.history.brightness percent=60');
    expect(describeAction(t, action('set_global_fan_speed', { percent: 70 }))).toBe('wingman.history.fanSpeed percent=70');
    expect(describeAction(t, action('apply_profile', { profile: 'Gaming' }))).toBe('wingman.history.profile profile=Gaming');
    expect(describeAction(t, action('apply_cooling_preset', { preset: 'silent' }))).toBe('wingman.history.coolingPreset preset=silent');
    expect(describeAction(t, action('apply_lighting_scenario', { scenario: 'movie' }))).toBe('wingman.history.lightingScenario scenario=movie');
    expect(describeAction(t, action('set_fan_curve'))).toBe('wingman.history.fanCurve');
    expect(describeAction(t, action('calibrate_fans'))).toBe('wingman.history.calibrate');
    expect(describeAction(t, action('stop_lighting'))).toBe('wingman.history.lightingStop');
  });

  it('falls back to a generic line when the key arg is missing or the tool is unknown', () => {
    expect(describeAction(t, action('set_static_color', {}))).toBe('wingman.history.generic');
    expect(describeAction(t, action('something_new'))).toBe('wingman.history.generic');
  });
});

describe('new tools and nexus_action entries', () => {
  const nx = (name: string, args: Record<string, unknown> = {}, ok = true) => action('nexus_action', { action: name, args }, ok);

  it('counts only the nexus_action entries that change something, and only when they worked', () => {
    for (const name of ['lighting.setMode', 'obs.setScene', 'obs.toggleRecording', 'obs.toggleStreaming', 'homeAssistant.setEntity', 'notify.show']) {
      expect(isHistoryAction(nx(name))).toBe(true);
    }
    for (const name of ['obs.status', 'homeAssistant.entities', 'lighting.devices', 'nope']) expect(isHistoryAction(nx(name))).toBe(false);
    expect(isHistoryAction(nx('obs.setScene', {}, false))).toBe(false);
    expect(isHistoryAction(action('list_nexus_settings'))).toBe(false);
    expect(isHistoryAction(action('set_nexus_setting', { key: 'app.themeMode', value: 'dark' }))).toBe(true);
    expect(isHistoryAction(action('set_thermal_guard', { enabled: true }))).toBe(true);
  });

  it('labels each action', () => {
    expect(describeAction(t, nx('lighting.setMode', { mode: 'music' }))).toBe('wingman.history.lightingMode');
    expect(describeAction(t, nx('obs.setScene', { name: 'Gameplay' }))).toBe('wingman.history.obsScene scene=Gameplay');
    expect(describeAction(t, nx('obs.setScene'))).toBe('wingman.history.generic');
    expect(describeAction(t, nx('obs.toggleRecording'))).toBe('wingman.history.obsRecording');
    expect(describeAction(t, nx('obs.toggleStreaming'))).toBe('wingman.history.obsStreaming');
    expect(describeAction(t, nx('homeAssistant.setEntity', { id: 'light.desk' }))).toBe('wingman.history.homeAssistant entity=light.desk');
    expect(describeAction(t, nx('homeAssistant.setEntity'))).toBe('wingman.history.homeAssistantAny');
    expect(describeAction(t, nx('notify.show', { title: 'Hi' }))).toBe('wingman.history.notify');
  });

  it('labels the thermal guard and master brightness by what the arguments change', () => {
    expect(describeAction(t, action('set_thermal_guard', { endFullSpeed: true }))).toBe('wingman.history.guardEndFullSpeed');
    expect(describeAction(t, action('set_thermal_guard', { acknowledgeTrip: true }))).toBe('wingman.history.guardAcknowledge feature=cooling.guard.label');
    expect(describeAction(t, action('set_thermal_guard', { limitC: 90 }))).toBe('wingman.history.guard feature=cooling.guard.label');
    expect(describeAction(t, action('set_brightness', { masterScalesDevices: true }))).toBe('wingman.history.brightnessMode');
    expect(describeAction(t, action('set_brightness', { percent: 40 }))).toBe('wingman.history.brightness percent=40');
  });

  it('shows a setting by its existing label, and the raw key when there is none', () => {
    expect(describeAction(t, action('set_nexus_setting', { key: 'app.updateMode', value: 'notify' }))).toBe('wingman.history.setting setting=settings.updates.mode.label');
    expect(describeAction(t, action('set_nexus_setting', { key: 'health.cooling', value: false }))).toBe('wingman.history.setting setting=diagnostics.notify.cooling');
    expect(describeAction(t, action('set_nexus_setting', { key: 'health.highTemp', value: false }))).toBe('wingman.history.setting setting=wingman.confirm.alert.highTemp');
    expect(describeAction(t, action('set_nexus_setting', { key: 'app.dateFormat', value: 'system' }))).toBe('wingman.history.setting setting=settings.units.date.label');
    expect(describeAction(t, action('set_nexus_setting', { key: 'sound.volume', value: 30 }))).toBe('wingman.history.setting setting=sound.volume');
    // The label reads only the key, so the typed on, number and option fields and old entries that carry value all render alike.
    expect(describeAction(t, action('set_nexus_setting', { key: 'health.cooling', on: false }))).toBe('wingman.history.setting setting=diagnostics.notify.cooling');
    expect(describeAction(t, action('set_nexus_setting', { key: 'sound.volume', number: 30 }))).toBe('wingman.history.setting setting=sound.volume');
    expect(describeAction(t, action('set_nexus_setting', { key: 'app.updateMode', option: 'notify' }))).toBe('wingman.history.setting setting=settings.updates.mode.label');
    expect(describeAction(t, action('set_nexus_setting', { key: 'health.cooling', value: 'false' }))).toBe('wingman.history.setting setting=diagnostics.notify.cooling');
    expect(describeAction(t, action('set_nexus_setting', {}))).toBe('wingman.history.generic');
  });
});

