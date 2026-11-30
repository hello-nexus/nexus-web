import { useCallback } from 'react';
import { useTopicCallback } from '../../../../hooks/useMultiplexSocket';
import { postService } from '../../../../api/service';
import { invalidateShaderSource } from '../../../../api/lighting';
import { customEffectKey, refreshCustomEffects } from '../../../../api/customEffects';
import { STUDIO_COMPILE_TOPIC, answerStudioRequest, type StudioCompileFrame, type StudioCompileReply } from './studioRequests';

const answered = new Set<string>();
const REMEMBERED = 64;

function remember(id: string): boolean {
  if (answered.has(id)) return false;
  answered.add(id);
  if (answered.size > REMEMBERED) answered.delete(answered.values().next().value as string);
  return true;
}

/** The first tab to take the request's lock runs `run`; the others skip it. A browser without Web Locks runs it in every tab. */
async function claim(id: string, run: () => Promise<void>): Promise<void> {
  const locks = (navigator as Navigator & { locks?: LockManager }).locks;
  if (!locks) {
    await run();
    return;
  }
  await locks.request(`studio-compile-${id}`, { ifAvailable: true }, async lock => {
    if (lock) await run();
  });
}

export async function handleStudioFrame(raw: unknown): Promise<void> {
  const frame = raw as StudioCompileFrame | null;
  if (!frame || typeof frame.kind !== 'string') return;
  if (frame.kind === 'saved') {
    if (frame.effectId) invalidateShaderSource(customEffectKey(frame.effectId));
    await refreshCustomEffects();
    return;
  }
  const id = frame.requestId;
  if (!id || !remember(id)) return;
  await claim(id, async () => {
    // Compiled only by the tab that holds the lock, so the other tabs do no work.
    const reply: StudioCompileReply | null = answerStudioRequest(frame);
    if (!reply) return;
    await postService(`/lighting/studio-compile/${encodeURIComponent(id)}`, reply);
  });
}

// Answers the service's request to compile a Studio recipe (an AI-authored effect) or list the block library.
// Mounted once at the dashboard root so any open dashboard can serve it.
export function StudioCompileResponder() {
  const onFrame = useCallback((raw: unknown) => { handleStudioFrame(raw).catch(() => { /* the service times the request out */ }); }, []);
  useTopicCallback(STUDIO_COMPILE_TOPIC, true, onFrame);
  return null;
}
