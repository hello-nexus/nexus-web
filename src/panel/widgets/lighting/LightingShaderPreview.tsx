import { useEffect, useRef } from 'react';
import {  } from 'lucide-react';
import { useShaderRenderer } from '../../../hooks/useShaderRenderer';
import { useShaderParams } from '../../../hooks/useShaderParams';
import { useSensorSignal } from '../../../hooks/useSensorSignal';
import { useTranslation } from '../../../lib/i18n';
import type { EffectState } from '../../../types/lighting';
import { CanvasNoticeBar } from '../../../components/common/CanvasNoticeBar';
import { gpuNotice, type GpuState } from '../../../components/common/CanvasNoticeBar/gpuNotice';
import styles from './LightingWidget.module.scss';

/**
 * Full-resolution on-device render of the active Animate effect - the same
 * WebGL shader system the fullscreen editor and the background-effect preview
 * use (useShaderRenderer). Replaces the low-res streamed LED canvas
 * (LightingLivePreview) for shader effects in the immersive preview, so the
 * effect reads sharp instead of upscaled-from-LED-grid blocky. Audio uniforms
 * are left at 0 (no live audio wired here), so audio-reactive effects animate
 * but do not pulse to sound in this preview.
 */
export function LightingShaderPreview({ effect, state, gpuAvailable, gpuState, paused }: { effect: string; state: EffectState; gpuAvailable?: boolean; gpuState?: GpuState; paused?: boolean }) {
  const { t } = useTranslation();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  const { sensors } = useShaderParams(effect);
  const sensorRef = useSensorSignal(sensors.length > 0);
  const { ready, error, compileError } = useShaderRenderer(canvasRef, effect, stateRef, undefined, { sensorRef }, paused);
  const notice = gpuNotice(gpuState, gpuAvailable);
  const message = compileError ? t('lighting.previewCompileFailed', { error: compileError }) : notice ? t(notice.key) : '';

  return (
    <div style={{ position: 'absolute', inset: 0 }}>
      <canvas
        ref={canvasRef}
        className={styles.shaderPreview}
        data-ready={ready && !error ? 'true' : 'false'}
        aria-hidden="true"
      />
      <CanvasNoticeBar visible={message !== ''} message={message}
        tone={compileError ? 'fault' : notice?.tone} />
    </div>
  );
}
