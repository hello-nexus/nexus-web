import { useEffect, useMemo, useState, type RefObject } from 'react';
import { Film } from 'lucide-react';
import { fetchGameReports, type GameReportSummary } from '../../../api/fps';
import { useFpsGames } from '../../../hooks/useFpsGames';
import { useOnboardingHint } from '../../../hooks/useOnboardingHint';
import { useTranslation } from '../../../lib/i18n';
import { requestOpenFramesGame } from '../../../panel/widgets/frames/framesNav';
import { DashboardBannerCard } from './DashboardBanner';

export const FIRST_FRAMES_BANNER_ID = 'first-frames-banner';
const REPORTS_REFETCH_MS = 60_000;

/**
 * Announces the first detailed game report once, for new and existing players
 * alike; opening it or closing it hides it for good.
 */
export function FirstFramesBanner({ gridHostRef }: { gridHostRef: RefObject<HTMLElement | null> }) {
  const hint = useOnboardingHint(FIRST_FRAMES_BANNER_ID);
  // Only an undismissed banner polls the game list and reports.
  return hint.dismissed === false ? <Banner gridHostRef={gridHostRef} dismiss={hint.dismiss} /> : null;
}

function Banner({ gridHostRef, dismiss }: { gridHostRef: RefObject<HTMLElement | null>; dismiss: () => void }) {
  const { t } = useTranslation();
  const { gamesByKey } = useFpsGames();
  const [reports, setReports] = useState<GameReportSummary[]>([]);
  useEffect(() => {
    let cancelled = false;
    const load = () => { void fetchGameReports().then(r => { if (!cancelled && r) setReports(r.reports); }); };
    load();
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') load(); }, REPORTS_REFETCH_MS);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, []);
  const sessions = useMemo(() => [...gamesByKey.values()].reduce((n, g) => n + g.sessions, 0), [gamesByKey]);
  const latest = reports.reduce<GameReportSummary | null>((a, r) => (!a || r.startedUtcMs > a.startedUtcMs ? r : a), null);

  // Frames reaches a report only through its game's sessions, and the game list also gates the copy until it loads.
  if (!latest || !gamesByKey.has(latest.gameKey)) return null;
  const first = sessions <= 1 && reports.length === 1;

  return (
    <DashboardBannerCard
      gridHostRef={gridHostRef}
      icon={<Film size={22} />}
      title={t(first ? 'dashboard.banner.frames.title' : 'dashboard.banner.frames.titleMany')}
      body={t(first ? 'dashboard.banner.frames.body' : 'dashboard.banner.frames.bodyMany', { game: latest.gameName })}
      cta={t('dashboard.banner.frames.open')}
      onOpen={() => { dismiss(); requestOpenFramesGame(latest.gameKey); }}
      onDismiss={dismiss}
    />
  );
}
