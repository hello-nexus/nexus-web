import { SDK_PROTOCOL_VERSION } from './contract/elements';

/**
 * The pair to report when an app declares an SDK protocol this host does not run, else null.
 * An app that declares none is not checked.
 */
export function protocolMismatch(declared: number | null | undefined): { declared: number; host: number } | null {
  if (typeof declared !== 'number' || declared === SDK_PROTOCOL_VERSION) return null;
  return { declared, host: SDK_PROTOCOL_VERSION };
}
