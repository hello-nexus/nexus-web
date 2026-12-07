import { useMemo, type RefObject } from 'react';
import { Gamepad2 } from 'lucide-react';
import { useFpsGames } from '../../../hooks/useFpsGames';
import { useOnboardingHint } from '../../../hooks/useOnboardingHint';
import { useTranslation } from '../../../lib/i18n';
import { requestOpenFramesGame } from '../../../panel/widgets/frames/framesNav';
import { DashboardBannerCard } from './DashboardBanner';

export const FIRST_FRAMES_BANNER_ID = 'first-frames-banner';
// More recorded sessions than this means the history predates the banner, so
// "your first game" would be wrong; the banner then never shows.
const MAX_SESSIONS = 3;

/** Announces the first recorded game once; opening it or closing it hides it for good. */
export function FirstFramesBanner({ gridHostRef }: { gridHostRef: RefObject<HTMLElement | null> }) {
  const hint = useOnboardingHint(FIRST_FRAMES_BANNER_ID);
  // Only an undismissed banner polls the game list.
  return hint.dismissed === false ? <Banner gridHostRef={gridHostRef} dismiss={hint.dismiss} /> : null;
}

function Banner({ gridHostRef, dismiss }: { gridHostRef: RefObject<HTMLElement | null>; dismiss: () => void }) {
  const { t } = useTranslation();
  const { gamesByKey } = useFpsGames();
  const games = useMemo(() => [...gamesByKey.values()], [gamesByKey]);
  const sessions = games.reduce((n, g) => n + g.sessions, 0);
  const latest = games.reduce<(typeof games)[number] | null>((a, g) => (!a || g.lastPlayedUtcMs > a.lastPlayedUtcMs ? g : a), null);

  if (!latest || sessions > MAX_SESSIONS) return null;

  return (
    <DashboardBannerCard
      gridHostRef={gridHostRef}
      icon={<Gamepad2 size={22} />}
      title={t('dashboard.banner.frames.title')}
      body={t('dashboard.banner.frames.body', { game: latest.name })}
      cta={t('dashboard.banner.frames.open')}
      onOpen={() => { dismiss(); requestOpenFramesGame(latest.gameKey); }}
      onDismiss={dismiss}
    />
  );
}
