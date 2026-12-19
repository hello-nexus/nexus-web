import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '../../components/common/Button/Button';
import { placeAtPoint } from '../../components/common/HoverTooltip/placement';
import { formatClock } from '../../lib/formatClock';
import { useTranslation } from '../../lib/i18n';
import type { CobrowseTransport, SessionClock } from '../shared/cobrowseTransport';
import { fitViewport, toCustomerPoint, type Fit, type Size } from './geometry';
import { isPingKey, keyInputs, pasteInputs, pointerInput, wheelInput } from './inputMap';
import { ViewerController } from './viewerController';
import styles from './CobrowseViewer.module.scss';

const MOVE_INTERVAL_MS = 50;
const TIP_GAP = 14;

const isPasteChord = (e: React.KeyboardEvent) => (e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'v';
const EMPTY_FIT: Fit = { scale: 1, width: 0, height: 0, left: 0, top: 0 };
const wholeSeconds = (c: SessionClock | null): SessionClock | null =>
  c && { elapsedSeconds: Math.floor(c.elapsedSeconds), remainingSeconds: Math.floor(c.remainingSeconds) };

export interface CobrowseViewerProps {
  transport: CobrowseTransport;
  onEnd: () => void;
  ending?: boolean;
}

export function CobrowseViewer({ transport, onEnd, ending = false }: CobrowseViewerProps) {
  const { t } = useTranslation();
  const stageRef = useRef<HTMLDivElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<ViewerController | null>(null);
  const viewportRef = useRef<Size | null>(null);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const pressedRef = useRef(false);
  const [fit, setFit] = useState<Fit>(EMPTY_FIT);
  const [waiting, setWaiting] = useState(true);
  const [reconnecting, setReconnecting] = useState(false);
  const [tooLarge, setTooLarge] = useState(false);
  const [fileRefused, setFileRefused] = useState(false);
  // The blob behind the latest download stays valid until the next download or unmount.
  const downloadUrlRef = useRef<string | null>(null);
  const [blockedTip, setBlockedTip] = useState<{ x: number; y: number } | null>(null);
  const tipRef = useRef<HTMLDivElement | null>(null);
  const [clock, setClock] = useState<SessionClock | null>(() => wholeSeconds(transport.clock()));

  // Polled faster than once a second so a displayed second is never skipped; renders only when a shown value changes.
  useEffect(() => {
    const id = window.setInterval(() => {
      const next = wholeSeconds(transport.clock());
      setClock((prev) => (prev?.elapsedSeconds === next?.elapsedSeconds && prev?.remainingSeconds === next?.remainingSeconds ? prev : next));
    }, 250);
    return () => window.clearInterval(id);
  }, [transport]);

  useLayoutEffect(() => {
    const tip = tipRef.current;
    if (!tip || !blockedTip) return;
    const p = placeAtPoint(blockedTip.x, blockedTip.y, tip.offsetWidth, tip.offsetHeight, window.innerWidth, window.innerHeight, TIP_GAP);
    tip.style.left = `${p.left}px`;
    tip.style.top = `${p.top}px`;
  }, [blockedTip]);

  const refit = useCallback(() => {
    const stage = stageRef.current;
    const viewport = viewportRef.current;
    if (!stage || !viewport) return;
    const next = fitViewport({ w: stage.clientWidth, h: stage.clientHeight }, viewport);
    setFit(next);
    controllerRef.current?.host.setScale(next.scale);
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    const stage = stageRef.current;
    if (!host || !stage) return undefined;
    const controller = new ViewerController(transport, host, {
      onViewport: (size) => {
        viewportRef.current = size;
        refit();
      },
      onWaiting: setWaiting,
      onFile: (file) => {
        if (downloadUrlRef.current) URL.revokeObjectURL(downloadUrlRef.current);
        const url = URL.createObjectURL(file.blob);
        downloadUrlRef.current = url;
        const a = document.createElement('a');
        a.href = url;
        a.download = file.name;
        a.rel = 'noopener';
        document.body.appendChild(a);
        a.click();
        a.remove();
      },
      onFileRefused: () => setFileRefused(true),
      onReconnecting: setReconnecting,
      onTooLarge: setTooLarge,
    });
    controllerRef.current = controller;
    const observer = new ResizeObserver(refit);
    observer.observe(stage);
    return () => {
      observer.disconnect();
      if (downloadUrlRef.current) URL.revokeObjectURL(downloadUrlRef.current);
      downloadUrlRef.current = null;
      controller.dispose();
      controllerRef.current = null;
    };
  }, [transport, refit]);

  const pointOf = useCallback((e: { clientX: number; clientY: number }, clamp = false) => {
    const overlay = overlayRef.current;
    const viewport = viewportRef.current;
    if (!overlay || !viewport) return null;
    const rect = overlay.getBoundingClientRect();
    return toCustomerPoint(e.clientX, e.clientY, rect, viewport, clamp);
  }, []);

  const lastMoveRef = useRef(0);
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const controller = controllerRef.current;
    const point = pointOf(e, overlayRef.current?.hasPointerCapture(e.pointerId) ?? false);
    if (!controller || !point) {
      setBlockedTip(null);
      return;
    }
    lastPointRef.current = point;
    controller.host.hoverAt(point.x, point.y);
    const blocked = controller.host.isBlockedAt(point.x, point.y);
    setBlockedTip(blocked ? { x: e.clientX, y: e.clientY } : null);
    const now = e.timeStamp;
    if (now - lastMoveRef.current < MOVE_INTERVAL_MS) return;
    lastMoveRef.current = now;
    controller.send({ type: 'cursor', x: point.x, y: point.y });
    if (!blocked) controller.sendInput(pointerInput('move', point, e));
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const controller = controllerRef.current;
    const point = pointOf(e);
    setFileRefused(false);
    overlayRef.current?.focus({ preventScroll: true });
    if (!controller || !point) return;
    if (e.altKey) {
      controller.send({ type: 'ping', x: point.x, y: point.y });
      return;
    }
    if (controller.host.isBlockedAt(point.x, point.y)) return;
    overlayRef.current?.setPointerCapture(e.pointerId);
    pressedRef.current = true;
    controller.sendInput(pointerInput('down', point, e));
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const controller = controllerRef.current;
    const point = pointOf(e, true);
    if (overlayRef.current?.hasPointerCapture(e.pointerId)) overlayRef.current.releasePointerCapture(e.pointerId);
    if (!pressedRef.current) return;
    pressedRef.current = false;
    if (!controller || !point) return;
    controller.sendInput(pointerInput('up', point, e));
    // A press that began on an allowed control must not click a blocked one it was released over.
    if (e.button === 0 && !controller.host.isBlockedAt(point.x, point.y)) controller.sendInput(pointerInput('click', point, e));
  };

  const onContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    const controller = controllerRef.current;
    const point = pointOf(e);
    if (!controller || !point || e.altKey || controller.host.isBlockedAt(point.x, point.y)) return;
    controller.sendInput(pointerInput('contextmenu', point, { ...e, button: 2, buttons: e.buttons }));
  };

  const onKey = (kind: 'keydown' | 'keyup') => (e: React.KeyboardEvent<HTMLDivElement>) => {
    const controller = controllerRef.current;
    if (!controller) return;
    // Ctrl/Cmd+V must reach the browser so the paste event fires on the stage.
    if (isPasteChord(e)) return;
    e.preventDefault();
    if (kind === 'keydown' && isPingKey(e)) {
      const point = lastPointRef.current;
      if (point) controller.send({ type: 'ping', x: point.x, y: point.y });
      return;
    }
    for (const input of keyInputs(kind, e)) controller.sendInput(input);
  };

  const onPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    const text = e.clipboardData.getData('text/plain');
    for (const input of pasteInputs(text)) controllerRef.current?.sendInput(input);
  };

  // React registers wheel listeners as passive, which cannot stop the rep page from scrolling.
  useEffect(() => {
    const overlay = overlayRef.current;
    if (!overlay) return undefined;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const controller = controllerRef.current;
      const point = pointOf(e);
      if (!controller || !point || controller.host.isBlockedAt(point.x, point.y)) return;
      controller.sendInput(wheelInput(point, e));
    };
    overlay.addEventListener('wheel', onWheel, { passive: false });
    return () => overlay.removeEventListener('wheel', onWheel);
  }, [pointOf]);

  // A replayed focus event focuses the replay frame and would take the rep's keys with it.
  const onHostFocus = () => overlayRef.current?.focus({ preventScroll: true });

  const boxStyle = { left: fit.left, top: fit.top, width: fit.width, height: fit.height };

  return (
    <div className={styles.root} data-testid="cobrowse-viewer">
      <div className={styles.toolbar}>
        <div className={styles.session}>
          <span className={styles.brand}>{transport.brandName}</span>
          {clock && (
            <span className={styles.clock} data-testid="cobrowse-clock">
              <span className={styles.clockLabel}>{t('assist.host.status.elapsed')}</span>
              <span className={styles.clockValue} data-testid="cobrowse-elapsed">{formatClock(clock.elapsedSeconds)}</span>
              <span className={styles.clockLabel}>{t('assist.host.status.remaining')}</span>
              <span className={styles.clockValue} data-testid="cobrowse-remaining">{formatClock(clock.remainingSeconds)}</span>
            </span>
          )}
        </div>
        <Button type="button" tone="danger" size="sm" loading={ending} onClick={onEnd}>
          {t('assist.console.endSessionButton')}
        </Button>
      </div>
      <div ref={stageRef} className={styles.stage}>
        <div ref={hostRef} className={styles.host} style={boxStyle} data-testid="cobrowse-host" onFocus={onHostFocus} />
        <div
          ref={overlayRef}
          className={`${styles.overlay} ${blockedTip ? styles.overlayBlocked : ''}`}
          style={boxStyle}
          role="application"
          tabIndex={0}
          aria-label={t('assist.viewer.stageLabel')}
          data-testid="cobrowse-overlay"
          onPointerMove={onPointerMove}
          onPointerLeave={() => setBlockedTip(null)}
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onContextMenu={onContextMenu}
          onKeyDown={onKey('keydown')}
          onKeyUp={onKey('keyup')}
          onPaste={onPaste}
        />
        {reconnecting && (
          <p className={styles.status} role="status" data-testid="cobrowse-reconnecting">
            {t('assist.console.session.reconnecting')}
          </p>
        )}
        {waiting && !reconnecting && (
          <p className={styles.status} role="status">
            {tooLarge ? t('assist.viewer.tooLarge') : t('assist.viewer.waiting')}
          </p>
        )}
        {fileRefused && (
          <p className={`${styles.tip} ${styles.notice}`} role="alert">
            {t('assist.viewer.fileRefused')}
          </p>
        )}
        {blockedTip && (
          <div
            ref={tipRef}
            className={styles.tip}
            role="tooltip"
            data-testid="cobrowse-blocked-tip"
          >
            {t('assist.viewer.notAvailable')}
          </div>
        )}
      </div>
    </div>
  );
}
