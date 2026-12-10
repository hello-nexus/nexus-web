// Stands in for lib/i18n inside the report viewer bundle (see vite.reportViewer.config.ts). The real module
// globs every locale file; the viewer instead gets the one language's strings embedded in the report.

type Params = Record<string, string | number>;

let strings: Record<string, string> = {};
let language = 'en';

export function setViewerStrings(next: Record<string, string>, lang: string): void {
  strings = next;
  language = lang;
}

function t(key: string, params?: Params): string {
  let text = strings[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) text = text.split(`{${k}}`).join(String(v));
  }
  return text;
}

export function useTranslation() {
  return { language, t };
}
