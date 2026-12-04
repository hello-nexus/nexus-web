import { PaneStripItem, PaneStripLevel, PaneStripList } from '../../../../components/common/PaneCollapse/PaneCollapse';
import { useUnitPrefs } from '../../../../hooks/useUiSettings';
import { localizeNumbers } from '../../../../lib/units';
import type { FanChannel } from '../../../../api/cooling';

/** One duty square per channel in the collapsed Fans strip, from the same live duty the open rows show; a press picks that fan. */
export function FanStripIndicators({ channels, selectedIds, label, onSelect }: { channels: readonly FanChannel[]; selectedIds: ReadonlySet<string>; label: string; onSelect: (id: string) => void }) {
  const { numberFormat } = useUnitPrefs();
  return (
    <PaneStripList label={label}>
      {channels.map(c => {
        const duty = Number.isFinite(c.dutyPercent) ? Math.max(0, Math.min(100, c.dutyPercent)) : null;
        const text = duty === null ? c.name : `${c.name} (${localizeNumbers(`${Math.round(duty)}%`, numberFormat)})`;
        return (
          <PaneStripItem key={c.id} label={text} tooltip={text} selected={selectedIds.has(c.id)} onSelect={() => onSelect(c.id)}>
            <PaneStripLevel percent={duty} />
          </PaneStripItem>
        );
      })}
    </PaneStripList>
  );
}
