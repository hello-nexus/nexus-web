import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useTranslation } from '../../../lib/i18n';
import type { WidgetProps } from '../types';
import { dragEye, readArcWindowConfig, zoomEye, type ArcWindowConfig } from './arcWindowConfig';
import { createArcWindowRenderer, type ArcWindowRenderer } from './arcWindowRenderer';
import { ARC_DIAGONAL_IN, displaySize, type WindowParams } from './curvedWindow';
import { DEV_TOOLS } from '../../../lib/devTools';
import { followTarget, POSE_STALE_MS, type PoseSample } from './phonePose';
import { connectPoseStream } from './poseTransport';
import { createArcScene } from './scenes';
import styles from './ArcWindowWidget.module.scss';

// A wheel burst persists once, after it settles.
const WHEEL_PERSIST_MS = 300;

type Pov = Pick<ArcWindowConfig, 'povX' | 'povY' | 'povDist'>;

export function ArcWindowWidget({ widget, onUpdate, editorPreview }: WidgetProps) {
  const { t } = useTranslation();
  const config = useMemo(() => readArcWindowConfig(widget.config), [widget.config]);
  const tileRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<ArcWindowRenderer | null>(null);
  const [failed, setFailed] = useState(false);
  const [dragging, setDragging] = useState(false);
  const aspectRef = useRef(1);
  // The eye as the user is moving it; the saved config catches up when the gesture ends.
  const povRef = useRef<Pov>({ povX: config.povX, povY: config.povY, povDist: config.povDist });
  const configRef = useRef(config);
  configRef.current = config;
  // A fresh onUpdate arrives with every render; the gesture handlers read the latest.
  const onUpdateRef = useRef(onUpdate);
  onUpdateRef.current = onUpdate;
  const activeDrag = useRef<{ x: number; y: number; pov: Pov } | null>(null);
  const poseRef = useRef<PoseSample | null>(null);
  const wheelTimer = useRef<number | undefined>(undefined);

  const push = useCallback(() => {
    const cfg = configRef.current;
    const pov = povRef.current;
    const { widthIn, heightIn } = displaySize(ARC_DIAGONAL_IN, aspectRef.current);
    const params: WindowParams = {
      widthIn,
      heightIn,
      curveRad: (cfg.curveDeg * Math.PI) / 180,
      mount: cfg.mount,
      revealIn: cfg.revealIn,
      eye: { x: pov.povX, y: pov.povY, z: pov.povDist },
    };
    // The phone, when followed, overrides the dragged view while its frames keep coming.
    if (DEV_TOOLS && cfg.followPhone) {
      const t = followTarget(poseRef.current, performance.now(), params.eye, pov.povDist);
      rendererRef.current?.setParams({ ...params, eye: t.eye }, t.smoothMs);
      return;
    }
    rendererRef.current?.setParams(params);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const tile = tileRef.current;
    if (!canvas || !tile) return undefined;
    let renderer: ArcWindowRenderer;
    try {
      renderer = createArcWindowRenderer(canvas, createArcScene(configRef.current.scene));
    } catch {
      setFailed(true);
      return undefined;
    }
    rendererRef.current = renderer;
    const measure = () => {
      const r = tile.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) aspectRef.current = r.width / r.height;
      renderer.resize();
      push();
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(tile);
    // A scale change by transform does not resize the box, so the window's own resize covers it too.
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
      window.clearTimeout(wheelTimer.current);
      renderer.dispose();
      rendererRef.current = null;
    };
  }, [push]);

  const sceneId = useRef(config.scene);
  useEffect(() => {
    if (sceneId.current === config.scene) return;
    sceneId.current = config.scene;
    rendererRef.current?.setScene(createArcScene(config.scene));
  }, [config.scene]);

  // The saved config wins whenever the user is not mid-gesture: a reset, a settings change or another editor.
  useEffect(() => {
    if (activeDrag.current) return;
    povRef.current = { povX: config.povX, povY: config.povY, povDist: config.povDist };
    push();
  }, [config, push]);

  // Dev tools: the relay's pose stream drives the eye. The transport reconnects by itself; a dropped stream is
  // noticed by its silence, which hands the eye back to the saved view.
  useEffect(() => {
    if (!DEV_TOOLS || !config.followPhone) return undefined;
    poseRef.current = null;
    const stop = connectPoseStream(q => {
      poseRef.current = { q, at: performance.now() };
      push();
    });
    // Frames stop without an event when the relay goes quiet, so staleness is polled rather than waited for.
    const watch = window.setInterval(push, POSE_STALE_MS / 3);
    return () => {
      stop();
      window.clearInterval(watch);
      poseRef.current = null;
      push();
    };
  }, [config.followPhone, push]);

  const persist = useCallback(() => {
    const pov = povRef.current;
    onUpdateRef.current?.({ povX: round2(pov.povX), povY: round2(pov.povY), povDist: round2(pov.povDist) });
  }, []);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!editorPreview || !onUpdate) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    activeDrag.current = { x: e.clientX, y: e.clientY, pov: { ...povRef.current } };
    setDragging(true);
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = activeDrag.current;
    if (!drag) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const { widthIn } = displaySize(ARC_DIAGONAL_IN, aspectRef.current);
    const moved = dragEye(drag.pov, e.clientX - drag.x, e.clientY - drag.y, rect.width, widthIn);
    povRef.current = { ...povRef.current, ...moved };
    push();
  };
  const endDrag = () => {
    if (!activeDrag.current) return;
    activeDrag.current = null;
    setDragging(false);
    persist();
  };

  // React's wheel listener is passive, so preventing the page scroll needs a native one.
  useEffect(() => {
    const tile = tileRef.current;
    if (!tile || !editorPreview) return undefined;
    const onWheel = (e: WheelEvent) => {
      if (!onUpdateRef.current) return;
      e.preventDefault();
      povRef.current = { ...povRef.current, povDist: zoomEye(povRef.current.povDist, e.deltaY) };
      push();
      window.clearTimeout(wheelTimer.current);
      wheelTimer.current = window.setTimeout(persist, WHEEL_PERSIST_MS);
    };
    tile.addEventListener('wheel', onWheel, { passive: false });
    return () => tile.removeEventListener('wheel', onWheel);
  }, [editorPreview, push, persist]);

  const interactive = Boolean(editorPreview && onUpdate);
  return (
    <div
      ref={tileRef}
      className={styles.tile}
      data-editor-preview={interactive ? 'true' : undefined}
      data-dragging={dragging ? 'true' : undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    >
      <canvas ref={canvasRef} className={styles.canvas} />
      {failed && <div className={styles.unavailable}>{t('arcWindow.unavailable')}</div>}
    </div>
  );
}

const round2 = (v: number) => Math.round(v * 100) / 100;
