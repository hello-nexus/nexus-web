// @vitest-environment node
import { describe, expect, it } from 'vitest';
import rawCapabilities from '../../api/supportCapabilities.json';
import {
  isAssistRequestAllowedByCapabilities,
  isAssistTopicAllowedByCapabilities,
  matchAssistRouteCapability,
  type SupportCapabilitiesDocument,
} from '../../api/assistCapabilities';
import {
  getAssistRouteCapability,
  isAssistRequestAllowed,
  isAssistTopicAllowed,
} from '../../api/assistTransport';

describe('supportCapabilities.json schema and ASP.NET matcher rules', () => {
  it('validates supportCapabilities.json against the exact generated schema', () => {
    const doc = rawCapabilities as SupportCapabilitiesDocument;
    expect(doc.version).toBe(1);
    expect(Array.isArray(doc.routes)).toBe(true);
    expect(doc.routes.length).toBeGreaterThan(500);
    expect(Array.isArray(doc.topics)).toBe(true);
    expect(doc.topics.length).toBe(25);

    const validMethods = new Set(['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS', 'ANY']);
    const validClasses = new Set(['View', 'Change', 'Never']);
    for (const route of doc.routes) {
      expect(typeof route.method).toBe('string');
      expect(validMethods.has(route.method)).toBe(true);
      expect(typeof route.template).toBe('string');
      expect(route.template.startsWith('/')).toBe(true);
      expect(validClasses.has(route.class)).toBe(true);
    }

    for (const topic of doc.topics) {
      expect(typeof topic).toBe('string');
      expect(topic.trim().length).toBeGreaterThan(0);
    }
  });

  it('matches ASP.NET route templates case-insensitively with trailing slash, params, constraints, and catch-all', () => {
    // Case-insensitive & trailing slash normalization
    expect(matchAssistRouteCapability('GET', '/ping')).toBe('View');
    expect(matchAssistRouteCapability('get', '/PING/')).toBe('View');
    expect(matchAssistRouteCapability('GET', '/Pair')).toBe('Never');
    expect(matchAssistRouteCapability('GET', '/pair/')).toBe('Never');
    expect(matchAssistRouteCapability('GET', '/system/specs?refresh=1#top')).toBe('View');

    // Parameterized templates: exports are Never
    expect(matchAssistRouteCapability('GET', '/profiles/abc-123/export')).toBe('Never');
    expect(matchAssistRouteCapability('GET', '/cooling/presets/p1/export')).toBe('Never');
    expect(matchAssistRouteCapability('GET', '/devices/lighting-devices/dev1/mapping/export')).toBe('Never');

    // Parameterized View templates
    expect(matchAssistRouteCapability('GET', '/benchmark/status/run-42')).toBe('View');
    expect(matchAssistRouteCapability('POST', '/cooling/curves/lint')).toBe('View');

    // Constrained params ({appId:int}, {id:long}) and catch-all nonfile fallback
    expect(matchAssistRouteCapability('GET', '/api/steam/app-details/570')).toBe('Never');
    expect(matchAssistRouteCapability('GET', '/api/steam/app-details/not-an-int.json')).toBeNull();
    expect(matchAssistRouteCapability('DELETE', '/monitoring/events/12345')).toBe('Never');
    expect(matchAssistRouteCapability('DELETE', '/monitoring/events/abc')).toBeNull();

    // Catch-all {**path}
    expect(matchAssistRouteCapability('GET', '/apps-api/installed/my-app/asset/icons/logo.png')).toBe('Never');
    expect(matchAssistRouteCapability('GET', '/apps-api/installed')).toBe('View');

    // Unmatched routes (e.g. POST or file-extension GET bypassing nonfile) return null and are refused locally
    expect(matchAssistRouteCapability('POST', '/nonexistent/secret/route')).toBeNull();
    expect(isAssistRequestAllowedByCapabilities('POST', '/nonexistent/secret/route', false)).toBe(false);
    expect(isAssistRequestAllowedByCapabilities('POST', '/nonexistent/secret/route', true)).toBe(false);
    expect(isAssistRequestAllowedByCapabilities('GET', '/nonexistent/secret/route', false)).toBe(false);
    expect(isAssistRequestAllowedByCapabilities('GET', '/nonexistent/secret/route', true)).toBe(false);

    // M1: dot segments, percent-encoded slashes/dots/nulls, backslashes, and double slashes are refused
    for (const unsafePath of [
      '/lighting/shaders/..%2Fcustom-effects',
      '/devices/np50/..',
      '/devices/np50/.',
      '/devices/lianli-wireless/aio-screen/..%2Fmedia',
      '/system//specs',
      '/system/specs%5cfoo',
      '/system/specs\\foo',
      '/system/%2e%2e/pair',
      '/system/specs%00',
    ]) {
      expect(matchAssistRouteCapability('GET', unsafePath), `${unsafePath} must return null`).toBeNull();
      expect(isAssistRequestAllowedByCapabilities('GET', unsafePath, false)).toBe(false);
    }

    // L1: HEAD on concrete GET View routes must resolve to View, not be shadowed by HEAD /{*path:nonfile}
    expect(matchAssistRouteCapability('HEAD', '/system/setup')).toBe('View');
    expect(matchAssistRouteCapability('HEAD', '/ping')).toBe('View');
    expect(matchAssistRouteCapability('HEAD', '/cooling/fans')).toBe('View');
    expect(isAssistRequestAllowedByCapabilities('HEAD', '/system/setup', false)).toBe(true);
  });

  it('permits View routes without write grant, Change only with write grant, and never Never or unmatched', () => {
    expect(getAssistRouteCapability('GET', '/cooling/fans')).toBe('View');
    expect(isAssistRequestAllowed('GET', '/cooling/fans', false)).toBe(true);

    // Change route: refused without write grant (Phase 1), allowed only when grant is active
    expect(getAssistRouteCapability('POST', '/cooling/curves/set')).toBe('Change');
    expect(isAssistRequestAllowed('POST', '/cooling/curves/set', false)).toBe(false);
    expect(isAssistRequestAllowed('POST', '/cooling/curves/set', true)).toBe(true);

    // Never routes: refused even with write grant
    for (const p of [
      '/preferences',
      '/diagnostics/incidents',
      '/panel/devices',
      '/conflicts',
      '/monitoring/events',
      '/keeb/state',
      '/devices/openrgb/manual-devices',
      '/tryx/media',
    ]) {
      expect(getAssistRouteCapability('GET', p), `${p} should be Never`).toBe('Never');
      expect(isAssistRequestAllowed('GET', p, false)).toBe(false);
      expect(isAssistRequestAllowed('GET', p, true)).toBe(false);
    }
  });

  it('matches all 25 service-allowed live topics exactly (case-insensitively) and rejects Never topics', () => {
    const allowedTopics = [
      'summary',
      'cpu',
      'gpu',
      'memory',
      'storage',
      'motherboard',
      'extras',
      'cooling-curves',
      'cooling-realtime',
      'cooling',
      'cooling/warnings',
      'cooling/layout',
      'lighting',
      'lighting/mapping-applied',
      'devices',
      'keeb',
      'displays',
      'panel/device',
      'system/setup',
      'system/case',
      'system/accent',
      'prefs',
      'diagnostics/alerts',
      'smart-poll',
      'monitoring/history-tail',
    ];
    for (const topic of allowedTopics) {
      expect(isAssistTopicAllowed(topic), `${topic} must be allowed`).toBe(true);
      expect(isAssistTopicAllowedByCapabilities(topic.toUpperCase())).toBe(true);
    }

    const deniedTopics = [
      'monitoring',
      'monitoring/events',
      'monitoring/privacy',
      'panel/phone/presence',
      'panel/phone/pair-code/request',
      'panel/phone/pair-qr/refresh',
      'system/session',
      'system/load-problems',
      'service',
      'profiles',
      'conflicts',
      'sensors',
      'streamdeck',
      'hotkeys',
      'cloud/accounts',
      'apps/data',
      '',
    ];
    for (const topic of deniedTopics) {
      expect(isAssistTopicAllowed(topic), `${topic} must be denied`).toBe(false);
    }
  });
});
