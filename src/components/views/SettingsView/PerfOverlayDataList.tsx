import { useRef, useState, type ReactNode } from 'react';
import { ChevronDown, GripVertical, Plus, Trash2 } from 'lucide-react';
import {
  PERF_OVERLAY_ITEM_CAP, PERF_OVERLAY_LABEL_MAX,
  type PerfOverlayItem, type PerfOverlayPatch, type PerfOverlayShow, type PerfOverlaySources, type PerfOverlayState,
} from '../../../api/perfOverlay';
import { Button } from '../../common/Button/Button';
import { ChipGroup } from '../../common/ChipGroup/ChipGroup';
import { SensorPicker, type SensorPickerSource } from '../../../panel/widgets/monitoring/picker/SensorPicker';
import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { SortableList, type SortableRowArgs } from '../../common/SortableList/SortableList';
import { TextInput } from '../../common/TextInput/TextInput';
import { useTranslation } from '../../../lib/i18n';
import {
  allMetricSources, allowedModes, clampLabel, defaultMetricLabel, defaultSensorLabel, findSensor, itemLabelKey, modeLabelKey, newItemId, removeItem, sensorOf,
  reorderItems, sourceMissing, updateItem,
} from './perfOverlayMetrics';
import { itemColorDraftKey, type PerfOverlayDrafts } from './perfOverlayDrafts';
import { overlayPickerSource, parseMetricValue, pickerStateFor, QUICK_CATEGORY, sensorOptionLabel } from './perfOverlaySensorMap';
import { PerfOverlayColorButton } from './PerfOverlayColorButton';
import styles from './PerfOverlayModal.module.scss';

interface DataListProps {
  state: PerfOverlayState;
  sources: PerfOverlaySources | null;
  store: PerfOverlayDrafts;
  disabled: boolean;
  send: (patch: PerfOverlayPatch) => void;
  /** The Reset to defaults button, drawn at the end of the footer. */
  reset: ReactNode;
}

/**
 * The shown items as a drag-sortable list of calm one-liners. Clicking a row opens its options under it, one row at a
 * time. "Add" appends a row already open on its picker; it only becomes an item once a source is picked.
 */
export function PerfOverlayDataList({ state, sources, store, disabled, send, reset }: DataListProps) {
  const { t } = useTranslation();
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [addCategory, setAddCategory] = useState<string>(QUICK_CATEGORY);
  const addRef = useRef<HTMLDivElement>(null);
  const items = state.items;

  // The web's own translation of a metric where it has one, else the name the service gave it.
  const metricName = (id: string, serviceName?: string) => {
    const key = itemLabelKey(id);
    return key ? t(key) : (serviceName ?? id);
  };
  const sourceName = (item: PerfOverlayItem): string => {
    const sensor = sensorOf(item);
    if (sensor !== null) return sensorOptionLabel(sources, sensor, t) ?? (sources ? findSensor(sources, sensor)?.sensor.name : undefined) ?? sensor;
    const metric = sources ? allMetricSources(sources).find(m => m.metric === item.metric) : undefined;
    return metricName(item.metric ?? '', metric?.name);
  };
  const pickerSource = overlayPickerSource(sources, metricName, t);

  // A sensor pick keeps the row's metric stored but unread (the service reads only the sensor); a Quick pick clears the sensor.
  const applySource = (item: PerfOverlayItem, value: string) => {
    const metric = parseMetricValue(value);
    if (metric === null && !(sources && findSensor(sources, value))) return;
    const next: PerfOverlayItem = metric !== null ? { ...item, metric, sensor: null } : { ...item, sensor: value };
    const modes = allowedModes(next, sources);
    send({ items: updateItemFull(items, next, modes.includes(next.show) ? next.show : (modes[0] ?? 'number')) });
  };

  const addItem = (choice: { metric: string } | { sensor: string }) => {
    let label = '';
    let show: PerfOverlayShow = 'number';
    if ('metric' in choice) {
      const metric = sources ? allMetricSources(sources).find(m => m.metric === choice.metric) : undefined;
      if (metric) { label = defaultMetricLabel(metric); show = metric.modes[0] ?? 'number'; }
    } else {
      const found = sources ? findSensor(sources, choice.sensor) : null;
      if (found) { label = defaultSensorLabel(found.hardware); show = found.sensor.modes[0] ?? 'number'; }
    }
    if (!label) return;
    const id = newItemId(items.map(i => i.id));
    const item: PerfOverlayItem = { id, label, color: null, show, ...choice };
    send({ items: [...items, item] });
    setAdding(false);
    setOpenId(id);
  };

  const startAdd = () => {
    setOpenId(null);
    setAdding(true);
    // The picker is a button once drawn; focus it on the next frame.
    requestAnimationFrame(() => addRef.current?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true }));
  };

  const renderRow = (id: string, args: SortableRowArgs) => {
    const item = items.find(i => i.id === id);
    if (!item) return null;
    const open = openId === id;
    const missing = sourceMissing(item, sources);
    const modes = allowedModes(item, sources);
    return (
      <div
        ref={args.ref}
        style={args.style}
        className={`${styles.itemRow} ${args.isDragging ? args.placeholderClassName : ''}`}
        data-unavailable={missing ? 'true' : undefined}
        data-open={open ? 'true' : undefined}
        role="listitem"
      >
        <div className={styles.rowLine}>
          <button
            type="button"
            className={styles.handle}
            aria-label={t('settings.perfOverlay.item.reorder', { name: item.label })}
            disabled={disabled}
            {...(args.attributes as Record<string, unknown>)}
            {...(args.listeners ?? {})}
          >
            <GripVertical size={16} aria-hidden />
          </button>
          <button
            type="button"
            className={styles.rowMain}
            aria-expanded={open}
            disabled={disabled}
            onClick={() => setOpenId(open ? null : id)}
          >
            <span className={styles.rowLabel}>{item.label}</span>
            <span className={styles.rowSource}>{sourceName(item)}</span>
            <span className={styles.rowMode}>{t(modeLabelKey(item.show))}</span>
            <span className={styles.rowDot} style={{ background: item.color ?? state.valueColor }} aria-hidden />
            <ChevronDown size={14} className={styles.rowChevron} aria-hidden />
          </button>
        </div>
        {open && (
          <ItemEditor
            item={item}
            modes={modes}
            missing={missing}
            sources={sources}
            pickerSource={pickerSource}
            store={store}
            valueColor={state.valueColor}
            disabled={disabled}
            onLabel={label => send({ items: updateItem(items, id, { label }) })}
            onSource={value => applySource(item, value)}
            onMode={show => send({ items: updateItem(items, id, { show }) })}
            onColor={color => send({ items: updateItem(items, id, { color }) })}
            onRemove={() => { setOpenId(null); send({ items: removeItem(items, id) }); }}
          />
        )}
      </div>
    );
  };

  const footer = (
    <div className={styles.containerFooter}>
      <Button
        type="button" tone="neutral" size="sm" icon={<Plus size={14} />}
        disabled={disabled || adding || items.length >= PERF_OVERLAY_ITEM_CAP || !sources}
        onClick={startAdd}
      >
        {t('settings.perfOverlay.data.add')}
      </Button>
      {reset}
    </div>
  );

  return (
    <SettingsSection title={t('settings.perfOverlay.tab.data')} footer={footer}>
      {items.length === 0 && !adding && <p className={styles.hint}>{t('settings.perfOverlay.data.emptyList')}</p>}
      <SortableList
        ids={items.map(i => i.id)}
        ariaLabel={t('settings.perfOverlay.tab.data')}
        onReorder={order => send({ items: reorderItems(items, order) })}
        renderRow={renderRow}
        opaqueOverlay
      />
      {adding && (
        <div className={styles.itemRow} data-open="true" role="listitem">
          <div className={styles.editor}>
            <div className={styles.editRow}>
              <span className={styles.editName}>{t('settings.perfOverlay.data.sensor')}</span>
              <div ref={addRef} className={styles.editControl}>
                <SensorPicker
                  source={pickerSource}
                  category={addCategory}
                  sensor=""
                  placeholder={t('settings.perfOverlay.data.pickSensor')}
                  onChange={selection => {
                    // A category change only moves the picker; a choice makes the item.
                    if (selection.category !== addCategory) { setAddCategory(selection.category); return; }
                    const metric = parseMetricValue(selection.sensor);
                    if (metric !== null) addItem({ metric });
                    else if (sources && findSensor(sources, selection.sensor)) addItem({ sensor: selection.sensor });
                  }}
                />
              </div>
            </div>
            <div className={styles.editActions}>
              <Button type="button" tone="ghost" size="sm" icon={<Trash2 size={14} />} onClick={() => setAdding(false)}>
                {t('settings.perfOverlay.data.remove')}
              </Button>
            </div>
          </div>
        </div>
      )}
    </SettingsSection>
  );
}

/** The item with its mode set in one step, for a source change that may disallow the old mode. */
function updateItemFull(items: readonly PerfOverlayItem[], next: PerfOverlayItem, show: PerfOverlayShow): PerfOverlayItem[] {
  return items.map(i => (i.id === next.id ? { ...next, show } : i));
}

interface EditorProps {
  item: PerfOverlayItem;
  modes: PerfOverlayShow[];
  missing: boolean;
  sources: PerfOverlaySources | null;
  pickerSource: SensorPickerSource;
  store: PerfOverlayDrafts;
  valueColor: string;
  disabled: boolean;
  onLabel: (label: string) => void;
  /** A picker value: a sensor id, or a Quick metric's value. */
  onSource: (value: string) => void;
  onMode: (show: PerfOverlayShow) => void;
  onColor: (color: string | null) => void;
  onRemove: () => void;
}

function ItemEditor({ item, modes, missing, sources, pickerSource, store, valueColor, disabled, onLabel, onSource, onMode, onColor, onRemove }: EditorProps) {
  const { t } = useTranslation();
  // Bumped when a typed label is refused, so the field shows the saved one again.
  const [revision, setRevision] = useState(0);
  const picker = pickerStateFor(item, sources);
  const commitLabel = (typed: string) => {
    const label = clampLabel(typed);
    if (label === '') { setRevision(r => r + 1); return; }
    if (label !== item.label) onLabel(label);
  };
  return (
    <div className={styles.editor}>
      {missing && <p className={styles.reason}>{t('settings.perfOverlay.item.unavailable')}</p>}
      <div className={styles.editRow}>
        <span className={styles.editName}>{t('settings.perfOverlay.data.label')}</span>
        <div className={styles.editControl}>
          <TextInput
            key={`${item.label}-${revision}`}
            value={item.label}
            maxLength={PERF_OVERLAY_LABEL_MAX}
            size="sm"
            disabled={disabled}
            ariaLabel={t('settings.perfOverlay.data.label')}
            onSubmit={commitLabel}
            onBlur={commitLabel}
          />
        </div>
      </div>
      <div className={styles.editRow}>
        <span className={styles.editName}>{t('settings.perfOverlay.data.sensor')}</span>
        <div className={styles.editControl}>
          <SensorPicker
            source={pickerSource}
            category={picker.category}
            sensor={picker.sensor}
            disabled={disabled || !sources}
            onChange={selection => onSource(selection.sensor)}
          />
        </div>
      </div>
      <div className={styles.editRow}>
        <span className={styles.editName}>{t('settings.perfOverlay.data.displayAs')}</span>
        <div className={styles.editControl}>
          <ChipGroup
            ariaLabel={t('settings.perfOverlay.data.displayAs')}
            options={modes.map(m => ({ key: m, label: t(modeLabelKey(m)), disabled }))}
            activeKey={item.show}
            onChange={key => onMode(key as PerfOverlayShow)}
          />
        </div>
      </div>
      <div className={styles.editRow}>
        <span className={styles.editName}>{t('settings.perfOverlay.data.color')}</span>
        <div className={styles.editControl}>
          <PerfOverlayColorButton
            store={store}
            draftKey={itemColorDraftKey(item.id)}
            value={item.color ?? valueColor}
            ariaLabel={t('settings.perfOverlay.item.colorFor', { name: item.label })}
            onCommit={hex => onColor(hex)}
            onReset={item.color ? () => onColor(null) : undefined}
            disabled={disabled}
          />
        </div>
      </div>
      <div className={styles.editActions}>
        <Button type="button" tone="ghost" size="sm" icon={<Trash2 size={14} />} disabled={disabled} onClick={onRemove}>
          {t('settings.perfOverlay.data.remove')}
        </Button>
      </div>
    </div>
  );
}
