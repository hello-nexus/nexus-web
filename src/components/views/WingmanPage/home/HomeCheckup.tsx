import type { ReactNode } from 'react';
import { ChevronRight, CircleCheck, Info, TriangleAlert } from 'lucide-react';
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
  /** The quiet "Last checked ..." line under the title. */
  checked?: string | null;
  /** The check button: the one next step when the apps were never checked, "Check again" after. */
  action?: ReactNode;
  /** Placeholder rows while the first read is out: no claim yet. */
  loading?: boolean;
  /** A quiet line for an unreachable service or a failed read, with its retry. */
  status?: ReactNode;
}

/** Plain status lines that show Wingman is watching: each says one thing and opens the place behind it. */
export function HomeCheckup({ rows, open, checked, action, loading = false, status }: HomeCheckupProps) {
  const { t, language } = useTranslation();
  if (rows.length === 0 && !loading && !status) return null;
  const whole = new Intl.NumberFormat(language);
  return (
    <SettingsSection
      title={t('wingman.home.checkup.title')}
      ariaLabel={t('wingman.home.checkup.title')}
      boxClassName={styles.flushBox}
      action={action}
      description={checked ? <span className={styles.checkedLine}>{checked}</span> : undefined}
    >
      {status}
      {loading && rows.length === 0 && (
        <ul className={styles.checkup} aria-busy="true">
          {[0, 1, 2, 3].map(n => <li key={n} className={styles.checkRow}><span className={styles.skeleton} /></li>)}
        </ul>
      )}
      {rows.length > 0 && <ul className={styles.checkup}>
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
                : row.state === 'info'
                  ? <Info size={20} className={styles.checkInfo} aria-hidden />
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
      </ul>}
    </SettingsSection>
  );
}
