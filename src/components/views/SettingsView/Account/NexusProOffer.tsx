import type { ReactNode } from 'react';
import { Sparkles, type LucideIcon } from 'lucide-react';
import { useTranslation } from '../../../../lib/i18n';
import { NexusProBadge } from '../../../icons/NexusProBadge';
import styles from './NexusProOffer.module.scss';

interface ProFeature {
  icon: LucideIcon;
  titleKey: string;
  descriptionKey: string;
  /** A short fact set apart under the description. */
  noteKey?: string;
}

// Keyed by the api's entitlement ids, in the order the plan lists them; an id it adds later shows nothing until it has copy here.
const PRO_FEATURES: Record<string, ProFeature> = {
  wingman_cloud: {
    icon: Sparkles,
    titleKey: 'wingman.mode.cloud',
    descriptionKey: 'account.billing.pro.wingman.description',
    noteKey: 'account.billing.pro.wingman.allowance',
  },
};

/** The entitlements this build has copy for, in plan order. */
export function proFeatures(ids: readonly string[]): ProFeature[] {
  return ids.flatMap(id => (Object.hasOwn(PRO_FEATURES, id) ? [PRO_FEATURES[id]] : []));
}

interface ProHeroProps {
  planName: string;
  pitch: string;
}

/** The big PRO badge with the plan's name and a one-line pitch. */
export function ProHero({ planName, pitch }: ProHeroProps) {
  return (
    <div className={styles.hero}>
      <NexusProBadge size="lg" />
      <div className={styles.heroText}>
        <h3 className={styles.heroTitle}>{planName}</h3>
        <p className={styles.heroPitch}>{pitch}</p>
      </div>
    </div>
  );
}

/** One card line per feature: an icon tile, the feature's name, what it does. */
export function ProFeatureList({ features }: { features: readonly ProFeature[] }): ReactNode {
  const { t } = useTranslation();
  if (features.length === 0) return null;
  return (
    <ul className={styles.features}>
      {features.map(feature => {
        const Icon = feature.icon;
        return (
          <li key={feature.titleKey} className={styles.feature}>
            <span className={styles.featureIcon} aria-hidden="true"><Icon size={22} /></span>
            <div className={styles.featureText}>
              <span className={styles.featureTitle}>{t(feature.titleKey)}</span>
              <span className={styles.featureDescription}>{t(feature.descriptionKey)}</span>
              {feature.noteKey && <span className={styles.featureNote}>{t(feature.noteKey)}</span>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
