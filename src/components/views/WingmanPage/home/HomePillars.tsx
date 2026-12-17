import { LayoutGrid, Lightbulb, ScanSearch } from 'lucide-react';
import { Card } from '../../../common/Card/Card';
import { DomainGlyph } from '../../../common/DomainGlyph/DomainGlyph';
import { useTranslation } from '../../../../lib/i18n';
import styles from './Home.module.scss';

interface HomePillarsProps {
  onScan?: () => void;
  onWidgets: () => void;
  onLighting: () => void;
}

/** The three things Wingman is for, always on one row, drawn like the Diagnostics domain tiles: each opens its tab. */
export function HomePillars({ onScan, onWidgets, onLighting }: HomePillarsProps) {
  const { t } = useTranslation();
  const pillars = [
    { key: 'scan', icon: ScanSearch, title: t('wingman.home.pillar.scan.title'), sub: t('wingman.home.pillar.scan.sub'), open: onScan },
    { key: 'widgets', icon: LayoutGrid, title: t('wingman.widgets.intro.title'), sub: t('wingman.home.pillar.widgets.sub'), open: onWidgets },
    { key: 'lighting', icon: Lightbulb, title: t('wingman.lighting.intro.title'), sub: t('wingman.home.pillar.lighting.sub'), open: onLighting },
  ];
  return (
    <div className={styles.pillarsHost}>
      <div className={styles.pillars}>
        {pillars.map(p => (
          <Card key={p.key} className={styles.pillar} dashHover icon={<p.icon size={18} />} title={<span className={styles.pillarTitle}>{p.title}</span>} onClick={p.open} ariaLabel={`${p.title}. ${p.sub}`}>
            <DomainGlyph icon={p.icon} />
            <span className={styles.pillarSub}>{p.sub}</span>
          </Card>
        ))}
      </div>
    </div>
  );
}
