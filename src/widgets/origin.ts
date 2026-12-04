import type { AppInstalledListing } from './types';

type OriginFields = Pick<AppInstalledListing, 'origin' | 'source'>;

/** A widget Wingman wrote has its own source and its own per-entry approvals on the service, so it is neither a side-load nor a Marketplace app. */
export function isWingmanListing(listing: Pick<AppInstalledListing, 'source'> | undefined): boolean {
  return listing?.source === 'wingman';
}

/** Side-loaded and unverified apps: not first party, so their errors never leave this machine. */
export function isSideLoadedListing(listing: OriginFields | undefined): boolean {
  if (isWingmanListing(listing)) return false;
  return listing?.origin === 'local' || listing?.origin === 'unverified' || listing?.source === 'local';
}

/** The whole-app consent gate applies to side-loads only; a Wingman widget runs and its access stays inert until approved. */
export function awaitsAppConsent(listing: Pick<AppInstalledListing, 'source' | 'consentRequired'> | undefined): boolean {
  return !!listing?.consentRequired && !isWingmanListing(listing);
}
