import type { AppInstalledListing } from './types';

/** Side-loaded and unverified apps: not first party, so their errors never leave this machine. */
export function isSideLoadedListing(listing: Pick<AppInstalledListing, 'origin' | 'source'> | undefined): boolean {
  return listing?.origin === 'local' || listing?.origin === 'unverified' || listing?.source === 'local';
}
