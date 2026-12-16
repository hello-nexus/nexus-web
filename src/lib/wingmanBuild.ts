// The one switch for every Wingman, Scan and Nexus Pro surface: true in `vite dev`, dev-tools builds (DEV_TOOLS=1) and
// internal alphas (INTERNAL_ALPHA=1), statically false in the public flavor so every branch behind it, and every
// module only that branch reaches, is dropped from the bundle. Gate Wingman surfaces on this, never on DEV_TOOLS or
// INTERNAL_ALPHA directly. It reads the build defines itself rather than composing lib/devTools and lib/internalAlpha:
// the bundler only folds a flag that is a single expression over defines, not one assembled across modules.
export const WINGMAN_BUILD = __WINGMAN_BUILD__;
