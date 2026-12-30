import { useCallback, useEffect, useRef, useState } from 'react';
import { CircleEqual, Fan, Lightbulb, Unplug } from 'lucide-react';
import { ViewHeader } from '../../common/ViewHeader/ViewHeader';
import { EmptyState } from '../../common/EmptyState/EmptyState';
import { Button } from '../../common/Button/Button';
import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { CoolingPageLink } from './CoolingPageLink';
import { SettingSelect, SettingSlider, SettingToggle } from '../../common/SettingRow/SettingRow';
import { HsvPicker } from '../../common/HsvPicker/HsvPicker';
import {
  getLianLiTlLighting,
  getLianLiTlState,
  lianLiTlScreenApi,
  setLianLiTlLighting,
  type LianLiTlLighting,
  type LianLiTlLightingPatch,
  type LianLiTlScope,
  type LianLiTlState,
} from '../../../api/lianli-tl';
import { LianLiWirelessScreenTab } from './LianLiWirelessScreenTab';
import { streamedPanelId } from '../../../hooks/usePanelDevices';
import { panelDeviceKey } from '../../../hooks/useUnifiedDevices';
import { useUnitPrefs } from '../../../hooks/useUiSettings';
import { useTranslation } from '../../../lib/i18n';
import { formatNumber, localizeNumbers } from '../../../lib/units';
import type { DashboardSectionNavigate } from '../../../panel/engine/panelLayoutHelpers';
import styles from './LianLiDevicePage.module.scss';
import { useReportDeviceWaiting } from './deviceDetecting';
import { TabScroller } from './TabScroller';

// Polling interval matches the service RpmPollMs.
const RPM_POLL_MS = 2000;

// Brightness and speed are firmware levels; the slider presents them as a percentage.
const PERCENT_PER_LEVEL = 25;

const DEFAULT_COLOR = '#FFFFFF';

const SCOPES: LianLiTlScope[] = ['all', 'top', 'bottom'];

interface LianLiTlDevicePageProps {
  onSectionNavigate?: DashboardSectionNavigate;
}

export function LianLiTlDevicePage({ onSectionNavigate }: LianLiTlDevicePageProps) {
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = useState<'lighting' | 'cooling' | 'screens'>('lighting');
  const { numberFormat } = useUnitPrefs();
  const [connection, setConnection] = useState<'unknown' | 'connected' | 'disconnected'>('unknown');
  useReportDeviceWaiting(connection !== 'connected');
  const [tlState, setTlState] = useState<LianLiTlState | null>(null);
  const [screenCount, setScreenCount] = useState(0);
  const [lighting, setLighting] = useState<LianLiTlLighting | null>(null);
  const aliveRef = useRef(true);
  const connectedRef = useRef(false);
  const lightingRef = useRef<LianLiTlLighting | null>(null);

  const applyLocal = useCallback((next: LianLiTlLighting) => {
    lightingRef.current = next;
    setLighting(next);
  }, []);

  const commitLighting = useCallback(async (patch: LianLiTlLightingPatch) => {
    await setLianLiTlLighting(patch).catch(() => null);
  }, []);

  const refreshScreenCount = useCallback(async () => {
    const screens = await lianLiTlScreenApi.getScreens().catch(() => null);
    if (aliveRef.current && screens !== null) setScreenCount(screens.length);
  }, []);

  const refresh = useCallback(async () => {
    const s = await getLianLiTlState();
    if (!aliveRef.current) return;
    if (s === null) return;
    if (!s.isConnected) {
      connectedRef.current = false;
      setConnection('disconnected');
      setTlState(null);
      lightingRef.current = null;
      setLighting(null);
      return;
    }
    connectedRef.current = true;
    setConnection('connected');
    setTlState(s);
    void refreshScreenCount();
    // Only when we hold no look: a refetch racing an in-flight edit reverts the control.
    if (lightingRef.current !== null) return;
    const l = await getLianLiTlLighting().catch(() => null);
    if (!aliveRef.current || l === null) return;
    lightingRef.current = l;
    setLighting(l);
  }, [refreshScreenCount]);

  const refreshRpm = useCallback(async () => {
    if (!connectedRef.current) { void refresh(); return; }
    const s = await getLianLiTlState();
    if (!aliveRef.current || s === null) return;
    if (!s.isConnected) {
      connectedRef.current = false;
      setConnection('disconnected');
      setTlState(null);
      lightingRef.current = null;
      setLighting(null);
      return;
    }
    setTlState(s);
    void refreshScreenCount();
  }, [refresh, refreshScreenCount]);

  useEffect(() => {
    aliveRef.current = true;
    void refresh();
    const onFocus = () => { void refresh(); };
    window.addEventListener('focus', onFocus);
    const id = window.setInterval(() => { void refreshRpm(); }, RPM_POLL_MS);
    return () => {
      aliveRef.current = false;
      window.removeEventListener('focus', onFocus);
      window.clearInterval(id);
    };
  }, [refresh, refreshRpm]);

  if (connection === 'disconnected') {
    return (
      <div className={styles.page}>
        {/* eslint-disable-next-line i18next/no-literal-string -- brand + model name */}
        <ViewHeader title="Lian Li Uni Fan TL" />
        <div className={`${styles.pageBody} pageBody`}>
          <EmptyState icon={<Unplug size={40} />} title={t('devices.lianli-tl.notConnected')} />
        </div>
      </div>
    );
  }

  const stateLoaded = tlState !== null;
  const lightingLoaded = lighting !== null;
  // "Off" is the payload's disable flag; the look fields it would carry are ignored.
  const lightsOff = lighting?.mode === 'off';

  const hasCooling = stateLoaded && tlState.fans.length > 0;
  const hasScreens = screenCount > 0;
  const tabs = [
    { key: 'lighting', label: t('lighting.title'), icon: <Lightbulb size={14} /> },
    ...(hasCooling ? [{ key: 'cooling', label: t('cooling.title'), icon: <Fan size={14} /> }] : []),
    ...(hasScreens ? [{ key: 'screens', label: t('devices.lianli-wireless.tab.screen'), icon: <CircleEqual size={14} /> }] : []),
  ];
  // A tab that disappears (fans unplugged) falls back to Lighting.
  const tab = tabs.some(x => x.key === activeTab) ? activeTab : 'lighting';

  return (
    <div className={styles.page}>
      <ViewHeader
        // eslint-disable-next-line i18next/no-literal-string -- brand + model name
        title="Lian Li Uni Fan TL"
        tabs={tabs.length > 1 ? tabs : undefined}
        activeTab={tab}
        onTabChange={key => setActiveTab(key as 'lighting' | 'cooling' | 'screens')}
      />
      <TabScroller tabKey={tab} className={`${styles.pageBody} pageBody`}>
        {tab === 'screens' ? (
          <LianLiWirelessScreenTab
            api={lianLiTlScreenApi}
            supportsBrightness={false}
            supportsSleepWhenLocked={false}
            onOpenScreenPanel={onSectionNavigate
              ? id => onSectionNavigate('device', { deviceKey: panelDeviceKey(streamedPanelId(id)) })
              : undefined}
          />
        ) : tab === 'cooling' ? (
          <SettingsSection
            title={t('devices.lianli-tl.fansSection')}
            boxClassName={styles.sectionBox}
          >
            {stateLoaded
              ? tlState.fans.map((fan, i) => (
                  <div key={i} className={styles.row}>
                    <span className={styles.rowLabel}>
                      {t('devices.lianli-tl.fanLabel', { port: fan.port, n: fan.fanIndex })}
                    </span>
                    <span className={styles.rowValue}>{`${formatNumber(fan.rpm, numberFormat)} RPM`}</span>
                    <span className={styles.rowValue}>{localizeNumbers(`${fan.duty}%`, numberFormat)}</span>
                  </div>
                ))
              : <div className={`${styles.row} ${styles.rowDisabled}`} />
            }
            <CoolingPageLink hint={t('devices.coolingPage.speedHint')} onSectionNavigate={onSectionNavigate} />
          </SettingsSection>
        ) : (
          <>
          <LianLiTlArgbSyncSection
            lighting={lighting}
            disabled={!lightingLoaded}
            onLighting={applyLocal}
            commit={patch => setLianLiTlLighting(patch).then(r => r !== null, () => false)}
            aliveRef={aliveRef}
          />
          <SettingsSection
            title={t('devices.lianli-tl.lightingSection')}
            boxClassName={styles.sectionBox}
          >
            <SettingSelect
              label={t('devices.lianli-tl.lightingMode')}
              value={lighting?.mode ?? ''}
              onChange={v => {
                if (!lighting) return;
                applyLocal({ ...lighting, mode: v });
                void commitLighting({ mode: v });
              }}
              options={(lighting?.modes ?? []).map(m => ({ value: m.key, label: m.label }))}
              disabled={!lightingLoaded || lighting?.argbSync === true}
            />

            {!lightsOff && (
            <SettingSelect
              label={t('devices.lianli-tl.lightingScope')}
              value={lighting?.scope ?? 'all'}
              onChange={v => {
                if (!lighting) return;
                const scope = v as LianLiTlScope;
                applyLocal({ ...lighting, scope });
                void commitLighting({ scope });
              }}
              options={SCOPES.map(s => ({ value: s, label: t(`devices.lianli-tl.scopes.${s}`) }))}
              disabled={!lightingLoaded || lighting?.argbSync === true}
            />
            )}

            {!lightsOff && (
            <SettingSlider
              editable
              trackFill
              label={t('devices.lianli-tl.lightingBrightness')}
              value={(lighting?.brightness ?? 0) * PERCENT_PER_LEVEL}
              min={0}
              max={100}
              step={PERCENT_PER_LEVEL}
              formatValue={v => localizeNumbers(`${v}%`, numberFormat)}
              ariaLabel={t('devices.lianli-tl.lightingBrightnessAria')}
              disabled={!lightingLoaded || lighting?.argbSync === true}
              onChange={(v: number, commit?: boolean) => {
                if (!lighting) return;
                const level = Math.round(v / PERCENT_PER_LEVEL);
                applyLocal({ ...lighting, brightness: level });
                if (commit) void commitLighting({ brightness: level });
              }}
              onCommit={(v: number) => {
                void commitLighting({ brightness: Math.round(v / PERCENT_PER_LEVEL) });
              }}
            />
            )}

            {!lightsOff && (
            <SettingSlider
              editable
              trackFill
              label={t('devices.lianli-tl.lightingSpeed')}
              value={(lighting?.speed ?? 0) * PERCENT_PER_LEVEL}
              min={0}
              max={100}
              step={PERCENT_PER_LEVEL}
              formatValue={v => localizeNumbers(`${v}%`, numberFormat)}
              ariaLabel={t('devices.lianli-tl.lightingSpeedAria')}
              disabled={!lightingLoaded || lighting?.argbSync === true}
              onChange={(v: number, commit?: boolean) => {
                if (!lighting) return;
                const level = Math.round(v / PERCENT_PER_LEVEL);
                applyLocal({ ...lighting, speed: level });
                if (commit) void commitLighting({ speed: level });
              }}
              onCommit={(v: number) => {
                void commitLighting({ speed: Math.round(v / PERCENT_PER_LEVEL) });
              }}
            />
            )}

            {!lightsOff && (
            <SettingSelect
              label={t('devices.lianli-tl.lightingDirection')}
              value={String(lighting?.direction ?? 0)}
              onChange={v => {
                if (!lighting) return;
                const d = Number(v);
                applyLocal({ ...lighting, direction: d });
                void commitLighting({ direction: d });
              }}
              options={[0, 1, 2, 3, 4, 5].map(d => ({
                value: String(d),
                label: t('devices.lianli-tl.directionN', { n: d + 1 }),
              }))}
              disabled={!lightingLoaded || lighting?.argbSync === true}
            />
            )}

            {lightingLoaded && !lightsOff && (
              <div className={styles.colorBlock} data-settings-aside="true">
                {(lighting?.colors ?? []).map((color, i) => (
                  <div key={i} className={styles.colorEntry}>
                    <HsvPicker
                      value={color}
                      onPreview={(hex: string) => {
                        if (!lighting) return;
                        const next = [...lighting.colors];
                        next[i] = hex;
                        applyLocal({ ...lighting, colors: next });
                      }}
                      onCommit={(hex: string) => {
                        if (!lighting) return;
                        const next = [...lighting.colors];
                        next[i] = hex;
                        applyLocal({ ...lighting, colors: next });
                        void commitLighting({ colors: next });
                      }}
                    />
                    <div className={styles.colorActions}>
                      <Button
                        size="sm"
                        tone="neutral"
                        onClick={() => {
                          if (!lighting) return;
                          const next = lighting.colors.filter((_, idx) => idx !== i);
                          applyLocal({ ...lighting, colors: next });
                          void commitLighting({ colors: next });
                        }}
                      >
                        {t('devices.lianli-tl.removeColor')}
                      </Button>
                    </div>
                  </div>
                ))}
                {(lighting?.colors.length ?? 0) < (lighting?.maxColors ?? 0) && (
                  <Button
                    size="sm"
                    tone="neutral"
                    onClick={() => {
                      if (!lighting) return;
                      const next = [...lighting.colors, DEFAULT_COLOR];
                      applyLocal({ ...lighting, colors: next });
                      void commitLighting({ colors: next });
                    }}
                  >
                    {t('devices.lianli-tl.addColor')}
                  </Button>
                )}
                <p className={styles.customNote} data-settings-aside="true">
                  {t('devices.lianli-tl.colorsNote')}
                </p>
              </div>
            )}
          </SettingsSection>
          </>
        )}
      </TabScroller>
    </div>
  );
}

interface LianLiTlArgbSyncSectionProps {
  lighting: LianLiTlLighting | null;
  disabled: boolean;
  onLighting: (next: LianLiTlLighting) => void;
  commit: (patch: LianLiTlLightingPatch) => Promise<boolean>;
  aliveRef: { current: boolean };
}

function LianLiTlArgbSyncSection({ lighting, disabled, onLighting, commit, aliveRef }: LianLiTlArgbSyncSectionProps) {
  const { t } = useTranslation();
  // Switched on with no header saved yet: the picker shows and the pick turns sync on.
  const [choosing, setChoosing] = useState(false);
  // Locks the controls while a save is in flight, so a late refusal cannot revert a newer save.
  const [saving, setSaving] = useState(false);
  const sources = lighting?.argbSyncSources ?? [];
  const stored = lighting?.argbSyncSource ?? '';
  const source = sources.some(s => s.id === stored) ? stored : '';
  const on = lighting?.argbSync === true;

  // It decides which controls lock, so a refused save must not leave the page showing it.
  const save = (next: LianLiTlLighting, previous: LianLiTlLighting, patch: LianLiTlLightingPatch) => {
    onLighting(next);
    setSaving(true);
    return commit(patch).then(ok => {
      if (!aliveRef.current) return ok;
      if (!ok) onLighting(previous);
      setSaving(false);
      return ok;
    });
  };

  return (
    <SettingsSection title={t('devices.lianli.argbSyncSection')} boxClassName={styles.sectionBox}>
      <SettingToggle
        label={t('devices.motherboardArgb.label')}
        description={on || choosing ? t('devices.motherboardArgb.hint') : t('devices.lianli-tl.argbSyncOffHint')}
        checked={on || choosing}
        disabled={disabled || saving}
        onChange={next => {
          if (!lighting) return;
          if (next && sources.length > 0 && !source) {
            setChoosing(true);
            return;
          }
          setChoosing(false);
          if (next === on) return;
          void save(
            { ...lighting, argbSync: next },
            lighting,
            source && next ? { argbSync: true, argbSyncSource: source } : { argbSync: next },
          );
        }}
      />
      {sources.length > 0 && (on || choosing) && (
        <SettingSelect
          label={t('devices.lianli.argbSyncSource')}
          value={source}
          placeholder={t('devices.lianli.argbSyncChoose')}
          onChange={v => {
            if (!lighting || !v) return;
            void save({ ...lighting, argbSync: true, argbSyncSource: v }, lighting, { argbSync: true, argbSyncSource: v })
              .then(ok => { if (ok) setChoosing(false); });
          }}
          options={sources.map(s => ({ value: s.id, label: s.name }))}
          disabled={disabled || saving}
        />
      )}
    </SettingsSection>
  );
}
