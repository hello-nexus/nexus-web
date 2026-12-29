import { Stethoscope } from 'lucide-react';
import { useTranslation } from '../../../lib/i18n';
import { useDiagnosticsHealth } from '../../../hooks/useDiagnosticsHealth';
import { useSensorAlerts } from '../../../hooks/useSensorAlerts';
import { useFeatureFlags, useUnitPrefs } from '../../../hooks/useUiSettings';
import { DIAGNOSTICS_PREVIEW } from './diagnosticsPreviewData';
import type { DiagnosticsComponent, DiagnosticsStatus } from '../../../api/diagnostics';
import {
  aggregateDomainTiles,
  DOMAIN_ICON,
  domainTitleKey,
  reasonLabel,
  statusLabelKey,
  worstReason,
} from '../../../components/views/DiagnosticsView/diagnosticsHelpers';
import { alertLine, hasEndedAlert } from '../../../components/views/DiagnosticsView/sensorAlertHelpers';
import { Card } from '../../../components/common/Card/Card';
import { HoverTooltip } from '../../../components/common/HoverTooltip/HoverTooltip';
import { PanelStatusDot, PanelWidgetEmpty, PanelWidgetShell } from '../common/PanelWidgetChrome';
import { useSensorExtras } from '../../../hooks/useSensorExtras';
import { usePanelPreview } from '../common/PanelPreviewContext';
import type { WidgetProps } from '../types';
import styles from './DiagnosticsWidget.module.scss';

// PanelStatusDot's tone set is presence-shaped (online/away/busy/offline);
// this maps the ok/watch/act/unknown health scale onto it so the widget
// reuses the same dot every other widget's status line uses (see
// SteamWidget's PanelStatusDot + label pattern) instead of a bespoke dot.
function panelToneFor(status: DiagnosticsStatus): 'online' | 'away' | 'busy' | 'offline' {
  switch (status) {
    case 'ok': return 'online';
    case 'watch': return 'away';
    case 'act': return 'busy';
    default: return 'offline';
  }
}

export function DiagnosticsWidget({ widget, onSectionNavigate }: WidgetProps) {
  const { t } = useTranslation();
  const preview = usePanelPreview();
  const flags = useFeatureFlags();
  const { health: liveHealth } = useDiagnosticsHealth(!preview && flags.diagnostics);
  const health = preview ? DIAGNOSTICS_PREVIEW : liveHealth;
  const alerts = useSensorAlerts(!preview && flags.diagnostics);
  const prefs = useUnitPrefs();
  // Live sensors only name a coarse level in a battery alert's line, so the topic is left alone until one is showing.
  const extras = useSensorExtras(!preview && alerts.states.some(state =>
    (state.state === 'active' || hasEndedAlert(state))
    && alerts.rules.some(r => r.id === state.ruleId && r.sensor?.category === 'battery')));

  // The service sends an alert's reason as English text with no parameters, so the line is rebuilt
  // from the rule and state matched by component id; the service text stays the fallback.
  const alertText = (component: DiagnosticsComponent): string => {
    const ruleId = component.id.replace(/^alert:/, '');
    const rule = alerts.rules.find(r => r.id === ruleId);
    const state = alerts.states.find(s => s.ruleId === ruleId);
    if (!rule || !state) return component.reasons[0]?.summary ?? component.name;
    const sensor = extras.batteries.flatMap(b => b.sensors).find(s => s.id === rule.sensor?.id);
    return alertLine(t, rule, state, prefs, sensor);
  };

  if (!preview && !flags.diagnostics) {
    return (
      <PanelWidgetShell size={widget.size}>
        <PanelWidgetEmpty icon={<Stethoscope size={24} />} title={t('featureDisabled.widget.diagnostics')} />
      </PanelWidgetShell>
    );
  }

  if (!health) {
    return (
      <PanelWidgetShell size={widget.size}>
        <PanelWidgetEmpty icon={<Stethoscope size={24} />} title={t('diagnostics.title')} />
      </PanelWidgetShell>
    );
  }

  const worst = worstReason(health.components);
  const tiles = aggregateDomainTiles(health.components, { alertReasons: false });
  const alertComponents = health.components.filter(c => c.kind === 'alerts' && c.status !== 'ok');
  const worstAlert = alertComponents.find(c => c.status === 'act') ?? alertComponents[0];
  const worstOwner = worst ? health.components.find(c => c.reasons.includes(worst)) : undefined;

  if (widget.size === '4x2') {
    return (
      <PanelWidgetShell size={widget.size}>
        <div className={styles.blocks}>
          {tiles.map(tile => {
            const Icon = DOMAIN_ICON[tile.domain];
            const detail = tile.status !== 'ok' && tile.reasons[0]
              ? reasonLabel(tile.reasons[0], t)
              : t(statusLabelKey(tile.status));
            const content = (
              <span className={styles.blockInner}>
                {Icon && <Icon size={20} className={styles.icon} aria-hidden />}
                <span className={styles.blockText}>
                  <span className={styles.blockTitle}>
                    <PanelStatusDot tone={panelToneFor(tile.status)} />
                    <span className={styles.blockName}>{t(domainTitleKey(tile.domain))}</span>
                  </span>
                  <span className={styles.blockDetail}>{detail}</span>
                </span>
              </span>
            );
            // onSectionNavigate exists only on the desktop dashboard; elsewhere
            // there is no page to open, so the block is not a button.
            return (
              <Card
                key={tile.domain}
                compact
                interactive={onSectionNavigate !== undefined}
                className={styles.block}
                onClick={onSectionNavigate ? () => onSectionNavigate('diagnostics', { tab: tile.domain }) : undefined}
              >
                {content}
              </Card>
            );
          })}
          {worstAlert && (
            <div className={styles.alertLine}>
              <PanelStatusDot tone={panelToneFor(worstAlert.status)} />
              <span className={styles.alertText}>{alertText(worstAlert)}</span>
            </div>
          )}
        </div>
      </PanelWidgetShell>
    );
  }

  return (
    <PanelWidgetShell size={widget.size} className={styles.widget}>
      <Stethoscope size={28} className={styles.icon} aria-hidden />
      <span className={styles.overall}>{t(statusLabelKey(health.overall))}</span>
      <div className={styles.dots}>
        {tiles.map(tile => {
          const label = `${t(domainTitleKey(tile.domain))}: ${t(statusLabelKey(tile.status))}`;
          return (
            <HoverTooltip key={tile.domain} body={label} side="top">
              <span className={styles.dotSlot} role="img" aria-label={label} tabIndex={0}>
                <PanelStatusDot tone={panelToneFor(tile.status)} />
              </span>
            </HoverTooltip>
          );
        })}
      </div>
      {health.overall !== 'ok' && worst && (
        <div className={styles.reason}>{worstOwner?.kind === 'alerts' ? alertText(worstOwner) : reasonLabel(worst, t)}</div>
      )}
    </PanelWidgetShell>
  );
}
