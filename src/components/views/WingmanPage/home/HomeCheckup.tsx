import { ChevronRight, CircleCheck, TriangleAlert } from 'lucide-react';
import { SettingsSection } from '../../../common/SettingsSection/SettingsSection';
import { useTranslation } from '../../../../lib/i18n';
import { pluralKey } from '../../../../lib/pluralKey';
import type { Language } from '../../../../lib/settings';
import type { CheckupRow } from '../homeCheckup';
import styles from './Home.module.scss';

interface HomeCheckupProps {
  rows: readonly CheckupRow[];
  /** The click handler of a row, or undefined when the row only informs (or nothing can open it). */
  open: (row: CheckupRow) => (() => void) | undefined;
}

/** Plain status lines that show Wingman is watching: each says one thing and opens the place behind it. */
export function HomeCheckup({ rows, open }: HomeCheckupProps) {
  const { t, language } = useTranslation();
  if (rows.length === 0) return null;
  const whole = new Intl.NumberFormat(language);
  return (
    <SettingsSection title={t('wingman.home.checkup.title')} ariaLabel={t('wingman.home.checkup.title')} boxClassName={styles.flushBox}>
      <ul className={styles.checkup}>
        {rows.map(row => {
          const go = open(row);
          const sentence = t(
            row.count === undefined ? row.detailKey : pluralKey(row.detailKey, language as Language, row.count),
            { ...row.params, ...(row.count !== undefined ? { count: whole.format(row.count) } : {}) },
          );
          const body = (
            <>
              {row.state === 'warn'
                ? <TriangleAlert size={20} className={styles.checkWarn} aria-hidden />
                : <CircleCheck size={20} className={styles.checkGood} aria-hidden />}
              <span className={styles.checkText}>
                <span className={styles.checkTitle}>{t(`wingman.home.checkup.row.${row.id}`)}</span>
                <span className={styles.checkSentence}>{sentence}</span>
              </span>
              {go && <ChevronRight size={16} className={styles.chevron} aria-hidden />}
            </>
          );
          return (
            <li key={row.id}>
              {go
                ? <button type="button" className={styles.checkRow} onClick={go}>{body}</button>
                : <div className={styles.checkRow}>{body}</div>}
            </li>
          );
        })}
      </ul>
    </SettingsSection>
  );
}
