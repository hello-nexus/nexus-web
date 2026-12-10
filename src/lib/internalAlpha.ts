// True in an INTERNAL_ALPHA=1 build, the web half of the service's -p:InternalAlpha=true: dev tools stay off
// while Wingman, Billing and the PRO badge are compiled in. Statically false in every other build, so a branch
// guarded by `DEV_TOOLS || INTERNAL_ALPHA` is dead code there.
export const INTERNAL_ALPHA = __INTERNAL_ALPHA__;
