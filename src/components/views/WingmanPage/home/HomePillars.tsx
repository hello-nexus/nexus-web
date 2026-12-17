import { LayoutGrid, Lightbulb, ScanSearch } from 'lucide-react';
import { Card } from '../../../common/Card/Card';
import { useTranslation } from '../../../../lib/i18n';
import styles from './Home.module.scss';

interface HomePillarsProps {
  onScan?: () => void;
  onWidgets: () => void;
  onLighting: () => void;
}

/** The three things Wingman is for, always on one row: each opens its tab. */
export function HomePillars({ onScan, onWidgets, onLighting }: HomePillarsProps) {
  const { t } = useTranslation();
  const pillars = [
    { key: 'scan', icon: <ScanSearch size={20} />, title: t('wingman.home.pillar.scan.title'), sub: t('wingman.home.pillar.scan.sub'), open: onScan },
    { key: 'widgets', icon: <LayoutGrid size={20} />, title: t('wingman.widgets.intro.title'), sub: t('wingman.home.pillar.widgets.sub'), open: onWidgets },
    { key: 'lighting', icon: <Lightbulb size={20} />, title: t('wingman.lighting.intro.title'), sub: t('wingman.home.pillar.lighting.sub'), open: onLighting },
  ];
  return (
    <div className={styles.pillarsHost}>
      <div className={styles.pillars}>
        {pillars.map(p => (
          <Card key={p.key} className={styles.pillar} onClick={p.open} ariaLabel={`${p.title}. ${p.sub}`}>
            <span className={styles.pillarIcon} aria-hidden>{p.icon}</span>
            <span className={styles.pillarTitle}>{p.title}</span>
            <span className={styles.pillarSub}>{p.sub}</span>
          </Card>
        ))}
      </div>
    </div>
  );
}
