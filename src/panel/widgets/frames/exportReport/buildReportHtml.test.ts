import { describe, expect, it } from 'vitest';
import { buildReportHtml, escapeJsonForHtml, reportFileName } from './buildReportHtml';
import type { ReportPayload } from '../../../../reportViewer/payload';

const payload = (over: Partial<ReportPayload> = {}): ReportPayload => ({
  version: 1,
  language: 'de',
  strings: { 'reportViewer.madeWith': 'Erstellt mit Nexus' },
  prefs: { timeFormat: 'system', dateFormat: 'system', numberFormat: 'system', tempUnit: 'c' },
  gameName: 'Test Game',
  exportedUtcMs: 1_800_000_000_000,
  session: { startedUtcMs: 1, endedUtcMs: 2, focusedSec: 1, avgFps: 60, p1Fps: 40, dispW: 1920, dispH: 1080, refreshHz: 144, fullscreen: true, capped: false },
  report: null,
  fpsPoints: [{ t: 1, avg: 60, max: 70 }],
  specs: null,
  ...over,
});

const embedded = (html: string) => {
  const m = /<script type="application\/json" id="nexus-report">([\s\S]*?)<\/script>/.exec(html);
  return m ? JSON.parse(m[1]) : null;
};

describe('buildReportHtml', () => {
  it('round-trips the payload through the embedded JSON', () => {
    const p = payload({ gameName: 'Ünïcode \u2028 game' });
    expect(embedded(buildReportHtml({ payload: p, viewerJs: 'void 0', viewerCss: 'a{}' }))).toEqual(p);
  });

  it('keeps hostile text from ending the script or opening a comment', () => {
    const evil = '</script><script>alert(1)</script><!-- x';
    const html = buildReportHtml({ payload: payload({ gameName: evil, strings: { k: evil } }), viewerJs: `var a="${evil}";`, viewerCss: `/* ${evil} */` });
    expect(embedded(html).gameName).toBe(evil);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(doc.querySelectorAll('script')).toHaveLength(2);
    expect(doc.querySelectorAll('style')).toHaveLength(1);
    expect(doc.body.children).toHaveLength(3);
    expect(doc.title).toBe(`${evil} - Nexus`);
    expect(doc.querySelectorAll('script')[1].textContent).toMatch(/^var a="<\\\/script>/);
  });

  it('references nothing over the network', () => {
    const html = buildReportHtml({ payload: payload(), viewerJs: 'void 0', viewerCss: 'a{}', fontWoff2Base64: 'AAAA' });
    expect(html).not.toMatch(/\b(?:src|href)\s*=\s*["']?\s*(?:https?:)?\/\//i);
    expect(html).not.toMatch(/url\(\s*["']?(?:https?:)?\/\//i);
    expect(html).toContain("default-src 'none'");
    expect(html).toContain('url(data:font/woff2;base64,AAAA)');
  });

  it('declares no font face without a font', () => {
    expect(buildReportHtml({ payload: payload(), viewerJs: '', viewerCss: '' })).not.toContain('@font-face');
  });
});

describe('escapeJsonForHtml', () => {
  it('escapes every less-than sign', () => {
    expect(escapeJsonForHtml('{"a":"</script><!--"}')).toBe('{"a":"\\u003c/script>\\u003c!--"}');
  });
});

describe('reportFileName', () => {
  it('names the game, the local start time and the kind of file', () => {
    const d = new Date(2026, 11, 7, 20, 5);
    expect(reportFileName('Test Game', d.getTime())).toBe('Test Game 2026-12-07 20-05 Nexus report.html');
  });

  it('drops characters a file system rejects', () => {
    const d = new Date(2026, 0, 2, 3, 4);
    expect(reportFileName('Half-Life: Alyx / "VR"?', d.getTime())).toBe('Half-Life Alyx VR 2026-01-02 03-04 Nexus report.html');
    expect(reportFileName('???', d.getTime())).toBe('Game 2026-01-02 03-04 Nexus report.html');
  });
});
