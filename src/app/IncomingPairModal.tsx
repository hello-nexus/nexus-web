import { Overlay } from '../components/common/Overlay/Overlay';
import { Button } from '../components/common/Button/Button';
import { Checkbox } from '../components/common/Checkbox/Checkbox';
import { usePairApprovalRequest } from '../hooks/usePairApprovalRequest';
import { useTranslation } from '../lib/i18n';
import { useState } from 'react';
import { decideSupportAssistApproval } from '../sandbox/supportAssistClient';
import { refreshAssistHostStatus, useAssistHostStatus } from './assistHostStatus';
import styles from './IncomingPairModal.module.scss';

interface PairPromptBodyProps {
  sas: string;
  deviceLabel: string;
  remoteAddress?: string;
  busy?: boolean;
  error?: string | null;
  /** Larger action buttons for touch panels. */
  touch?: boolean;
  /** Shows the "Turn off Find on Wi-Fi" box: only for a Find on Wi-Fi request while it is on. */
  offerDiscoveryOff?: boolean;
  onDecide: (approved: boolean, turnOffDiscovery: boolean) => void;
}

function PairPromptBody({ sas, deviceLabel, remoteAddress, busy = false, error = null, touch = false, offerDiscoveryOff = false, onDecide }: PairPromptBodyProps) {
  const { t } = useTranslation();
  const [turnOffDiscovery, setTurnOffDiscovery] = useState(false);
  const decide = (approved: boolean) => onDecide(approved, offerDiscoveryOff && turnOffDiscovery);
  return (
    <>
      <p className={styles.eyebrow}>{t('phonePair.code.requestSubtitle')}</p>
      <div className={styles.sas}>{sas}</div>
      <p className={styles.meta}>
        {t('phonePair.code.requestTitle', { device: deviceLabel })}
        {remoteAddress
          ? ` - ${t('phonePair.code.requestFrom', { ip: remoteAddress })}`
          : ''}
      </p>
      {offerDiscoveryOff && (
        <Checkbox
          className={styles.discoveryOff}
          checked={turnOffDiscovery}
          onChange={setTurnOffDiscovery}
          disabled={busy}
          label={t('phonePair.code.turnOffDiscovery')}
        />
      )}
      {error && <p className={styles.error}>{error}</p>}
      <div className={styles.actions}>
        <Button tone="neutral" size={touch ? 'lg' : 'md'} disabled={busy} onClick={() => decide(false)}>
          {t('phonePair.code.deny')}
        </Button>
        <Button tone="accent" size={touch ? 'lg' : 'md'} disabled={busy} onClick={() => decide(true)}>
          {t('phonePair.code.allow')}
        </Button>
      </div>
    </>
  );
}

/**
 * The numeric-comparison prompt as a plain card, no backdrop and no service
 * wiring: for demo/marketing embeds that mount it with static props. The live
 * dashboard prompt is IncomingPairModal below.
 */
export function IncomingPairCard(props: PairPromptBodyProps) {
  return (
    <div className={styles.modal} data-assist-no-rep="">
      <PairPromptBody {...props} />
    </div>
  );
}

/**
 * Global numeric-comparison prompt. Subscribes to the
 * `panel/phone/pair-code/request` WS topic at the dashboard root and pops
 * a mini modal - the 6-digit pairing number plus Allow and Deny - whenever
 * a phone submits a code or initiates a Wi-Fi pair.
 *
 * Separate from the Pair Remote modal so it surfaces regardless of section,
 * and forces an explicit Allow / Deny (no X / Esc / backdrop-click dismiss)
 * rather than leaving a pair request hanging.
 */
export function IncomingPairModal() {
  const { t } = useTranslation();
  const { active, busy, error, offerDiscoveryOff, decide } = usePairApprovalRequest(true);

  if (!active) return null;

  const deviceLabel = active.deviceLabel || t('phonePair.deviceFallback');

  return (
    <Overlay
      open
      onClose={() => { /* must explicitly Allow or Deny */ }}
      variant="alert"
      noEscDismiss
      noBackdropDismiss
      ariaLabel={t('phonePair.code.requestTitle', { device: deviceLabel })}
      className={styles.modal}
      noRep
    >
      <PairPromptBody
        key={active.requestId}
        sas={active.sas}
        deviceLabel={deviceLabel}
        remoteAddress={active.remoteAddress}
        busy={busy}
        error={error}
        offerDiscoveryOff={offerDiscoveryOff}
        onDecide={(approved, turnOffDiscovery) => void decide(approved, turnOffDiscovery)}
      />
    </Overlay>
  );
}

/**
 * Remote Assist's incoming-connection prompt, the same shape as the pair
 * prompt: who is connecting, then Deny or Allow. No X, Esc or backdrop
 * dismiss; the service declines on its own when the prompt times out.
 */
export function IncomingAssistModal() {
  const { t } = useTranslation();
  const status = useAssistHostStatus();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorState, setErrorState] = useState<{ id: string; text: string } | null>(null);
  const pending = status?.pendingApproval ?? null;
  if (!pending) return null;

  const approvalId = pending.approvalId;
  const rep = pending.repDisplayName || t('assist.prompt.repFallback');
  const brand = pending.brandName || status?.brandName || '';
  const headline = pending.kind === 'extension'
    ? t('assist.prompt.extensionHeadline', { rep, brand, minutes: pending.extensionMinutes })
    : t('assist.prompt.headline', { rep, brand });
  const busy = busyId === approvalId;
  const error = errorState?.id === approvalId ? errorState.text : null;

  const decide = async (allowed: boolean) => {
    if (busy) return;
    setBusyId(approvalId);
    setErrorState(null);
    const result = await decideSupportAssistApproval(approvalId, allowed).catch(() => ({ ok: false }));
    if (!result.ok) setErrorState({ id: approvalId, text: t('assist.prompt.error') });
    setBusyId(cur => (cur === approvalId ? null : cur));
    refreshAssistHostStatus();
  };

  return (
    <Overlay
      open
      onClose={() => { /* must explicitly Allow or Deny */ }}
      variant="alert"
      noEscDismiss
      noBackdropDismiss
      ariaLabel={headline}
      className={styles.modal}
      noRep
    >
      <p className={styles.eyebrow}>{t('assist.prompt.eyebrow')}</p>
      <p className={styles.headline}>{headline}</p>
      <p className={styles.meta}>{t('assist.prompt.scope', { id: pending.repId })}</p>
      {error && <p className={styles.error}>{error}</p>}
      <div className={styles.actions}>
        <Button tone="neutral" size="md" disabled={busy} onClick={() => void decide(false)}>
          {t('phonePair.code.deny')}
        </Button>
        <Button tone="accent" size="md" disabled={busy} onClick={() => void decide(true)}>
          {t('phonePair.code.allow')}
        </Button>
      </div>
    </Overlay>
  );
}
