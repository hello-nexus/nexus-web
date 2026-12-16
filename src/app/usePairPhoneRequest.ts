import { useEffect } from 'react';
import type { Section } from '../hooks/useRoute';
import { onPairPhoneRequest } from './pairPhoneRequest';
import { PAIR_REMOTE_VIEW } from './pairRemoteView';

/** Opens the Pair remote page when a view outside the shell calls `requestPairPhone`. */
export function usePairPhoneRequest(navigate: (section: Section, view?: string | null) => void): void {
  useEffect(() => onPairPhoneRequest(() => navigate('system', PAIR_REMOTE_VIEW)), [navigate]);
}
