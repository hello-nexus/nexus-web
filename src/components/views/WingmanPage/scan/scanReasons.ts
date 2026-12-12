import type { ScanItem } from '../../../../api/wingmanScan';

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

// The codes the service sends map onto the flag texts the rows already use.
const FLAG_CODES: Readonly<Record<string, string>> = {
  bloat: 'bloat', suspicious: 'suspicious', orphan: 'orphan', 'missing-file': 'missingFile', 'unsigned-system': 'unsignedSystem',
};

/** The short human lines for why an item is recommended; a code the web does not know is left out rather than shown raw. */
export function reasonLines(item: ScanItem, t: Translate, language: string, nowMs: number): string[] {
  const lines: string[] = [];
  for (const code of item.recommended?.reasons ?? []) {
    if (code === 'unused') {
      lines.push(item.lastUsedUtcMs ? t('wingman.scan.reason.unused', { when: ago(item.lastUsedUtcMs, nowMs, language) }) : t('wingman.scan.reason.unusedNoDate'));
    } else if (code === 'hardware-absent' && item.hardwareLink && !item.hardwareLink.present) {
      const seen = item.hardwareLink.lastSeenUtcMs;
      lines.push(seen
        ? t('wingman.scan.reason.hardwareAbsent', { vendor: item.hardwareLink.vendor, when: new Intl.DateTimeFormat(language, { month: 'long', year: 'numeric' }).format(new Date(seen)) })
        : t('wingman.scan.reason.hardwareNever', { vendor: item.hardwareLink.vendor }));
    } else if (code === 'nexus-replaces') {
      const vendor = typeof item.nexusReplaces === 'string' ? item.nexusReplaces : item.hardwareLink?.vendor;
      lines.push(vendor ? t('wingman.scan.reason.nexusReplaces', { vendor }) : t('wingman.scan.reason.nexusReplacesGeneric'));
    } else if (FLAG_CODES[code]) {
      lines.push(t(`wingman.scan.flag.${FLAG_CODES[code]}`));
    }
  }
  return lines;
}
