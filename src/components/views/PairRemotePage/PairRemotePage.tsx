import type { ConnectionState } from '../../../hooks/useServiceStatus';
import { PairRemoteContent } from '../../common/PairRemote/PairRemoteContent';
import { ServiceRequired } from '../ServiceRequired';
import styles from './PairRemotePage.module.scss';

interface PairRemotePageProps {
  serviceOnline: boolean;
  connectionState?: ConnectionState;
  connectedCount: number;
  remoteEnabled: boolean;
  onRemoteEnabledChange: (next: boolean) => void;
}

/** The Pair remote page: pairing flow, connection options and the paired-device list. The top bar carries the title. */
export function PairRemotePage({ serviceOnline, connectionState, connectedCount, remoteEnabled, onRemoteEnabledChange }: PairRemotePageProps) {
  return (
    <div className={styles.page}>
      <div className={`${styles.scroller} pageBody`}>
        <div className={styles.content}>
          {serviceOnline ? (
            <PairRemoteContent
              active
              layout="grid"
              connectedCount={connectedCount}
              remoteEnabled={remoteEnabled}
              onRemoteEnabledChange={onRemoteEnabledChange}
            />
          ) : (
            <ServiceRequired page="nexus" state={connectionState} />
          )}
        </div>
      </div>
    </div>
  );
}
