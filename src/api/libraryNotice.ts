const RESTORE_PENDING = 'library_restore_pending';

type Listener = () => void;
const listeners = new Set<Listener>();

/** Runs when the service refuses a profile action because the previous account's profiles are still being restored. */
export function onLibraryRestorePending(listener: Listener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Called with every refused local-service response, so each profile action maps this one code the same way. */
export async function noteLibraryRefusal(response: Response): Promise<void> {
  if (response.status !== 409) return;
  try {
    const body = (await response.clone().json()) as { msg?: string };
    if (body?.msg === RESTORE_PENDING) listeners.forEach(listener => listener());
  } catch {
    // A body that is not JSON carries no code.
  }
}
