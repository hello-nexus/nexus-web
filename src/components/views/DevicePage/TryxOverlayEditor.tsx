import { ChipGroup } from '../../common/ChipGroup/ChipGroup';
import { HsvPicker } from '../../common/HsvPicker/HsvPicker';
import { Select } from '../../common/Select/Select';
import { SettingRow, SettingSelect, SettingSlider, SettingToggle } from '../../common/SettingRow/SettingRow';
import { Toggle } from '../../common/Toggle/Toggle';
import { useUnitPrefs } from '../../../hooks/useUiSettings';
import { useTranslation } from '../../../lib/i18n';
import { localizeNumbers } from '../../../lib/units';
import {
  OVERLAY_ITEM_SLOTS,
  applyDockedOverlayLayout,
  tryxSensorOptionsForGroup,
  TRYX_FONTS,
  TRYX_FONT_LABEL_KEYS,
  TRYX_OVERLAY_ALIGNS,
  TRYX_OVERLAY_ALIGN_LABEL_KEYS,
  TRYX_SENSOR_GROUP_DISPLAY_ORDER,
  TRYX_SENSOR_GROUP_LABEL_KEYS,
  type TryxOverlayAlign,
  type TryxOverlayValue,
  type TryxSensorGroup,
  type TryxSensorsByGroup,
} from './tryxOverlayUtils';
import styles from './TryxDevicePage.module.scss';

/**
 * The overlay editor rows (stats with category and sensor, Align, Docked, Font, Size, Color),
 * shared by Full Screen and each split area: a controlled value in, the whole next value out.
 * The caller owns the surrounding section and where the value is stored and sent.
 */
export function TryxOverlayEditor({ value, onChange, sensorsByGroup }: {
  value: TryxOverlayValue;
  onChange: (next: TryxOverlayValue) => void;
  sensorsByGroup: TryxSensorsByGroup;
}) {
  const { t } = useTranslation();
  const { numberFormat } = useUnitPrefs();
  const { items, align, docked } = value;

  // A group with no sensors currently reporting (no GPU, storage/network not
  // wired yet, ...) is disabled rather than selectable-but-empty.
  const deviceGroupOptions = TRYX_SENSOR_GROUP_DISPLAY_ORDER.map(group => ({
    value: group,
    label: t(TRYX_SENSOR_GROUP_LABEL_KEYS[group]),
    disabled: tryxSensorOptionsForGroup(group, sensorsByGroup).length === 0,
  }));
  const alignOptions = TRYX_OVERLAY_ALIGNS.map(a => ({ key: a, label: t(TRYX_OVERLAY_ALIGN_LABEL_KEYS[a]) }));
  const fontOptions = TRYX_FONTS.map(font => ({ value: font, label: t(TRYX_FONT_LABEL_KEYS[font]) }));

  const setItems = (nextItems: TryxOverlayValue['items']) => onChange({ ...value, items: nextItems });

  const handleEnabled = (i: number, enabled: boolean) => {
    let toggled = items.map((it, idx) => (idx === i ? { ...it, enabled } : it));
    // A slot enabled for the first time has no sensor picked yet (sensorId
    // ''); seed it from its current device's first sensor so an unconfigured
    // stat never reaches the service with a blank sensorId.
    if (enabled && !toggled[i].sensorId) {
      const first = tryxSensorOptionsForGroup(toggled[i].device, sensorsByGroup)[0];
      if (first) {
        toggled = toggled.map((it, idx) => (idx === i
          ? { ...it, sensorId: first.value, label: first.prefixedLabel, sensorType: first.type }
          : it));
      }
    }
    setItems(docked ? applyDockedOverlayLayout(toggled, align) : toggled);
  };

  const handleDevice = (i: number, device: TryxSensorGroup) => {
    const first = tryxSensorOptionsForGroup(device, sensorsByGroup)[0];
    // No sensor available for the target group (also disabled in the
    // dropdown): keep the current pick rather than switching to a
    // device/sensor pair the service can't render.
    if (!first) return;
    setItems(items.map((it, idx) => (idx === i
      ? { ...it, device, sensorId: first.value, label: first.prefixedLabel, sensorType: first.type }
      : it)));
  };

  const handleSensor = (i: number, sensorId: string) => {
    const options = tryxSensorOptionsForGroup(items[i].device, sensorsByGroup);
    const picked = options.find(o => o.value === sensorId);
    setItems(items.map((it, idx) => (idx === i
      ? { ...it, sensorId, label: picked?.prefixedLabel ?? it.label, sensorType: picked?.type ?? it.sensorType }
      : it)));
  };

  const handleAlign = (nextAlign: TryxOverlayAlign) => {
    onChange({ ...value, align: nextAlign, items: docked ? applyDockedOverlayLayout(items, nextAlign) : items });
  };

  const handleDocked = (nextDocked: boolean) => {
    onChange({ ...value, docked: nextDocked, items: nextDocked ? applyDockedOverlayLayout(items, align) : items });
  };

  return (
    <>
      {OVERLAY_ITEM_SLOTS.map(i => (
        <div key={i} className={styles.overlayRow}>
          <Toggle
            checked={items[i].enabled}
            onChange={enabled => handleEnabled(i, enabled)}
            ariaLabel={t('devices.tryx.overlayLineAria', { n: i + 1 })}
          />
          <Select
            className={styles.overlayDeviceSelect}
            value={items[i].device}
            options={deviceGroupOptions}
            disabled={!items[i].enabled}
            onChange={device => handleDevice(i, device as TryxSensorGroup)}
            ariaLabel={t('devices.tryx.overlayDeviceAria', { n: i + 1 })}
          />
          <Select
            className={styles.overlaySelect}
            value={items[i].sensorId}
            options={tryxSensorOptionsForGroup(items[i].device, sensorsByGroup, t)
              .map(o => ({ value: o.value, label: o.optionLabel }))}
            disabled={!items[i].enabled}
            onChange={sensorId => handleSensor(i, sensorId)}
            ariaLabel={t('devices.tryx.overlaySensorAria', { n: i + 1 })}
          />
        </div>
      ))}
      <SettingRow label={t('devices.tryx.align')}>
        <ChipGroup
          ariaLabel={t('devices.tryx.align')}
          activeKey={align}
          onChange={a => handleAlign(a as TryxOverlayAlign)}
          options={alignOptions}
        />
      </SettingRow>
      <SettingToggle
        label={t('devices.tryx.docked')}
        description={t('devices.tryx.dockedHint')}
        checked={docked}
        onChange={handleDocked}
      />
      <SettingSelect
        label={t('devices.tryx.font')}
        value={value.font}
        options={fontOptions}
        onChange={font => onChange({ ...value, font })}
      />
      <SettingSlider
        editable
        trackFill
        label={t('devices.tryx.size')}
        value={value.size}
        min={50}
        max={150}
        step={1}
        formatValue={v => localizeNumbers(`${v}%`, numberFormat)}
        ariaLabel={t('devices.tryx.size')}
        onChange={v => onChange({ ...value, size: Math.round(v) })}
        onCommit={v => onChange({ ...value, size: Math.round(v) })}
      />
      <SettingRow label={t('devices.tryx.color')} align="start">
        <div className={styles.colorPicker}>
          <HsvPicker
            value={value.color}
            onPreview={color => onChange({ ...value, color })}
            onCommit={color => onChange({ ...value, color })}
          />
        </div>
      </SettingRow>
    </>
  );
}
