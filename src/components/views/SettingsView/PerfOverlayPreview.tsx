import { Fragment, memo } from 'react';
import type { CSSProperties } from 'react';
import type { PerfOverlayCatalogEntry, PerfOverlayCorner, PerfOverlayGraphSize, PerfOverlayLook } from '../../../api/perfOverlay';
import { useTranslation } from '../../../lib/i18n';
import { groupTagKey, hexToRgba } from './perfOverlayMetrics';
import {
  buildStackedLines, buildStripCells, PREVIEW_TRACE, STRIP_VRAM_SEGMENT, stripSegment, tracePoints, type PreviewCell, type PreviewLine,
} from './perfOverlayPreviewModel';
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
  /** Distances in screen pixels inward from the anchored edges. */
  offsetX?: number;
  offsetY?: number;
}

/** The mock display is a fraction of a real one, so offsets shrink by about the same. */
const OFFSET_FACTOR = 0.3;
/** The gap the overlay keeps from the mock display's edge at no offset. */
const EDGE_PX = 12;

function anchorMargins(corner: PerfOverlayCorner, offsetX: number, offsetY: number): CSSProperties {
  const margins: CSSProperties = {};
  const y = EDGE_PX + offsetY * OFFSET_FACTOR;
  const x = EDGE_PX + offsetX * OFFSET_FACTOR;
  if (corner.startsWith('top')) margins.marginTop = y; else margins.marginBottom = y;
  if (corner.endsWith('left')) margins.marginLeft = x;
  else if (corner.endsWith('right')) margins.marginRight = x;
  return margins;
}

/** A lightweight web mock of the native overlay, drawn from the same configuration with made-up readings. */
export const PerfOverlayPreview = memo(function PerfOverlayPreview({
  look, catalog, variant, corner = 'top-left', scalePercent = 100, offsetX = 0, offsetY = 0,
}: PreviewProps) {
  const { t } = useTranslation();
  const strip = look.layout === 'strip';

  const overlayStyle = {
    '--pv-label': look.labelColor,
    '--pv-value': look.valueColor,
    ...(look.plate ? { background: hexToRgba(look.plateColor, look.plateOpacity) } : {}),
    ...(variant === 'screen' ? { '--pv-scale': scalePercent / 100, ...anchorMargins(corner, offsetX, offsetY) } : {}),
  } as CSSProperties;

  const tag = (group: string) => {
    const key = groupTagKey(group);
    return key ? t(key) : group;
  };

  const cellColor = (c: PreviewCell): string => (look.thresholdColors && c.hot ? WARNING_COLOR : (c.color ?? look.valueColor));

  const renderGraph = (c: PreviewCell) => {
    const h = GRAPH_HEIGHT[look.graphSize];
    return (
      <svg className={styles.graph} width={GRAPH_WIDTH} height={h} viewBox={`0 0 ${GRAPH_WIDTH} ${h}`} aria-hidden>
        <polyline points={tracePoints(PREVIEW_TRACE, GRAPH_WIDTH, h)} fill="none" stroke={cellColor(c)} strokeWidth={1.4} />
      </svg>
    );
  };

  const renderReading = (c: PreviewCell) => (
    <span className={styles.cell}>
      <span className={styles.value} style={{ color: cellColor(c) }}>{c.value}</span>
      {c.unit && <sup className={styles.unit}>{c.unit}</sup>}
    </span>
  );

  const renderBar = (c: PreviewCell) => {
    if (c.id === 'cpu.cores') {
      return (
        <span className={styles.cores} aria-hidden>
          {c.cores.map((f, i) => <i key={i} style={{ height: `${Math.round(f * 100)}%`, background: cellColor(c) }} />)}
        </span>
      );
    }
    return (
      <span className={styles.bar} aria-hidden><i style={{ width: `${Math.round(c.fraction * 100)}%`, background: cellColor(c) }} /></span>
    );
  };

  const renderLine = (line: PreviewLine, i: number) => {
    const cell = line.cells[0]!;
    return (
      <div key={i} className={styles.row}>
        <span className={styles.tag}>{line.labeled ? tag(line.group) : ''}</span>
        {line.kind === 'numbers' && (
          <span className={styles.numbers}>{line.cells.map(c => <span key={c.id} className={styles.slot}>{renderReading(c)}</span>)}</span>
        )}
        {line.kind === 'time' && renderReading(cell)}
        {(line.kind === 'bar' || line.kind === 'graph') && (
          <span className={styles.cells}>
            <span className={styles.sub}>{line.subLabel}</span>
            {line.kind === 'graph' ? renderGraph(cell) : renderBar(cell)}
            {cell.id !== 'cpu.cores' && renderReading(cell)}
          </span>
        )}
      </div>
    );
  };

  const renderStripCell = (c: PreviewCell) => {
    if (c.mode === 'graph') return renderGraph(c);
    if (c.id === 'cpu.cores') return renderBar(c);
    return (
      <>
        {renderReading(c)}
        {c.mode === 'bar' && renderBar(c)}
      </>
    );
  };

  const stripCells = strip ? buildStripCells(look.items, catalog) : [];
  const body = strip ? (
    <div className={styles.strip}>
      {stripCells.map((c, i, all) => {
        const segment = stripSegment(c);
        const startsSegment = i === 0 || stripSegment(all[i - 1]!) !== segment;
        return (
          <Fragment key={c.id}>
            {startsSegment && i > 0 && <span className={styles.sep} aria-hidden />}
            {startsSegment && <span className={styles.tag}>{segment === STRIP_VRAM_SEGMENT ? c.id.split('.')[1]!.toUpperCase() : tag(c.group)}</span>}
            {renderStripCell(c)}
          </Fragment>
        );
      })}
    </div>
  ) : (
    buildStackedLines(look.items, catalog).map(renderLine)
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
});
