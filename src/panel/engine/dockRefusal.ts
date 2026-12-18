import { lookupApp } from '../widgets/registry';
import type { DockRefusal } from './panelLayoutOps';

type Translate = (key: string, vars?: Record<string, string | number>) => string;

/** User-facing reason a dock was refused. */
export function dockRefusalText(refusal: DockRefusal, t: Translate): string {
  if (refusal.reason === 'taken') return t('panel.dock.taken');
  if (refusal.reason === 'noRoom') return t('panel.dock.noRoom');
  const def = lookupApp(refusal.widgetType);
  return t('panel.dock.conflict', {
    page: refusal.pageLabel?.trim() || t('panel.page.numbered', { n: refusal.pageIndex + 1 }),
    widget: (def && t(def.meta.i18nKey)) || refusal.widgetType,
  });
}
