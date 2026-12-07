/**
 * True when a device-list response was read under a different profile than the
 * page is showing. A missing id on either side (an older service, or profiles
 * not loaded yet) is not a mismatch.
 */
export function isOtherProfileResponse(responseProfileId: string | undefined, currentProfileId: string | undefined): boolean {
  if (!responseProfileId || !currentProfileId) return false;
  return responseProfileId !== currentProfileId;
}

/** Pause before refetching after a response for another profile was dropped. */
export const PROFILE_MISMATCH_RETRY_MS = 750;

/** Refetches in a row that may follow dropped responses before the page waits for its next trigger. */
export const PROFILE_MISMATCH_MAX_RETRIES = 5;
