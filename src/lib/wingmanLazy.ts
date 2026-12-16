import { lazy } from 'react';

// Every dynamic import of a Wingman surface lives here, behind the build define itself. The bundler decides whether
// to emit a lazy chunk before it folds constants across modules, so a flag imported from lib/wingmanBuild would leave
// each chunk in the public bundle as an unreferenced file; a define tested in the same module removes the import.
// Callers get null in the public flavor and render their ordinary fallback.

export const WingmanPage = __WINGMAN_BUILD__
  ? lazy(() => import('../components/views/WingmanPage/WingmanPage').then(m => ({ default: m.WingmanPage })))
  : null;

export const WingmanConfirmHost = __WINGMAN_BUILD__
  ? lazy(() => import('../components/views/WingmanPage/WingmanConfirmHost').then(m => ({ default: m.WingmanConfirmHost })))
  : null;

export const WingmanTab = __WINGMAN_BUILD__
  ? lazy(() => import('../components/views/SettingsView/WingmanTab').then(m => ({ default: m.WingmanTab })))
  : null;
