import { Fragment, memo, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import type { PerfOverlayCatalogEntry, PerfOverlayCorner, PerfOverlayGraphSize, PerfOverlayLook } from '../../../api/perfOverlay';
import { useTranslation } from '../../../lib/i18n';
import { groupTagKey, hexToRgba } from './perfOverlayMetrics';
import {
  buildStackedLines, buildStripCells, PREVIEW_TRACE, STRIP_VRAM_SEGMENT, stripSegment, tracePoints, usesSubLabels,
  type PreviewCell, type PreviewLine,
} from './perfOverlayPreviewModel';
import styles from './PerfOverlayPreview.module.scss';

/** The overlay's threshold color: a value past its warning level. */
const WARNING_COLOR = '#FF453A';

/** Graph box in em, so it scales with the overlay; the width matches a bar track. */
const GRAPH_HEIGHT_EM: Record<PerfOverlayGraphSize, number> = { small: 1, medium: 1.6, large: 2.4 };
const GRAPH_WIDTH_EM = 10.4;
const STRIP_GRAPH_WIDTH_EM = 4.2;
const TRACE_UNITS = 100;

interface OverlayProps {
  look: PerfOverlayLook;
  catalog: readonly PerfOverlayCatalogEntry[];
  /** The overlay's size slider, as a multiplier on the base type size. */
  scale?: number;
}

/** The overlay itself at its natural size: a web mock of the native one, drawn from the same configuration with made-up readings. */
export const PerfOverlayView = memo(function PerfOverlayView({ look, catalog, scale = 1 }: OverlayProps) {
  const { t } = useTranslation();
  const strip = look.layout === 'strip';
  const subLabeled = !strip && usesSubLabels(look.items);

  const overlayStyle = {
    '--pv-label': look.labelColor,
    '--pv-value': look.valueColor,
    '--pv-scale': scale,
    ...(look.plate ? { background: hexToRgba(look.plateColor, look.plateOpacity) } : {}),
  } as CSSProperties;

  const tag = (group: string) => {
    const key = groupTagKey(group);
    return key ? t(key) : group;
  };

  const cellColor = (c: PreviewCell): string => (look.thresholdColors && c.hot ? WARNING_COLOR : (c.color ?? look.valueColor));

  const renderGraph = (c: PreviewCell) => {
    const h = GRAPH_HEIGHT_EM[look.graphSize];
    const w = strip ? STRIP_GRAPH_WIDTH_EM : GRAPH_WIDTH_EM;
    const gh = strip ? h * 0.6 : h;
    const vbH = TRACE_UNITS * gh / w;
    return (
      <svg
        className={styles.graph}
        style={{ width: `${w}em`, height: `${gh}em` }}
        viewBox={`0 0 ${TRACE_UNITS} ${vbH}`}
        preserveAspectRatio="none"
        aria-hidden
      >
        <line className={styles.baseline} x1="0" x2={TRACE_UNITS} y1={vbH - 0.5} y2={vbH - 0.5} />
        <polyline
          points={tracePoints(PREVIEW_TRACE, TRACE_UNITS, vbH - 2)}
          fill="none"
          stroke={cellColor(c)}
          strokeWidth={1.4}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    );
  };

  const renderReading = (c: PreviewCell) => (
    <span className={styles.cell}>
      {c.prefix && <span className={styles.prefix}>{c.prefix}</span>}
      <span className={styles.value} style={{ color: cellColor(c) }}>{c.value}</span>
      {c.unit && <sup className={styles.unit} style={{ color: cellColor(c) }}>{c.unit}</sup>}
    </span>
  );

  const renderBar = (c: PreviewCell) => {
    if (c.id === 'cpu.cores') {
      return (
        <span className={styles.cores} aria-hidden>
          {c.cores.map((f, i) => <i key={i}><b style={{ height: `${Math.round(f * 100)}%`, background: cellColor(c) }} /></i>)}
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
          <span className={styles.numbers} data-align={subLabeled ? 'start' : 'end'}>
            {line.cells.map(c => <span key={c.id} className={styles.slot}>{renderReading(c)}</span>)}
          </span>
        )}
        {line.kind === 'time' && renderReading(cell)}
        {(line.kind === 'bar' || line.kind === 'graph') && (
          <span className={styles.cells} data-bare={line.subLabel ? undefined : 'true'}>
            {line.subLabel && <span className={styles.sub}>{line.subLabel}</span>}
            {line.kind === 'graph' ? renderGraph(cell) : renderBar(cell)}
            {cell.id !== 'cpu.cores' && renderReading(cell)}
          </span>
        )}
      </div>
    );
  };

  const renderStripCell = (c: PreviewCell) => {
    if (c.mode === 'graph') return <>{renderGraph(c)}{renderReading(c)}</>;
    if (c.id === 'cpu.cores') return renderBar(c);
    if (c.mode === 'bar') return <>{renderBar(c)}{renderReading(c)}</>;
    return renderReading(c);
  };

  const body = strip ? (
    <div className={styles.strip}>
      {buildStripCells(look.items, catalog).map((c, i, all) => {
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

  return (
    <div className={styles.overlay} data-outline={look.outline ? 'true' : 'false'} data-plate={look.plate ? 'true' : 'false'} style={overlayStyle}>
      {body}
    </div>
  );
});

const PAD_PX = 8;

/**
 * Draws its child at natural size in a corner (or the middle) of a box and shrinks it, never grows it, until it fits whole.
 * The box owns its height; a child taller than the box is scaled down, not clipped.
 */
export function FitInBox({ corner, middle = false, className, children }: { corner: PerfOverlayCorner; middle?: boolean; className?: string; children: ReactNode }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(1);

  useLayoutEffect(() => {
    const box = boxRef.current;
    const content = contentRef.current;
    if (!box || !content) return;
    const measure = () => {
      const w = content.offsetWidth;
      const h = content.offsetHeight;
      if (w === 0 || h === 0) return;
      const next = Math.min(1, (box.clientWidth - 2 * PAD_PX) / w, (box.clientHeight - 2 * PAD_PX) / h);
      setFit(prev => (Math.abs(prev - next) < 0.001 ? prev : next));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    ro.observe(content);
    return () => ro.disconnect();
  });

  const centered = corner.endsWith('center');
  const vertical = corner.startsWith('top') ? 'top' : 'bottom';
  const horizontal = corner.endsWith('left') ? 'left' : corner.endsWith('right') ? 'right' : 'center';
  const style: CSSProperties = middle ? {
    top: '50%',
    left: '50%',
    transformOrigin: 'center',
    transform: `translate(-50%, -50%) scale(${fit})`,
  } : {
    [vertical]: PAD_PX,
    ...(centered ? { left: '50%' } : { [horizontal]: PAD_PX }),
    transformOrigin: `${vertical} ${horizontal}`,
    transform: `${centered ? 'translateX(-50%) ' : ''}scale(${fit})`,
  };
  return (
    <div ref={boxRef} className={className}>
      <div ref={contentRef} className={styles.fitContent} style={style}>{children}</div>
    </div>
  );
}

interface PreviewProps {
  look: PerfOverlayLook;
  catalog: readonly PerfOverlayCatalogEntry[];
  /** `screen` is the big preview on a mock display at the chosen corner; `card` is a preset card thumbnail. */
  variant: 'screen' | 'card';
  corner?: PerfOverlayCorner;
  scalePercent?: number;
}

/** The overlay at a readable size, anchored to a corner of a box and scaled down to fit it. Offsets are not shown here. */
export const PerfOverlayPreview = memo(function PerfOverlayPreview({ look, catalog, variant, corner = 'top-left', scalePercent = 100 }: PreviewProps) {
  const { t } = useTranslation();
  const view = <PerfOverlayView look={look} catalog={catalog} scale={variant === 'screen' ? scalePercent / 100 : 1} />;
  if (variant === 'card') {
    return <div className={styles.card} aria-hidden><FitInBox corner="top-left" middle className={styles.cardBox}>{view}</FitInBox></div>;
  }
  return (
    <div className={styles.screen} role="img" aria-label={t('settings.perfOverlay.preview.label')} data-corner={corner}>
      <FitInBox corner={corner} className={styles.screenBox}>{view}</FitInBox>
    </div>
  );
});
