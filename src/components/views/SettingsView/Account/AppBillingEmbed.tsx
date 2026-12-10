import { useAppBilling } from '../../../../lib/appBilling';
import { BillingEmbedHost } from './BillingEmbedModal';

/** The app's one Stripe form dialog: whichever page started a checkout or card change, it opens here, over the dashboard. */
export function AppBillingEmbed() {
  const { access, controller } = useAppBilling();
  return <BillingEmbedHost access={access} controller={controller} />;
}
