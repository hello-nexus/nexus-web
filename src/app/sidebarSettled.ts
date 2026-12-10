// The page whose append to the session recents is done, with the list it was settled against; module-level so a sidebar remount keeps it.
interface Settled {
  readonly active: string;
  readonly recents: readonly string[];
}

let settled: Settled | null = null;

export const getSettled = (): Settled | null => settled;
export const setSettled = (next: Settled | null): void => { settled = next; };
export const syncSettledRecents = (recents: readonly string[]): void => {
  if (settled) settled = { active: settled.active, recents };
};
export const resetSettledForTest = (): void => { settled = null; };
