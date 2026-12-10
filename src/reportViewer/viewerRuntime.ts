import type { ReportPayload } from './payload';
import { setViewerStrings } from './shims/i18n';
import { setViewerUnitPrefs } from './shims/uiSettings';

/** Hands the shared components the language and unit preferences the report was exported with. */
export function initViewerRuntime(payload: ReportPayload): void {
  setViewerStrings(payload.strings, payload.language);
  setViewerUnitPrefs(payload.prefs);
}
