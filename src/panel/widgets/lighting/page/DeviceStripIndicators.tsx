import { memo, useEffect, useRef } from 'react';
import { PaneStripItem, PaneStripList } from '../../../../components/common/PaneCollapse/PaneCollapse';
import { subscribeLedFrame } from '../../../../lib/ledFrameStore';
import type { LightingDevice } from '../../../../api/lighting';
import { deviceStripBackground } from './deviceStripColor';
import styles from '../LightingPage.module.scss';

const Swatch = memo(function Swatch({ frameIndex }: { frameIndex: number | undefined }) {
  const ref = useRef<HTMLSpanElement>(null);
  // Painted imperatively off the shared frame store so the 30 fps stream never re-renders the strip.
  useEffect(() => {
    let last: string | null | undefined;
    return subscribeLedFrame(frame => {
      const el = ref.current;
      if (!el) return;
      const bg = deviceStripBackground(frame, frameIndex);
      if (bg === last) return;
      last = bg;
      el.style.background = bg ?? '';
      el.dataset.lit = bg ? 'true' : 'false';
    });
  }, [frameIndex]);
  return <span ref={ref} className={styles.stripSwatch} data-lit="false" />;
});

/** One color square per device in the collapsed Devices strip, from the live LED frame the cards read; a press picks that device. */
export function DeviceStripIndicators({ devices, selectedIds, label, onSelect }: { devices: readonly LightingDevice[]; selectedIds: ReadonlySet<string>; label: string; onSelect: (id: string) => void }) {
  return (
    <PaneStripList label={label}>
      {devices.map(d => (
        <PaneStripItem key={d.id} label={d.name} tooltip={d.name} selected={selectedIds.has(d.id)} onSelect={() => onSelect(d.id)}>
          <Swatch frameIndex={d.frameIndex} />
        </PaneStripItem>
      ))}
    </PaneStripList>
  );
}
