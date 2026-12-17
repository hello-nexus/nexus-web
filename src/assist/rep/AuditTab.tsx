import { useCallback, useEffect, useState } from 'react';
import { errorKey } from '../shared/userMessages';
import { Button } from '../../components/common/Button/Button';
import { Notice } from '../../components/common/Notice/Notice';
import { useTranslation } from '../../lib/i18n';
import type { AssistAuditEvent, RepApiClient } from './repApi';
import styles from './RepApp.module.scss';

export function AuditTab({ api }: { api: RepApiClient }) {
  const { t } = useTranslation();
  const [events, setEvents] = useState<AssistAuditEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadAudit = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await api.listAudit();
      setEvents(list);
    } catch (err) {
      setError(t(errorKey(err, 'rep')));
    } finally {
      setLoading(false);
    }
  }, [api, t]);

  useEffect(() => {
    void loadAudit();
  }, [loadAudit]);

  return (
    <div className={styles.list}>
      {error && (
        <Notice tone="critical" role="alert">
          {error}
        </Notice>
      )}

      <section className={styles.card}>
        <div className={styles.listItemHeader}>
          <h2 className={styles.sectionTitle}>{t('assist.rep.audit.heading')}</h2>
          <Button type="button" size="sm" tone="neutral" loading={loading} onClick={() => void loadAudit()}>
            {t('assist.rep.refreshButton')}
          </Button>
        </div>

        {events.length === 0 ? (
          <p className={styles.empty}>{t('assist.rep.audit.empty')}</p>
        ) : (
          <div className={styles.list}>
            {events.map((ev) => (
              <div key={ev.seq} className={styles.listItem}>
                <div className={styles.listItemHeader}>
                  <span className={styles.mono}>{`#${ev.seq} ${ev.eventType}`}</span>
                  <span className={styles.subtitle}>{ev.createdAt}</span>
                </div>
                <div className={styles.metaGrid}>
                  <div className={styles.metaItem}>
                    <span className={styles.metaLabel}>{t('assist.rep.audit.actorLabel')}</span>
                    <span className={styles.mono}>{ev.actorAccountId ?? '-'}</span>
                  </div>
                  <div className={styles.metaItem}>
                    <span className={styles.metaLabel}>{t('assist.rep.audit.targetLabel')}</span>
                    <span className={styles.mono}>{ev.targetId ?? '-'}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
