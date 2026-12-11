import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useTranslation } from '../../../lib/i18n';
import type { WidgetProps } from '../types';
import { usePanelPreview } from '../common/PanelPreviewContext';
import { dragEye, readArcWindowConfig, resolveMount, zoomEye, type ArcWindowConfig } from './arcWindowConfig';
import { createArcWindowRenderer, type ArcWindowRenderer, type EyeSource } from './arcWindowRenderer';
import { ARC_DIAGONAL_IN, displaySize, type WindowParams } from './curvedWindow';
import { DEV_TOOLS } from '../../../lib/devTools';
import { eyeFromPose, POSE_RETURN_MS, POSE_STALE_MS, type Quat } from './phonePose';
import { EyeFilter } from './oneEuro';
import { shapeEye } from './eyeShaping';
import { connectPoseStream } from './poseTransport';
import { createArcScene } from './scenes';
import styles from './ArcWindowWidget.module.scss';

/** The message the panel page's viewpoint puck sends to the preview. */
export const ARC_POV_MESSAGE = 'arc-window-pov';
// A wheel burst persists once, after it settles.
const WHEEL_PERSIST_MS = 300;
// How often the page reports its frame pacing up the pose socket.
const STATS_REPORT_MS = 3000;

type Pov = Pick<ArcWindowConfig, 'povX' | 'povY' | 'povDist'>;

export function ArcWindowWidget({ widget, onUpdate, editorPreview }: WidgetProps) {
  const { t } = useTranslation();
  // The add-widget catalog shows a still tile: no render loop, no sockets.
  const preview = usePanelPreview();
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
  const latestPose = useRef<{ q: Quat; at: number } | null>(null);
  const wheelTimer = useRef<number | undefined>(undefined);

  const push = useCallback(() => {
    const cfg = configRef.current;
    const pov = povRef.current;
    const { widthIn, heightIn } = displaySize(ARC_DIAGONAL_IN, aspectRef.current);
    const params: WindowParams = {
      widthIn,
      heightIn,
      curveRad: (cfg.curveDeg * Math.PI) / 180,
      mount: resolveMount(cfg.mount, aspectRef.current),
      revealIn: cfg.revealIn,
      // The same range closes softly on a dragged view and on the phone's.
      eye: shapeEye({ x: pov.povX, y: pov.povY, z: pov.povDist }, { gain: 1, range: cfg.viewRange }),
    };
    rendererRef.current?.setParams(params);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const tile = tileRef.current;
    if (!canvas || !tile || preview) return undefined;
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
  }, [push, preview]);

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

  // Dev tools: the relay's pose stream drives the eye. Each frame draws the newest attitude, gained down by the motion
  // strength and closed softly at the view range, then passed through a One Euro filter: still, the eye is held
  // steady against hand tremor and sensor noise; moving, it follows with little lag. Nothing is predicted ahead, which
  // would only amplify that noise. A dropped stream is noticed by its silence, which eases the eye back to the saved view.
  useEffect(() => {
    const renderer = rendererRef.current;
    if (preview || !DEV_TOOLS || !config.followPhone || !renderer) return undefined;
    const filter = new EyeFilter();
    latestPose.current = null;
    let followed: { x: number; y: number; z: number } | null = null;
    let lastDrawAt = 0;
    const source: EyeSource = now => {
      const pov = povRef.current;
      const cfg = configRef.current;
      const saved = shapeEye({ x: pov.povX, y: pov.povY, z: pov.povDist }, { gain: 1, range: cfg.viewRange });
      const dt = lastDrawAt ? Math.min(100, now - lastDrawAt) : 0;
      lastDrawAt = now;
      const latest = latestPose.current;
      if (latest && now - latest.at < POSE_STALE_MS) {
        const shaped = shapeEye(eyeFromPose(latest.q, pov.povDist), { gain: cfg.motionStrength, range: cfg.viewRange });
        followed = filter.filter(shaped, now);
        return { eye: followed, ageMs: now - latest.at };
      }
      if (followed) {
        // Ease from where the phone left the eye back to the saved view.
        const k = 1 - Math.exp(-dt / POSE_RETURN_MS);
        followed = { x: followed.x + (saved.x - followed.x) * k, y: followed.y + (saved.y - followed.y) * k, z: followed.z + (saved.z - followed.z) * k };
        filter.reset();
        return { eye: followed };
      }
      return { eye: saved };
    };
    renderer.setEyeSource(source);
    const connection = connectPoseStream(frame => {
      latestPose.current = { q: frame.q, at: performance.now() };
      if (!Number.isNaN(frame.ts)) renderer.stats.pose(Date.now() - frame.ts);
    });
    // The page tells the relay how its own loop is pacing, so the Arc path can be measured from inside the streamhost.
    const report = window.setInterval(() => {
      connection.send(JSON.stringify({ type: 'stats', ...renderer.stats.take(performance.now()) }));
    }, STATS_REPORT_MS);
    return () => {
      connection.stop();
      window.clearInterval(report);
      renderer.setEyeSource(null);
      push();
    };
  }, [config.followPhone, preview, push]);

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

  // The panel page's viewpoint puck moves the eye live without saving: it posts the position here, and saves on release.
  useEffect(() => {
    if (!editorPreview) return undefined;
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin) return;
      const m = e.data as { type?: string; widgetId?: string; povX?: number; povY?: number } | null;
      if (!m || m.type !== ARC_POV_MESSAGE || m.widgetId !== widget.id) return;
      if (typeof m.povX !== 'number' || typeof m.povY !== 'number' || activeDrag.current) return;
      povRef.current = { ...povRef.current, povX: m.povX, povY: m.povY };
      push();
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [editorPreview, push, widget.id]);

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
