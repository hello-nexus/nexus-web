import type { ReactNode } from 'react';
import { useTranslation } from '../../../lib/i18n';
import type { GalleonStillKey } from '../../../api/lighting';
import styles from './GalleonStillPreview.module.scss';

const W = 240;
const H = 84;
const PAD = 6;
const KEY = 8.5;

function Keys({ keys, pick, label, children }: { keys: GalleonStillKey[]; pick: (k: GalleonStillKey) => string; label: string; children?: ReactNode }) {
  return (
    <figure className={styles.panel}>
      <svg viewBox={`0 0 ${W} ${H}`} className={styles.board} role="img" aria-label={label}>
        {keys.map((k, i) => (
          <rect key={i} x={PAD + k.u * (W - 2 * PAD - KEY)} y={PAD + k.v * (H - 2 * PAD - KEY)} width={KEY} height={KEY} rx={1.5} fill={pick(k)} />
        ))}
      </svg>
      <figcaption className={styles.caption}>{label}</figcaption>
      {children}
    </figure>
  );
}

/** The keyboard as it looks now next to the still the keyboard would keep, plus the saved colors. */
export function GalleonStillPreview({ keys, colors }: { keys: GalleonStillKey[]; colors: string[] }) {
  const { t } = useTranslation();
  return (
    <div className={styles.boards}>
      <Keys keys={keys} pick={k => k.live} label={t('devices.galleon.saveStill.now')} />
      <Keys keys={keys} pick={k => k.saved} label={t('devices.galleon.saveStill.saved')}>
        <div className={styles.swatches} role="list" aria-label={t('devices.galleon.saveStill.colors')}>
          {colors.map(c => <span key={c} role="listitem" className={styles.swatch} style={{ background: c }} />)}
        </div>
      </Keys>
    </div>
  );
}
