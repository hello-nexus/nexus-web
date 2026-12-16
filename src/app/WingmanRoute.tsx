import type { ComponentProps } from 'react';
import { Placeholder } from '../components/views/Placeholder';
import { WINGMAN_BUILD } from '../lib/wingmanBuild';
import { WingmanPage } from '../lib/wingmanLazy';

/** The Wingman page's props, which the dashboard supplies. */
export type WingmanRouteProps = ComponentProps<NonNullable<typeof WingmanPage>>;

/**
 * The /system/wingman route. Only a Wingman build has the page; the public flavor answers like any unknown
 * /system/<view>, with the same placeholder and no Wingman title.
 */
export function WingmanRoute({ view, ...page }: WingmanRouteProps & { view: string }) {
  return WingmanPage ? <WingmanPage {...page} /> : <Placeholder title={view} />;
}

/** The top-bar title key for the Wingman view; null where the view does not exist, so it gets the generic title. */
export function wingmanTitleKey(view: string | null): string | null {
  return WINGMAN_BUILD && view === 'wingman' ? 'wingman.title' : null;
}
