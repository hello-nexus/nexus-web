import { type ReactNode, useCallback, useEffect, useState } from 'react';
import classNames from 'classnames';
import { ConflictWarningBadge } from '../components/common/Sidebar/ConflictWarning';
import { HoverTooltip } from '../components/common/HoverTooltip/HoverTooltip';
import { NexusMark, NexusWordmark } from '../components/icons/NexusBrand';
import { NexusProBadge } from '../components/icons/NexusProBadge';
import { useHasProAccess } from '../lib/appBilling';
import { DEV_TOOLS } from '../lib/devTools';
import { INTERNAL_ALPHA } from '../lib/internalAlpha';
import { useUiSettings } from '../hooks/useUiSettings';
import { useConflictApps } from '../hooks/useConflictApps';
import { useTopicCallback } from '../hooks/useMultiplexSocket';
import { useTranslation } from '../lib/i18n';
import { useWindowDragRegion } from './useWindowDragRegion';
import { getUpdateStatus, UPDATE_TOPIC } from '../api/update';
import { pingService } from '../api/service';
import { UpdateBadge } from '../components/common/UpdateBadge/UpdateBadge';
import styles from '../App.module.scss';

// ── Sidebar brand (logo + wordmark at top of sidebar) ───────────────────

const WORDMARK_HEIGHT = 16;
// The collapsed rail's badge: a little wider than the mark, hanging off its lower edge inside the brand row.
const RAIL_BADGE_HEIGHT = 15;
// Lifts the gold off the mark it overlaps. Inline: a design-locked artwork value, not a theme surface.
const RAIL_BADGE_SHADOW = 'drop-shadow(0 .5px 1px rgba(0,0,0,.5))';

export function SidebarBrand({ compact, onLogoClick, logoLabel }: {
  compact: boolean;
  onLogoClick: () => void;
  logoLabel: string;
}) {
  // The brand logo navigates to the Apps landing. Collapse/expand lives in the
  // top bar now (plus the invisible right-edge strip in SidebarColumn).
  // The row's empty area drags the window (Windows shell only).
  const dragRegion = useWindowDragRegion();
  // The PRO badge marks an account with Pro access, in the builds that carry Billing.
  const hasPro = useHasProAccess();
  const pro = (DEV_TOOLS || INTERNAL_ALPHA) && hasPro;
  return (
    <div className={styles.sidebarBrand} {...dragRegion}>
      <HoverTooltip body={logoLabel} side="right">
        <button
          type="button"
          className={classNames(styles.sidebarBrandLogo, styles.sidebarBrandLogoBtn, {
            [styles.sidebarBrandLogoBtnWide]: !compact,
          })}
          onClick={onLogoClick}
          aria-label={logoLabel}
        >
          {compact ? (
            <NexusMark size={28} />
          ) : (
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <NexusMark size={28} />
              <span style={{ display: 'inline-flex', marginLeft: 4 }}>
                <NexusWordmark height={WORDMARK_HEIGHT} />
              </span>
              {pro && (
                <span style={{ display: 'inline-flex', marginLeft: 2 }}>
                  <NexusProBadge height={WORDMARK_HEIGHT} />
                </span>
              )}
            </span>
          )}
        </button>
      </HoverTooltip>
      {/* Outside the logo button, whose overflow would clip it; absolute, so no rail item moves. */}
      {pro && compact && (
        <NexusProBadge height={RAIL_BADGE_HEIGHT} className={styles.sidebarBrandProRail} style={{ filter: RAIL_BADGE_SHADOW }} />
      )}
    </div>
  );
}

// ── Connected profile slot ──────────────────────────────────────────────

// Wraps the profile dropdown so it remounts (via `key`) every time the service
// transitions offline -> online. The remount replays the one-shot fade-in
// animation defined in App.module.scss (.connectedSlotAnimate).
export function ConnectedProfileSlot({ connectEpoch, children }: {
  connectEpoch: number;
  children: ReactNode;
}) {
  return (
    <div key={connectEpoch} className={styles.connectedSlotAnimate}>
      {children}
    </div>
  );
}

// ── Top-bar status slots (conflict + update alerts) ─────────────────────────

/**
 * Conflict warning slot for the top bar. Owns the modal `open` state and reads
 * the `showConflictAlerts` pref, keeping the badge presentational.
 */
export function ConflictStatusSlot({ serviceOnline }: { serviceOnline: boolean }) {
  const { settings } = useUiSettings();
  const [open, setOpen] = useState(false);
  const suppressed = !settings.showConflictAlerts;
  // Keep the subscription alive while the modal is open even after the user
  // suppresses alerts, so the list they are acting on stays live instead of
  // collapsing to the "all clear" state mid-read.
  const enabled = serviceOnline && (!suppressed || open);
  const { conflicts, ready } = useConflictApps(enabled);

  return (
    <ConflictWarningBadge
      conflicts={conflicts}
      ready={ready}
      suppressed={suppressed}
      open={open}
      onOpenChange={setOpen}
    />
  );
}

export function UpdateStatusSlot({ serviceOnline, onOpen, onInstall }: {
  serviceOnline: boolean;
  onOpen: () => void;
  onInstall: () => void;
}) {
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [updateReady, setUpdateReady] = useState(false);
  const [updateMode, setUpdateMode] = useState<string>('');
  const [canAutoInstall, setCanAutoInstall] = useState(true);
  const [canStage, setCanStage] = useState(true);
  const [downloadUrl, setDownloadUrl] = useState('');

  const refetch = useCallback(() => {
    getUpdateStatus().then(s => {
      if (s) {
        setUpdateAvailable(s.updateAvailable);
        setUpdateReady(s.updateReady);
        setUpdateMode(s.updateMode ?? '');
        setCanAutoInstall(s.canAutoInstall ?? true);
        setCanStage(s.canStage ?? true);
        setDownloadUrl(s.downloadUrl ?? '');
      }
    });
  }, []);

  useEffect(() => {
    if (!serviceOnline) return;
    refetch();
    // Fallback poll; the WS push below is the fast path. The mount fetch can
    // miss an update the startup check stages seconds after the dashboard
    // connects - the push closes that window without shortening this interval.
    const id = window.setInterval(refetch, 60_000);
    return () => window.clearInterval(id);
  }, [serviceOnline, refetch]);

  // Refetch the moment the service pushes an update-status change so the banner
  // appears on detection rather than at the next poll tick.
  useTopicCallback(UPDATE_TOPIC, serviceOnline, refetch);

  const isNotify = updateMode === 'notify';
  // An update that is never staged (canAutoInstall=false, or a release whose
  // SHA256SUMS lacks this platform's installer) shows the banner purely on
  // updateAvailable; updateReady only matters where a staged install exists.
  const visible = canAutoInstall && canStage && !isNotify ? updateReady : updateAvailable;
  if (!visible) return null;

  return (
    <UpdateBadge
      updateMode={updateMode}
      canAutoInstall={canAutoInstall}
      canStage={canStage}
      downloadUrl={downloadUrl}
      onOpen={onOpen}
      onInstall={onInstall}
    />
  );
}

// Version label pinned to the bottom-left of the layout.
export function PageVersionLabel() {
  const { t } = useTranslation();
  const [serviceVersion, setServiceVersion] = useState<string | null>(null);

  useEffect(() => {
    pingService().then(r => {
      if (r?.version) setServiceVersion(r.version);
    });
  }, []);

  // The label reflects the running build's reported version (which already
  // carries any "-beta.N" suffix). The update channel is a preference for future
  // updates, not the current build, so it must not alter this label.
  const version = serviceVersion ?? __APP_VERSION__;
  return <span className={styles.pageVersion}>{t('app.version', { version })}</span>;
}
