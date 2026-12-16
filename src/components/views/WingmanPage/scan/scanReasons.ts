import type { ScanItem } from '../../../../api/wingmanScan';
import { flagReasons } from './scanUtils';

type Translate = (key: string, params?: Record<string, string | number>) => string;

const MONTH_MS = 2_629_800_000;
const DAY_MS = 86_400_000;

/** "4 months ago" in the user's language, from the largest whole unit that fits. */
function ago(ms: number, nowMs: number, language: string): string {
  const rtf = new Intl.RelativeTimeFormat(language, { numeric: 'auto' });
  const age = Math.max(0, nowMs - ms);
  if (age >= 365 * DAY_MS) return rtf.format(-Math.round(age / (365 * DAY_MS)), 'year');
  if (age >= MONTH_MS) return rtf.format(-Math.round(age / MONTH_MS), 'month');
  return rtf.format(-Math.max(1, Math.floor(age / DAY_MS)), 'day');
}

// Every code the service can send: category-bloat, category-suspicious, category-optional, unused-60d, hardware-absent, nexus-replaces.
const CATEGORY_CODES: Readonly<Record<string, string>> = {
  'category-bloat': 'wingman.scan.flag.bloat',
  'category-suspicious': 'wingman.scan.flag.suspicious',
  'category-optional': 'wingman.scan.reason.optional',
};

/** The short human lines for why an item is recommended; a code the web does not know is left out rather than shown raw. */
export function reasonLines(item: ScanItem, t: Translate, language: string, nowMs: number): string[] {
  return linesFor(item.recommended?.reasons ?? [], item, t, language, nowMs);
}

/** The reasons that are about this item in particular (when it was last opened, its device), with the generic category line only when nothing else is known. */
export function specificReasonLines(item: ScanItem, t: Translate, language: string, nowMs: number): string[] {
  const specific = linesFor((item.recommended?.reasons ?? []).filter(code => !(code in CATEGORY_CODES)), item, t, language, nowMs);
  return specific.length > 0 ? specific : reasonLines(item, t, language, nowMs);
}

/** The one line the Scan row gives for why an item is on the list: its recommendation reason, else the first thing flagged about it. */
export function findingReason(item: ScanItem, t: Translate, language: string, nowMs: number): string {
  const specific = specificReasonLines(item, t, language, nowMs)[0];
  if (specific) return specific;
  const flag = flagReasons(item)[0];
  return t(flag ? `wingman.scan.flag.${flag}` : 'wingman.home.new.reason');
}

function linesFor(codes: readonly string[], item: ScanItem, t: Translate, language: string, nowMs: number): string[] {
  const lines: string[] = [];
  for (const code of codes) {
    if (code === 'unused-60d') {
      lines.push(item.lastUsedUtcMs ? t('wingman.scan.reason.unused', { when: ago(item.lastUsedUtcMs, nowMs, language) }) : t('wingman.scan.reason.unusedNoDate'));
    } else if (code === 'hardware-absent') {
      const link = item.hardwareLink;
      const seen = link?.lastSeenUtcMs;
      lines.push(!link ? t('wingman.scan.reason.hardwareNone') : seen
        ? t('wingman.scan.reason.hardwareAbsent', { vendor: link.vendor, when: new Intl.DateTimeFormat(language, { month: 'long', year: 'numeric' }).format(new Date(seen)) })
        : t('wingman.scan.reason.hardwareNever', { vendor: link.vendor }));
    } else if (code === 'nexus-replaces') {
      const vendor = item.hardwareLink?.vendor;
      lines.push(vendor ? t('wingman.scan.reason.nexusReplaces', { vendor }) : t('wingman.scan.reason.nexusReplacesGeneric'));
    } else if (CATEGORY_CODES[code]) {
      lines.push(t(CATEGORY_CODES[code]));
    }
  }
  return lines;
}
