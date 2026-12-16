import type { CleanupAction, ScanItem } from '../../../../api/wingmanScan';
import { itemLabel } from '../scan/itemLabel';
import { undoKind } from '../scan/scanUtils';

type Translate = (key: string, params?: Record<string, string | number>) => string;

/** The confirm dialog's words for one clean-up action on Home: the same for a recommended card and a new finding. */
export function cleanupConfirmCopy(item: ScanItem, action: CleanupAction, t: Translate) {
  const undo = undoKind([action]);
  const name = itemLabel(item, t).title;
  if (action === 'disable-startup') return { title: t('wingman.scan.startup.off.title', { name }), message: t('wingman.scan.startup.off.message'), confirm: t('wingman.scan.startup.off.confirm'), destructive: false };
  if (action === 'stop') return { title: t('wingman.home.rec.stop.title', { name }), message: t('wingman.home.rec.stop.message'), confirm: t('wingman.scan.cleanup.action.stop'), destructive: false };
  return { title: t('wingman.scan.uninstall.title', { name }), message: undo === 'restore' ? t('wingman.undo.restore') : '', confirm: t('wingman.scan.action.uninstall'), destructive: true };
}
