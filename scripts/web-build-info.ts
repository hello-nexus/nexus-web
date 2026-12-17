// The service reads the web bundle's commit from build-info.json in the web root and binds it
// into the Remote Assist handshake. No node imports here so the app project can test it.

const COMMIT = /^[0-9a-f]{40}$/;
const ZERO_COMMIT = '0'.repeat(40);

/** The usable lowercase commit in `raw`, or null for anything else, including the all-zero placeholder. */
export function parseWebCommit(raw: string | undefined | null): string | null {
  const commit = (raw ?? '').trim().toLowerCase();
  return COMMIT.test(commit) && commit !== ZERO_COMMIT ? commit : null;
}

export function buildInfoJson(commit: string): string {
  const valid = parseWebCommit(commit);
  if (!valid) throw new Error('build-info needs a 40 character lowercase hex commit');
  return JSON.stringify({ webCommit: valid }) + '\n';
}

export interface WebCommitSources {
  /** NEXUS_WEB_COMMIT. */
  env: string | undefined;
  /** Runs git in the web directory; null when git is missing or the directory is not in a repository. */
  git: (args: string[]) => string | null;
  /** True when both paths name the same directory. */
  samePath: (a: string, b: string) => boolean;
  dir: string;
}

/** The web commit, or null when none can be trusted: HEAD counts only when this directory is its own repository's top level. */
export function resolveWebCommit({ env, git, samePath, dir }: WebCommitSources): string | null {
  const fromEnv = parseWebCommit(env);
  if (fromEnv) return fromEnv;
  const top = git(['rev-parse', '--show-toplevel']);
  if (!top || !samePath(top.trim(), dir)) return null;
  return parseWebCommit(git(['rev-parse', 'HEAD']));
}
