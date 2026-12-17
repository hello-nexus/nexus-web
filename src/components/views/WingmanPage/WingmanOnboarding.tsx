import type { ReactNode } from 'react';
import { LayoutGrid, Lightbulb, Monitor, SlidersHorizontal, Sparkles, WandSparkles, Wifi, Zap } from 'lucide-react';
import { useTranslation } from '../../../lib/i18n';
import { Button } from '../../common/Button/Button';
import { Card } from '../../common/Card/Card';
import { EmptyState } from '../../common/EmptyState/EmptyState';
import { LIGHTING_TEMPLATES, WIDGET_TEMPLATES } from './templates';
import styles from './WingmanOnboarding.module.scss';

const CONTENT = {
  widgets: { icon: <LayoutGrid />, templates: WIDGET_TEMPLATES, points: { data: <Wifi />, control: <Zap />, place: <Monitor /> } },
  lighting: { icon: <Lightbulb />, templates: LIGHTING_TEMPLATES, points: { devices: <Sparkles />, adjust: <SlidersHorizontal />, change: <WandSparkles /> } },
} as const;

interface WingmanOnboardingProps {
  kind: keyof typeof CONTENT;
  /** Why nothing can be made now; shown above the ideas. */
  notice?: ReactNode;
  disabled: boolean;
  /** Sends a template's request. */
  onTemplate: (prompt: string) => void;
  /** Opens the empty preview and composer for the user's own words. */
  onDescribe: () => void;
}

/** What the Widgets and Lighting effects tabs show until Wingman has made the first one: what it can do, three ideas to try, and a way to ask for anything else. */
export function WingmanOnboarding({ kind, notice, disabled, onTemplate, onDescribe }: WingmanOnboardingProps) {
  const { t } = useTranslation();
  const { icon, templates, points } = CONTENT[kind];
  const base = `wingman.${kind}`;
  return (
    <div className={styles.root}>
      <EmptyState
        hero
        icon={icon}
        title={t(`${base}.intro.title`)}
        hint={t(`${base}.intro.hint`)}
        points={Object.entries(points).map(([key, point]) => ({ icon: point, text: t(`${base}.intro.${key}`) }))}
        action={(
          <div className={styles.try}>
            {notice}
            <span className={styles.label}>{t('wingman.intro.try')}</span>
            <div className={styles.templates}>
              {templates.map(({ key, icon: Icon }) => {
                const title = t(`${base}.template.${key}.title`);
                const prompt = t(`${base}.template.${key}.prompt`);
                return (
                  <Card
                    key={key}
                    compact
                    className={disabled ? styles.off : undefined}
                    icon={<Icon size={18} />}
                    title={title}
                    onClick={disabled ? undefined : () => onTemplate(prompt)}
                    ariaLabel={`${title}. ${prompt}`}
                  >
                    <span className={styles.prompt}>{prompt}</span>
                  </Card>
                );
              })}
            </div>
            <div className={styles.own}>
              <Button onClick={onDescribe} disabled={disabled}>{t('wingman.intro.own')}</Button>
            </div>
          </div>
        )}
      />
    </div>
  );
}
