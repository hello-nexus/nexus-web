import { useCallback, useEffect, useRef, useState } from 'react';
import { Fan, Lightbulb, Unplug } from 'lucide-react';
import { ViewHeader } from '../../common/ViewHeader/ViewHeader';
import { EmptyState } from '../../common/EmptyState/EmptyState';
import { SettingSelect, SettingSlider } from '../../common/SettingRow/SettingRow';
import { HsvPicker } from '../../common/HsvPicker/HsvPicker';
import { Button } from '../../common/Button/Button';
import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { CoolingPageLink } from './CoolingPageLink';
import { LightingPageSwitch } from './LightingPageSwitch';
import {
  getGalahad2State,
  getGalahad2Lighting,
  setGalahad2Lighting,
  type Galahad2State,
  type Galahad2Lighting,
  type Galahad2LightingPatch,
} from '../../../api/lianli-aio';
import { useUnitPrefs } from '../../../hooks/useUiSettings';
import { useTranslation } from '../../../lib/i18n';
import { formatNumber, localizeNumbers } from '../../../lib/units';
import styles from './LianLiDevicePage.module.scss';
import { useReportDeviceWaiting } from './deviceDetecting';
import { TabScroller } from './TabScroller';

const PERCENT_PER_LEVEL = 25;
// Mode key under which the Lighting page drives the device.
const LIGHTING_PAGE_MODE = 'canvas';
const DEFAULT_COLOR = '#ffffff';
const DEFAULT_COLOR_SECONDARY = '#000000';
// Polling interval matches the service RpmPollMs.
const RPM_POLL_MS = 2000;

interface Galahad2DevicePageProps {
  onSectionNavigate?: (section: string) => void;
}

export function Galahad2DevicePage({ onSectionNavigate }: Galahad2DevicePageProps) {
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = useState<'lighting' | 'cooling'>('lighting');
  const { numberFormat } = useUnitPrefs();
  const [connection, setConnection] = useState<'unknown' | 'connected' | 'disconnected'>('unknown');
  useReportDeviceWaiting(connection !== 'connected');
  const [aioState, setAioState] = useState<Galahad2State | null>(null);
  const [lighting, setLighting] = useState<Galahad2Lighting | null>(null);
  const aliveRef = useRef(true);
  const connectedRef = useRef(false);

  const refresh = useCallback(async () => {
    const s = await getGalahad2State();
    if (!aliveRef.current) return;
    if (s === null) return;
    if (!s.isConnected) {
      connectedRef.current = false;
      setConnection('disconnected');
      setAioState(null);
      setLighting(null);
      return;
    }
    connectedRef.current = true;
    setConnection('connected');
    setAioState(s);
    const lt = await getGalahad2Lighting().catch(() => null);
    if (!aliveRef.current) return;
    if (lt) setLighting(lt);
  }, []);

  const refreshRpm = useCallback(async () => {
    if (!connectedRef.current) { void refresh(); return; }
    const s = await getGalahad2State();
    if (!aliveRef.current || s === null) return;
    if (!s.isConnected) {
      connectedRef.current = false;
      setConnection('disconnected');
      setAioState(null);
      setLighting(null);
      return;
    }
    setAioState(s);
  }, [refresh]);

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

  const commitLighting = useCallback(async (patch: Galahad2LightingPatch) => {
    await setGalahad2Lighting(patch);
  }, []);

  if (connection === 'disconnected') {
    return (
      <div className={styles.page}>
        {/* eslint-disable-next-line i18next/no-literal-string -- brand + model name */}
        <ViewHeader title="Lian Li Galahad II" />
        <div className={`${styles.pageBody} pageBody`}>
          <EmptyState icon={<Unplug size={40} />} title={t('devices.lianli-aio.notConnected')} />
        </div>
      </div>
    );
  }

  const stateLoaded = aioState !== null;
  const lightingLoaded = lighting !== null;

  // The animation the device plays when the Lighting page is not driving it.
  const effectModes = (lighting?.modes ?? []).filter(m => m.key !== LIGHTING_PAGE_MODE);
  const effectKey = lighting
    ? (lighting.mode !== LIGHTING_PAGE_MODE ? lighting.mode : lighting.effectMode ?? effectModes[0]?.key ?? '')
    : '';
  const selectedMode = effectModes.find(m => m.key === effectKey) ?? null;
  const isCanvasMode = lighting?.mode === LIGHTING_PAGE_MODE;

  const hasCooling = stateLoaded;
  const tab = hasCooling ? activeTab : 'lighting';
  const tabs = hasCooling
    ? [
        { key: 'lighting', label: t('lighting.title'), icon: <Lightbulb size={14} /> },
        { key: 'cooling', label: t('cooling.title'), icon: <Fan size={14} /> },
      ]
    : undefined;

  return (
    <div className={styles.page}>
      <ViewHeader
        // eslint-disable-next-line i18next/no-literal-string -- brand + model name
        title="Lian Li Galahad II"
        tabs={tabs}
        activeTab={tab}
        onTabChange={key => setActiveTab(key as 'lighting' | 'cooling')}
      />
      <TabScroller tabKey={tab} className={`${styles.pageBody} pageBody`}>
        {tab === 'cooling' ? (
          <SettingsSection
            title={t('devices.lianli-aio.statusSection')}
            boxClassName={styles.sectionBox}
          >
            <div className={`${styles.row} ${!stateLoaded ? styles.rowDisabled : ''}`}>
              <span className={styles.rowLabel}>{t('devices.lianli-aio.fan')}</span>
              <span className={styles.rowValue}>{stateLoaded ? `${formatNumber(aioState.fanRpm, numberFormat)} RPM` : ''}</span>
              <span className={styles.rowValue}>{stateLoaded ? localizeNumbers(`${aioState.fanDuty}%`, numberFormat) : ''}</span>
            </div>
            <div className={`${styles.row} ${!stateLoaded ? styles.rowDisabled : ''}`}>
              <span className={styles.rowLabel}>{t('devices.lianli-aio.pump')}</span>
              <span className={styles.rowValue}>{stateLoaded ? `${formatNumber(aioState.pumpRpm, numberFormat)} RPM` : ''}</span>
              <span className={styles.rowValue}>{stateLoaded ? localizeNumbers(`${aioState.pumpDuty}%`, numberFormat) : ''}</span>
            </div>
            <CoolingPageLink hint={t('devices.coolingPage.speedHint')} onSectionNavigate={onSectionNavigate} />
          </SettingsSection>
        ) : (
          <SettingsSection
            title={t('devices.lianli.lightingSection')}
            boxClassName={styles.sectionBox}
          >
            <LightingPageSwitch
              on={isCanvasMode}
              disabled={!lightingLoaded}
              onChange={on => {
                if (!lighting) return;
                const mode = on ? LIGHTING_PAGE_MODE : effectKey;
                setLighting({ ...lighting, mode });
                void commitLighting({ mode });
              }}
              onSectionNavigate={onSectionNavigate}
            />

            <SettingSelect
              label={t('devices.lianli.lightingMode')}
              value={effectKey}
              onChange={v => {
                if (!lighting) return;
                setLighting({ ...lighting, mode: v, effectMode: v });
                void commitLighting({ mode: v });
              }}
              options={effectModes.map(m => ({ value: m.key, label: m.label }))}
              disabled={!lightingLoaded || isCanvasMode}
            />

            {selectedMode?.hasBrightness && (
              <SettingSlider
                editable
                trackFill
                label={t('devices.lianli.lightingBrightness')}
                value={(lighting?.brightness ?? 0) * PERCENT_PER_LEVEL}
                min={0}
                max={100}
                step={PERCENT_PER_LEVEL}
                formatValue={v => localizeNumbers(`${v}%`, numberFormat)}
                ariaLabel={t('devices.lianli.lightingBrightnessAria')}
                disabled={!lightingLoaded || isCanvasMode}
                onChange={(v: number, commit?: boolean) => {
                  if (!lighting) return;
                  const level = Math.round(v / PERCENT_PER_LEVEL);
                  setLighting({ ...lighting, brightness: level });
                  if (commit) void commitLighting({ brightness: level });
                }}
                onCommit={(v: number) => {
                  void commitLighting({ brightness: Math.round(v / PERCENT_PER_LEVEL) });
                }}
              />
            )}

            {selectedMode?.hasSpeed && (
              <SettingSlider
                editable
                trackFill
                label={t('devices.lianli.lightingSpeed')}
                value={(lighting?.speed ?? 0) * PERCENT_PER_LEVEL}
                min={0}
                max={100}
                step={PERCENT_PER_LEVEL}
                formatValue={v => localizeNumbers(`${v}%`, numberFormat)}
                ariaLabel={t('devices.lianli.lightingSpeedAria')}
                disabled={!lightingLoaded || isCanvasMode}
                onChange={(v: number, commit?: boolean) => {
                  if (!lighting) return;
                  const level = Math.round(v / PERCENT_PER_LEVEL);
                  setLighting({ ...lighting, speed: level });
                  if (commit) void commitLighting({ speed: level });
                }}
                onCommit={(v: number) => {
                  void commitLighting({ speed: Math.round(v / PERCENT_PER_LEVEL) });
                }}
              />
            )}

            {selectedMode?.hasDirection && (
              <SettingSelect
                label={t('devices.lianli.lightingDirection')}
                value={String(lighting?.direction ?? 0)}
                onChange={v => {
                  if (!lighting) return;
                  const d = Number(v);
                  setLighting({ ...lighting, direction: d });
                  void commitLighting({ direction: d });
                }}
                options={[
                  { value: '0', label: t('devices.lianli.directionLtr') },
                  { value: '1', label: t('devices.lianli.directionRtl') },
                ]}
                disabled={!lightingLoaded || isCanvasMode}
              />
            )}

            {selectedMode && selectedMode.colorsMax > 0 && lightingLoaded && (
              <div className={`${styles.colorBlock} ${isCanvasMode ? styles.rowDisabled : ''}`} data-settings-aside="true">
                {selectedMode.colorsMax === 2 ? (
                  <div className={styles.colorPairRow}>
                    {([0, 1] as const).map(i => {
                      const color = lighting?.colors[i] ?? DEFAULT_COLOR_SECONDARY;
                      return (
                        <div key={i} className={styles.colorEntry}>
                          <span className={styles.colorLabel}>
                            {t('devices.lianli.colorN', { n: i + 1 })}
                          </span>
                          <HsvPicker
                            value={color}
                            disabled={isCanvasMode}
                            onPreview={(hex: string) => {
                              if (!lighting) return;
                              const next = [...lighting.colors];
                              while (next.length < 2) next.push(DEFAULT_COLOR_SECONDARY);
                              next[i] = hex;
                              setLighting({ ...lighting, colors: next });
                            }}
                            onCommit={(hex: string) => {
                              if (!lighting) return;
                              const next = [...lighting.colors];
                              while (next.length < 2) next.push(DEFAULT_COLOR_SECONDARY);
                              next[i] = hex;
                              setLighting({ ...lighting, colors: next });
                              void commitLighting({ colors: next });
                            }}
                          />
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <>
                    {(lighting?.colors ?? []).map((color, i) => (
                      <div key={i} className={styles.colorEntry}>
                        <HsvPicker
                          value={color}
                          disabled={isCanvasMode}
                          onPreview={(hex: string) => {
                            if (!lighting) return;
                            const next = [...lighting.colors];
                            next[i] = hex;
                            setLighting({ ...lighting, colors: next });
                          }}
                          onCommit={(hex: string) => {
                            if (!lighting) return;
                            const next = [...lighting.colors];
                            next[i] = hex;
                            setLighting({ ...lighting, colors: next });
                            void commitLighting({ colors: next });
                          }}
                        />
                        <div className={styles.colorActions}>
                          {(lighting?.colors.length ?? 0) > selectedMode.colorsMin && (
                            <Button
                              size="sm"
                              tone="neutral"
                              disabled={isCanvasMode}
                              onClick={() => {
                                if (!lighting) return;
                                const next = lighting.colors.filter((_, idx) => idx !== i);
                                setLighting({ ...lighting, colors: next });
                                void commitLighting({ colors: next });
                              }}
                            >
                              {t('devices.lianli.removeColor')}
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                    {(lighting?.colors.length ?? 0) < selectedMode.colorsMax && (
                      <div className={styles.colorActions}>
                        <Button
                          size="sm"
                          tone="neutral"
                          disabled={isCanvasMode}
                          onClick={() => {
                            if (!lighting) return;
                            const next = [...lighting.colors, DEFAULT_COLOR];
                            setLighting({ ...lighting, colors: next });
                            void commitLighting({ colors: next });
                          }}
                        >
                          {t('devices.lianli.addColor')}
                        </Button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {lightingLoaded && effectKey === 'staticColor' && (
              <div className={`${styles.colorBlock} ${isCanvasMode ? styles.rowDisabled : ''}`} data-settings-aside="true">
                <div className={styles.colorPairRow}>
                  <div className={styles.colorEntry}>
                    <span className={styles.colorLabel}>{t('devices.lianli-aio.innerColor')}</span>
                    <HsvPicker
                      value={lighting?.innerColor ?? DEFAULT_COLOR}
                      disabled={isCanvasMode}
                      onPreview={(hex: string) => {
                        if (!lighting) return;
                        setLighting({ ...lighting, innerColor: hex });
                      }}
                      onCommit={(hex: string) => {
                        if (!lighting) return;
                        setLighting({ ...lighting, innerColor: hex });
                        void commitLighting({ innerColor: hex });
                      }}
                    />
                  </div>
                  <div className={styles.colorEntry}>
                    <span className={styles.colorLabel}>{t('devices.lianli-aio.outerColor')}</span>
                    <HsvPicker
                      value={lighting?.outerColor ?? DEFAULT_COLOR}
                      disabled={isCanvasMode}
                      onPreview={(hex: string) => {
                        if (!lighting) return;
                        setLighting({ ...lighting, outerColor: hex });
                      }}
                      onCommit={(hex: string) => {
                        if (!lighting) return;
                        setLighting({ ...lighting, outerColor: hex });
                        void commitLighting({ outerColor: hex });
                      }}
                    />
                  </div>
                </div>
              </div>
            )}
          </SettingsSection>
        )}
      </TabScroller>
    </div>
  );
}
