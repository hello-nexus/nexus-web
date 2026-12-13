/**
 * True when a device-list response was read under a different profile than the
 * page is showing. A missing id on either side (an older service, or profiles
 * not loaded yet) is not a mismatch.
 */
export function isOtherProfileResponse(responseProfileId: string | undefined, currentProfileId: string | undefined): boolean {
  if (!responseProfileId || !currentProfileId) return false;
  return responseProfileId !== currentProfileId;
}

/** Profile re-reads in a row that dropped device lists may ask for before the page waits for its profile id to change. */
export const PROFILE_MISMATCH_MAX_RETRIES = 5;
