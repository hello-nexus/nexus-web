import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '../../components/common/Button/Button';
import { Notice } from '../../components/common/Notice/Notice';
import { TextInput } from '../../components/common/TextInput/TextInput';
import { useTranslation } from '../../lib/i18n';
import { sanitizeDisplayText } from '../shared/encoding';
import { runWebAuthnRegistration } from '../shared/webauthn';
import {
  ASSIST_ACTIONS,
  type AssistAuditEvent,
  type AssistDevice,
  type AssistDeviceEnrollmentStatus,
  type AssistRepMembership,
  type AssistRepRole,
  type AuditChainVerification,
  type PublicPasskeySummary,
  type RepApiClient,
} from './repApi';
import styles from './RepApp.module.scss';

const REP_ROLES: readonly AssistRepRole[] = [
  'specialist',
  'supervisor',
  'auditor',
  'admin',
  'owner',
];

const DEVICE_FILTER_STATUSES: readonly (AssistDeviceEnrollmentStatus | 'all')[] = [
  'all',
  'pending_conflict_approval',
  'active',
  'blocked',
  'rejected',
  'superseded',
  'retired',
];

export function RepsAdminTab({ api }: { api: RepApiClient }) {
  const { t } = useTranslation();
  const [reps, setReps] = useState<AssistRepMembership[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [inviteAccountId, setInviteAccountId] = useState('');
  const [inviteRole, setInviteRole] = useState<AssistRepRole>('specialist');
  const [suspendReasons, setSuspendReasons] = useState<Record<string, string>>({});

  const loadReps = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await api.listReps();
      setReps(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('assist.rep.errorGeneric'));
    } finally {
      setLoading(false);
    }
  }, [api, t]);

  useEffect(() => {
    void loadReps();
  }, [loadReps]);

  const handleInvite = async (e: FormEvent) => {
    e.preventDefault();
    if (!inviteAccountId.trim()) return;
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.inviteRep(inviteAccountId.trim(), inviteRole);
      setInviteAccountId('');
      setNotice(t('assist.rep.admin.enrollmentTokenIssued', { token: res.enrollmentToken }));
      await loadReps();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('assist.rep.errorGeneric'));
    } finally {
      setLoading(false);
    }
  };

  const handleApprove = async (id: string) => {
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      await api.approveRep(id);
      setNotice(t('assist.rep.admin.repApproved'));
      await loadReps();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('assist.rep.errorGeneric'));
    } finally {
      setLoading(false);
    }
  };

  const handleReissueLink = async (id: string) => {
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.issueEnrollmentLink(id);
      setNotice(t('assist.rep.admin.enrollmentTokenIssued', { token: res.enrollmentToken }));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('assist.rep.errorGeneric'));
    } finally {
      setLoading(false);
    }
  };

  const handleSuspend = async (id: string) => {
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      await api.suspendRep(id, suspendReasons[id]);
      setNotice(t('assist.rep.admin.repSuspended'));
      await loadReps();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('assist.rep.errorGeneric'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={styles.list}>
      {error && (
        <Notice tone="critical" role="alert">
          {error}
        </Notice>
      )}
      {notice && (
        <Notice tone="info" role="status">
          {notice}
        </Notice>
      )}

      <section className={styles.card}>
        <h2 className={styles.sectionTitle}>{t('assist.rep.admin.inviteHeading')}</h2>
        <form className={styles.form} onSubmit={(e) => void handleInvite(e)}>
          <div className={styles.row}>
            <TextInput
              value={inviteAccountId}
              mono
              autoComplete="off"
              ariaLabel={t('assist.rep.admin.accountIdLabel')}
              placeholder={t('assist.rep.admin.accountIdPlaceholder')}
              onInput={setInviteAccountId}
            />
            <select
              className={styles.select}
              aria-label={t('assist.rep.admin.roleLabel')}
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as AssistRepRole)}
            >
              {REP_ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <Button type="submit" tone="accent" loading={loading}>
              {t('assist.rep.admin.inviteButton')}
            </Button>
          </div>
        </form>
      </section>

      <section className={styles.card}>
        <div className={styles.listItemHeader}>
          <h2 className={styles.sectionTitle}>{t('assist.rep.admin.repsHeading')}</h2>
          <Button type="button" tone="neutral" size="sm" loading={loading} onClick={() => void loadReps()}>
            {t('assist.rep.refreshButton')}
          </Button>
        </div>

        {reps.length === 0 ? (
          <p className={styles.empty}>{t('assist.rep.admin.noReps')}</p>
        ) : (
          <div className={styles.list}>
            {reps.map((rep) => (
              <div key={rep.id} className={styles.listItem} data-testid={`rep-row-${rep.id}`}>
                <div className={styles.listItemHeader}>
                  <span className={styles.mono}>{rep.accountId}</span>
                  <div className={styles.row}>
                    <span className={styles.badge}>{rep.role}</span>
                    <span
                      className={`${styles.badge} ${
                        rep.status === 'approved'
                          ? styles.badgeOk
                          : rep.status === 'suspended'
                            ? styles.badgeDanger
                            : styles.badgeWarn
                      }`}
                    >
                      {rep.status}
                    </span>
                  </div>
                </div>
                {rep.suspendedReason && (
                  <p className={styles.subtitle}>
                    {t('assist.rep.admin.suspendedReason', {
                      reason: sanitizeDisplayText(rep.suspendedReason, 200),
                    })}
                  </p>
                )}
                <div className={styles.row}>
                  {rep.status === 'invited' && (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        tone="accent"
                        disabled={loading}
                        onClick={() => void handleApprove(rep.id)}
                      >
                        {t('assist.rep.admin.approveButton')}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        tone="neutral"
                        disabled={loading}
                        onClick={() => void handleReissueLink(rep.id)}
                      >
                        {t('assist.rep.admin.reissueLinkButton')}
                      </Button>
                    </>
                  )}
                  {rep.status !== 'suspended' && (
                    <>
                      <TextInput
                        size="sm"
                        value={suspendReasons[rep.id] ?? ''}
                        ariaLabel={t('assist.rep.admin.suspendReasonPlaceholder')}
                        placeholder={t('assist.rep.admin.suspendReasonPlaceholder')}
                        onInput={(val) =>
                          setSuspendReasons((prev) => ({ ...prev, [rep.id]: val }))
                        }
                      />
                      <Button
                        type="button"
                        size="sm"
                        tone="danger"
                        disabled={loading}
                        onClick={() => void handleSuspend(rep.id)}
                      >
                        {t('assist.rep.admin.suspendButton')}
                      </Button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export function DevicesAdminTab({ api }: { api: RepApiClient }) {
  const { t } = useTranslation();
  const [devices, setDevices] = useState<AssistDevice[]>([]);
  const [conflictTargets, setConflictTargets] = useState<Record<string, AssistDevice>>({});
  const [filter, setFilter] = useState<AssistDeviceEnrollmentStatus | 'all'>('all');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const loadSeqRef = useRef(0);

  const loadDevices = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const list = await api.listDevices(filter === 'all' ? undefined : filter);
      if (seq !== loadSeqRef.current) return;
      setDevices(list);
      const presentIds = new Set(list.map((d) => d.id));
      const missingConflictIds = Array.from(
        new Set(
          list
            .map((d) => d.conflictWithDeviceId)
            .filter((id): id is string => typeof id === 'string' && id.length > 0 && !presentIds.has(id)),
        ),
      );
      if (missingConflictIds.length > 0 && typeof api.getDevice === 'function') {
        const fetched = await Promise.all(
          missingConflictIds.map((id) => api.getDevice(id).catch(() => null)),
        );
        if (seq !== loadSeqRef.current) return;
        const resolved: Record<string, AssistDevice> = {};
        for (const item of fetched) {
          if (item) resolved[item.id] = item;
        }
        setConflictTargets(resolved);
      } else {
        setConflictTargets({});
      }
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setConflictTargets({});
      setError(err instanceof Error ? err.message : t('assist.rep.errorGeneric'));
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [api, filter, t]);

  useEffect(() => {
    void loadDevices();
  }, [loadDevices]);

  const handleDeviceAction = async (
    action: 'approve' | 'reject' | 'block',
    deviceId: string,
  ) => {
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      if (action === 'approve') {
        await api.approveDeviceConflict(deviceId);
        setNotice(t('assist.rep.admin.conflictApproved'));
      } else if (action === 'reject') {
        await api.rejectDeviceConflict(deviceId);
        setNotice(t('assist.rep.admin.conflictRejected'));
      } else {
        await api.blockDevice(deviceId);
        setNotice(t('assist.rep.admin.deviceBlocked'));
      }
      await loadDevices();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('assist.rep.errorGeneric'));
    } finally {
      setLoading(false);
    }
  };

  const deviceById = new Map<string, AssistDevice>(Object.entries(conflictTargets));
  for (const d of devices) {
    deviceById.set(d.id, d);
  }

  return (
    <div className={styles.list}>
      {error && (
        <Notice tone="critical" role="alert">
          {error}
        </Notice>
      )}
      {notice && (
        <Notice tone="info" role="status">
          {notice}
        </Notice>
      )}

      <section className={styles.card}>
        <div className={styles.listItemHeader}>
          <h2 className={styles.sectionTitle}>{t('assist.rep.admin.devicesHeading')}</h2>
          <div className={styles.row}>
            <select
              className={styles.select}
              aria-label={t('assist.rep.admin.deviceStatusFilter')}
              value={filter}
              onChange={(e) => setFilter(e.target.value as AssistDeviceEnrollmentStatus | 'all')}
            >
              {DEVICE_FILTER_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
            <Button type="button" size="sm" tone="neutral" loading={loading} onClick={() => void loadDevices()}>
              {t('assist.rep.refreshButton')}
            </Button>
          </div>
        </div>

        {devices.length === 0 ? (
          <p className={styles.empty}>{t('assist.rep.admin.noDevices')}</p>
        ) : (
          <div className={styles.list}>
            {devices.map((dev) => {
              const conflictTarget = dev.conflictWithDeviceId
                ? deviceById.get(dev.conflictWithDeviceId)
                : undefined;
              const formattedModel = sanitizeDisplayText(
                [dev.smbiosManufacturer, dev.smbiosModel].filter(Boolean).join(' '),
                120,
              );
              const proofText =
                dev.proofLevel >= 3 && dev.serialProof === 'attested'
                  ? t('assist.pcProof.attestedWithModel', {
                      model: formattedModel,
                    })
                  : t('assist.pcProof.selfReportedWithModel', {
                      model: formattedModel,
                    });

              return (
                <div key={dev.id} className={styles.listItem} data-testid={`device-row-${dev.id}`}>
                  <div className={styles.listItemHeader}>
                    <div>
                      <strong>{sanitizeDisplayText(dev.smbiosManufacturer, 80)}</strong>{' '}
                      <span>{sanitizeDisplayText(dev.smbiosModel, 80)}</span>
                    </div>
                    <span
                      className={`${styles.badge} ${
                        dev.enrollmentStatus === 'active'
                          ? styles.badgeOk
                          : dev.enrollmentStatus === 'pending_conflict_approval'
                            ? styles.badgeWarn
                            : styles.badgeDanger
                      }`}
                    >
                      {dev.enrollmentStatus}
                    </span>
                  </div>

                  <div className={styles.metaGrid}>
                    <div className={styles.metaItem}>
                      <span className={styles.metaLabel}>{t('assist.rep.admin.pcProofLabel')}</span>
                      <span className={styles.metaValue} data-testid={`device-proof-${dev.id}`}>
                        {proofText}
                      </span>
                    </div>
                    <div className={styles.metaItem}>
                      <span className={styles.metaLabel}>{t('assist.rep.admin.deviceKeyFpLabel')}</span>
                      <span className={styles.mono}>{dev.deviceKeyFp}</span>
                    </div>
                    {dev.smbiosSerial && (
                      <div className={styles.metaItem}>
                        <span className={styles.metaLabel}>{t('assist.rep.admin.serialLabel')}</span>
                        <span className={styles.mono}>{sanitizeDisplayText(dev.smbiosSerial, 80)}</span>
                      </div>
                    )}
                  </div>

                  {dev.enrollmentStatus === 'pending_conflict_approval' && (
                    <div className={styles.conflictBox} data-testid={`device-conflict-${dev.id}`}>
                      <strong>{t('assist.rep.admin.conflictTitle')}</strong>
                      <span className={styles.subtitle}>
                        {t('assist.rep.admin.conflictWithDevice', {
                          deviceId: dev.conflictWithDeviceId ?? '',
                        })}
                      </span>
                      {conflictTarget && (
                        <span className={styles.mono}>
                          {t('assist.rep.admin.conflictExistingFp', {
                            fp: conflictTarget.deviceKeyFp,
                          })}
                        </span>
                      )}
                      <div className={styles.row}>
                        <Button
                          type="button"
                          size="sm"
                          tone="accent"
                          disabled={loading}
                          onClick={() => void handleDeviceAction('approve', dev.id)}
                        >
                          {t('assist.rep.admin.approveConflictButton')}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          tone="danger"
                          disabled={loading}
                          onClick={() => void handleDeviceAction('reject', dev.id)}
                        >
                          {t('assist.rep.admin.rejectConflictButton')}
                        </Button>
                      </div>
                    </div>
                  )}

                  {dev.enrollmentStatus !== 'blocked' && (
                    <div className={styles.row}>
                      <Button
                        type="button"
                        size="sm"
                        tone="danger"
                        disabled={loading}
                        onClick={() => void handleDeviceAction('block', dev.id)}
                      >
                        {t('assist.rep.admin.blockDeviceButton')}
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

export function AuditTab({ api }: { api: RepApiClient }) {
  const { t } = useTranslation();
  const [events, setEvents] = useState<AssistAuditEvent[]>([]);
  const [verification, setVerification] = useState<AuditChainVerification | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadAudit = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await api.listAudit();
      setEvents(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('assist.rep.errorGeneric'));
    } finally {
      setLoading(false);
    }
  }, [api, t]);

  useEffect(() => {
    void loadAudit();
  }, [loadAudit]);

  const handleVerify = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.verifyAudit();
      setVerification(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('assist.rep.errorGeneric'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={styles.list}>
      {error && (
        <Notice tone="critical" role="alert">
          {error}
        </Notice>
      )}
      {verification && (
        <Notice tone={verification.valid ? 'info' : 'critical'} role="status">
          {verification.valid
            ? t('assist.rep.audit.chainValid', { count: verification.checkedCount })
            : t('assist.rep.audit.chainInvalid', {
                seq: verification.brokenAtSeq ?? '',
              })}
        </Notice>
      )}

      <section className={styles.card}>
        <div className={styles.listItemHeader}>
          <h2 className={styles.sectionTitle}>{t('assist.rep.audit.heading')}</h2>
          <div className={styles.row}>
            <Button type="button" size="sm" tone="accent" loading={loading} onClick={() => void handleVerify()}>
              {t('assist.rep.audit.verifyButton')}
            </Button>
            <Button type="button" size="sm" tone="neutral" loading={loading} onClick={() => void loadAudit()}>
              {t('assist.rep.refreshButton')}
            </Button>
          </div>
        </div>

        {events.length === 0 ? (
          <p className={styles.empty}>{t('assist.rep.audit.empty')}</p>
        ) : (
          <div className={styles.list}>
            {events.map((ev) => (
              <div key={ev.id} className={styles.listItem}>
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
                  <div className={styles.metaItem}>
                    <span className={styles.metaLabel}>{t('assist.rep.audit.hashLabel')}</span>
                    <span className={styles.mono}>{ev.entryHash.slice(0, 16)}</span>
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

export function PasskeysTab({
  api,
  accountId,
  passkeys,
  onPasskeysChanged,
}: {
  api: RepApiClient;
  accountId: string;
  passkeys: PublicPasskeySummary[];
  onPasskeysChanged: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [label, setLabel] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleAddPasskey = async () => {
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const stepUp = await api.obtainStepUpToken(ASSIST_ACTIONS.passkeyRegister, {
        accountId,
      });
      const begin = await api.beginPasskeyRegistration(undefined, stepUp);
      const regResp = await runWebAuthnRegistration(begin.options);
      await api.finishPasskeyRegistration({
        challengeId: begin.challengeId,
        response: regResp,
        label: label.trim() || undefined,
      });
      setLabel('');
      setNotice(t('assist.rep.passkey.registered'));
      await onPasskeysChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('assist.rep.errorGeneric'));
    } finally {
      setLoading(false);
    }
  };

  const handleRevoke = async (id: string) => {
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      await api.revokePasskey(id);
      setNotice(t('assist.rep.passkey.revoked'));
      await onPasskeysChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('assist.rep.errorGeneric'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={styles.list}>
      {error && (
        <Notice tone="critical" role="alert">
          {error}
        </Notice>
      )}
      {notice && (
        <Notice tone="info" role="status">
          {notice}
        </Notice>
      )}

      <section className={styles.card}>
        <h2 className={styles.sectionTitle}>{t('assist.rep.passkey.manageHeading')}</h2>
        <div className={styles.row}>
          <TextInput
            value={label}
            ariaLabel={t('assist.rep.passkey.labelPlaceholder')}
            placeholder={t('assist.rep.passkey.labelPlaceholder')}
            onInput={setLabel}
          />
          <Button type="button" tone="accent" loading={loading} onClick={() => void handleAddPasskey()}>
            {t('assist.rep.passkey.addButton')}
          </Button>
        </div>

        <div className={styles.list}>
          {passkeys.map((pk) => (
            <div key={pk.id} className={styles.listItem}>
              <div className={styles.listItemHeader}>
                <span>{sanitizeDisplayText(pk.label || pk.deviceType, 80)}</span>
                <Button
                  type="button"
                  size="sm"
                  tone="danger"
                  disabled={loading || passkeys.length <= 1}
                  onClick={() => void handleRevoke(pk.id)}
                >
                  {t('assist.rep.passkey.revokeButton')}
                </Button>
              </div>
              <span className={styles.mono}>{pk.credentialId}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
