import { useEffect, useRef, useState } from 'react';
import { ConfirmModal } from '../../../common/ConfirmModal/ConfirmModal';
import { InlineError } from '../../../common/InlineError/InlineError';
import { Spinner } from '../../../common/Spinner/Spinner';
import { useTranslation } from '../../../../lib/i18n';
import type { BillingAccess, BillingController, BillingEmbed } from './billingSession';
import { billingEmbedState, billingErrorMessage } from './billingUtils';
import styles from './AccountBilling.module.scss';

// A form that has not said it is on screen by now gets Stripe's own page offered in its place.
export const BILLING_EMBED_LOAD_TIMEOUT_MS = 8000;

const noop = () => {};
const FAILED_TONE = 'warning' as const;

interface BillingEmbedModalProps {
  embed: BillingEmbed;
  controller: BillingController;
}

/**
 * Stripe's form (Checkout or the card change) in a frame over the page, so paying never leaves it. The frame
 * is nexus-api's embed page; its messages count only from that page's own origin and window, and "done" only
 * closes the dialog: the account state decides what was bought. Cancel is the one way out besides finishing,
 * since a stray click or key must not drop a half-typed card.
 *
 * Only the page's own "ready" proves the form is up: a frame the browser refused or could not reach still
 * fires its load event. Until then a spinner shows, and a form that reports an error, or says nothing in
 * time, gets the browser offered in its place.
 */
export function BillingEmbedModal({ embed, controller }: BillingEmbedModalProps) {
  const { t } = useTranslation();
  const frame = useRef<HTMLIFrameElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [late, setLate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setLate(true), BILLING_EMBED_LOAD_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== embed.origin || event.source !== frame.current?.contentWindow) return;
      const said = billingEmbedState(event.data);
      if (said === 'complete') controller.embedCompleted();
      else if (said) setState(said);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [embed.origin, controller]);

  const failed = state === 'error' || (late && state === 'loading');
  const title = embed.plan ? t('account.billing.embed.title', { plan: embed.plan.name }) : t('account.billing.changeCard');

  const openInBrowser = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const res = await controller.openEmbedInBrowser();
    setBusy(false);
    if (res && !res.ok) setError(billingErrorMessage(t, res));
  };

  return (
    <ConfirmModal
      open
      title={title}
      message=""
      size="wide"
      destructive={false}
      disableEnter
      note={failed ? t('account.billing.embed.failed') : undefined}
      noteTone={FAILED_TONE}
      hideConfirm={!failed}
      confirmLabel={t('account.billing.embed.openInBrowser')}
      confirmDisabled={busy}
      onConfirm={() => { void openInBrowser(); }}
      onCancel={controller.closeEmbed}
      onDismiss={noop}
    >
      <div className={styles.embed}>
        {state === 'loading' && <span className={styles.embedLoading}><Spinner size={24} /></span>}
        <iframe
          ref={frame}
          className={styles.embedFrame}
          src={embed.src}
          title={title}
          allow="payment"
          referrerPolicy="no-referrer"
        />
      </div>
      {error && <InlineError>{error}</InlineError>}
    </ConfirmModal>
  );
}

/** The open form of a billing state, if there is one. Mounted once per page, by whoever holds the state. */
export function BillingEmbedHost({ access, controller }: { access: BillingAccess; controller: BillingController }) {
  if (access.status !== 'on' || !access.embed) return null;
  // Keyed by the frame, so a new form starts with a fresh load clock.
  return <BillingEmbedModal key={access.embed.src} embed={access.embed} controller={controller} />;
}
