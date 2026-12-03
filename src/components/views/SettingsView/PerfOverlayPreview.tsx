import { Fragment } from 'react';
import type { CSSProperties } from 'react';
import type { PerfOverlayCatalogEntry, PerfOverlayCorner, PerfOverlayGraphSize, PerfOverlayLook } from '../../../api/perfOverlay';
import { useTranslation } from '../../../lib/i18n';
import { groupTagKey, hexToRgba } from './perfOverlayMetrics';
import { buildPreviewRows, PREVIEW_TRACE, tracePoints, type PreviewCell } from './perfOverlayPreviewModel';
import styles from './PerfOverlayPreview.module.scss';

/** The overlay's threshold color: a value past its warning level. */
const WARNING_COLOR = '#FF453A';

const GRAPH_HEIGHT: Record<PerfOverlayGraphSize, number> = { small: 12, medium: 18, large: 28 };
const GRAPH_WIDTH = 60;

interface PreviewProps {
  look: PerfOverlayLook;
  catalog: readonly PerfOverlayCatalogEntry[];
  /** `screen` draws the overlay on a mock display at its anchor; `card` is the thumbnail on a preset card. */
  variant: 'screen' | 'card';
  corner?: PerfOverlayCorner;
  scalePercent?: number;
}

/** A lightweight web mock of the native overlay, drawn from the same configuration with made-up readings. */
export function PerfOverlayPreview({ look, catalog, variant, corner = 'top-left', scalePercent = 100 }: PreviewProps) {
  const { t } = useTranslation();
  const rows = buildPreviewRows(look.items, catalog, look.layout);
  const strip = look.layout === 'strip';

  const overlayStyle = {
    '--pv-label': look.labelColor,
    '--pv-value': look.valueColor,
    ...(look.plate ? { background: hexToRgba(look.plateColor, look.plateOpacity) } : {}),
    ...(variant === 'screen' ? { fontSize: `${(13 * scalePercent) / 100}px` } : {}),
  } as CSSProperties;

  const tag = (group: string) => {
    const key = groupTagKey(group);
    return key ? t(key) : group;
  };

  const cellColor = (c: PreviewCell): string => (look.thresholdColors && c.hot ? WARNING_COLOR : (c.color ?? look.valueColor));

  const renderCell = (c: PreviewCell) => {
    const color = cellColor(c);
    if (c.mode === 'graph') {
      const h = GRAPH_HEIGHT[look.graphSize];
      return (
        <svg key={c.id} className={styles.graph} width={GRAPH_WIDTH} height={h} viewBox={`0 0 ${GRAPH_WIDTH} ${h}`} aria-hidden>
          <polyline points={tracePoints(PREVIEW_TRACE, GRAPH_WIDTH, h)} fill="none" stroke={color} strokeWidth={1.4} />
        </svg>
      );
    }
    if (c.id === 'cpu.cores') {
      return (
        <span key={c.id} className={styles.cores} aria-hidden>
          {c.cores.map((f, i) => <i key={i} style={{ height: `${Math.round(f * 100)}%`, background: color }} />)}
        </span>
      );
    }
    return (
      <span key={c.id} className={styles.cell}>
        <span className={styles.value} style={{ color }}>{c.value}</span>
        {c.unit && <sup className={styles.unit}>{c.unit}</sup>}
        {c.mode === 'bar' && (
          <span className={styles.bar} aria-hidden><i style={{ width: `${Math.round(c.fraction * 100)}%`, background: color }} /></span>
        )}
      </span>
    );
  };

  const body = strip ? (
    <div className={styles.strip}>
      {rows[0]?.cells.map((c, i, all) => {
        const startsGroup = i === 0 || all[i - 1]!.group !== c.group;
        return (
          <Fragment key={c.id}>
            {startsGroup && i > 0 && <span className={styles.sep} aria-hidden />}
            {startsGroup && <span className={styles.tag}>{tag(c.group)}</span>}
            {renderCell(c)}
          </Fragment>
        );
      })}
    </div>
  ) : (
    rows.map((row, i) => (
      <div key={i} className={styles.row}>
        <span className={styles.tag}>{tag(row.group)}</span>
        <span className={styles.cells}>{row.cells.map(renderCell)}</span>
      </div>
    ))
  );

  const overlay = (
    <div className={styles.overlay} data-outline={look.outline ? 'true' : 'false'} data-plate={look.plate ? 'true' : 'false'} style={overlayStyle}>
      {body}
    </div>
  );

  if (variant === 'card') {
    return <div className={styles.card} aria-hidden>{overlay}</div>;
  }
  return (
    <div className={styles.screen} data-corner={corner} role="img" aria-label={t('settings.perfOverlay.preview.label')}>
      {overlay}
    </div>
  );
}
