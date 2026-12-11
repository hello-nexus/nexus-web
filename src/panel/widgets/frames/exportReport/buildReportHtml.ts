import type { ReportPayload } from '../../../../reportViewer/payload';

/** JSON safe inside a script element: every `<` is escaped, so neither `</script` nor `<!--` can appear. */
export function escapeJsonForHtml(json: string): string {
  return json.replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

// A literal end tag or comment opener inside inline code would end the element early; the escaped forms read as the same text.
const inlineScript = (js: string) => js.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
const inlineStyle = (css: string) => css.replace(/<\/style/gi, '<\\/style');

const escapeText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// The page may load nothing from anywhere: scripts and styles are inline, the font and images are data URIs.
const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data:";

export interface ReportHtmlInput {
  payload: ReportPayload;
  viewerJs: string;
  viewerCss: string;
  /** The app font as base64 woff2; absent leaves the system fonts. */
  fontWoff2Base64?: string;
}

/** The whole report as one self-contained HTML document. */
export function buildReportHtml({ payload, viewerJs, viewerCss, fontWoff2Base64 }: ReportHtmlInput): string {
  const fontFace = fontWoff2Base64
    ? `@font-face{font-family:'Lexend';font-style:normal;font-weight:100 900;font-display:swap;src:url(data:font/woff2;base64,${fontWoff2Base64}) format('woff2');}\n`
    : '';
  return [
    '<!doctype html>',
    `<html lang="${escapeText(payload.language)}">`,
    '<head>',
    '<meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${CSP}">`,
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="color-scheme" content="dark">',
    `<title>${escapeText(payload.gameName)} - Nexus</title>`,
    `<style>${inlineStyle(fontFace + viewerCss)}</style>`,
    '</head>',
    '<body>',
    '<div id="root"></div>',
    `<script type="application/json" id="nexus-report">${escapeJsonForHtml(JSON.stringify(payload))}</script>`,
    `<script>${inlineScript(viewerJs)}</script>`,
    '</body>',
    '</html>',
    '',
  ].join('\n');
}

const pad = (n: number) => String(n).padStart(2, '0');

/** `<Game> <YYYY-MM-DD HH-mm> Nexus report.html`, with the characters file systems reject removed. */
export function reportFileName(gameName: string, startedUtcMs: number): string {
  const d = new Date(startedUtcMs);
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}-${pad(d.getMinutes())}`;
  // eslint-disable-next-line no-control-regex -- control characters are exactly what a file name must not carry
  const game = gameName.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '') || 'Game';
  return `${game} ${stamp} Nexus report.html`;
}
