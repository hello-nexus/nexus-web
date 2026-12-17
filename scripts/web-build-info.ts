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
