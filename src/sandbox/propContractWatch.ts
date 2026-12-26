// Watches a Wingman widget's element tree and reports each prop-contract issue once through the error
// path the model reads back (see propContract.ts). Other apps are untouched: their authors have the CLI.

import { NODE_TYPE_ELEMENT } from '@remote-dom/core';
import type { RemoteReceiver, RemoteReceiverElement, RemoteReceiverNode } from '@remote-dom/core/receivers';
import { reportAppErrorSettled } from '../telemetry/appErrorReporting';
import { noteContractDropped } from './renderCapture';
import { checkElement, formatIssue, indexCatalog, type Catalog, type ContractIndex, type PropIssue } from './propContract';

/** A scan runs after the tree has been quiet this long, but never later than MAX_WAIT_MS after the first change. */
const QUIET_MS = 400;
const MAX_WAIT_MS = 2000;
/** A live widget changes every tick; scans are spaced so the check stays a small share of its cost. */
const MIN_SCAN_GAP_MS = 2000;
const MAX_REPORTS = 12;

let indexPromise: Promise<ContractIndex> | null = null;

const scanners = new Map<string, () => Promise<void>>();

/**
 * Scans the widget's tree now and resolves once every issue it found has reached the service, so a render capture can
 * wait for the model to be told before the frame is taken. Resolves at once when no watcher runs for the widget.
 */
export function flushContractScan(widgetId: string): Promise<void> {
  return scanners.get(widgetId)?.() ?? Promise.resolve();
}

/** The catalog loads as its own chunk the first time a Wingman widget renders; a failed load is retried on the next scan. */
function loadIndex(): Promise<ContractIndex> {
  indexPromise ??= import('../../sdk/docs/catalog.json').then((m) => indexCatalog(m.default as unknown as Catalog)).catch((e: unknown) => {
    indexPromise = null;
    throw e;
  });
  return indexPromise;
}

function elementsOf(nodes: readonly RemoteReceiverNode[], out: RemoteReceiverElement[]): void {
  for (const n of nodes) {
    if (n.type !== NODE_TYPE_ELEMENT) continue;
    const el = n as RemoteReceiverElement;
    out.push(el);
    elementsOf(el.children, out);
  }
}

/** Installs the check on `receiver` before the worker is handed its connection; returns the stop function. */
export function watchWidgetProps(
  receiver: RemoteReceiver,
  widgetId: string,
  unknownProps: () => Promise<{ element: string; names: string[] }[]>,
  onCleanRender?: () => void,
): () => void {
  // One report per problem, keyed without the offending value: a value that changes every tick is still one issue,
  // and the first example is the one the model sees.
  const seen = new Set<string>();
  // Issues past the cap, each counted once, so a capture can say how many it was not shown.
  const overflow = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let firstChangeAt = 0;
  let lastScanAt = 0;
  let stopped = false;

  const report = (issues: PropIssue[], posts: Promise<void>[]): void => {
    for (const issue of issues) {
      if (seen.has(issue.key)) continue;
      if (seen.size >= MAX_REPORTS) {
        if (!overflow.has(issue.key)) { overflow.add(issue.key); noteContractDropped(); }
        continue;
      }
      seen.add(issue.key);
      posts.push(reportAppErrorSettled(widgetId, 'prop-contract', new Error(formatIssue(issue))));
    }
  };

  // Scans that have started and whose reports are not all answered yet; a flush waits for them too.
  const inflight = new Set<Promise<void>>();
  const scan = (): Promise<void> => {
    timer = null;
    firstChangeAt = 0;
    if (stopped || seen.size >= MAX_REPORTS) return Promise.resolve();
    lastScanAt = Date.now();
    const run = Promise.all([loadIndex(), unknownProps().catch(() => null)]).then(([ix, loose]) => {
      if (stopped) return;
      const posts: Promise<void>[] = [];
      const all: RemoteReceiverElement[] = [];
      elementsOf(receiver.root.children, all);
      for (const el of all) report(checkElement(ix, { element: el.element, properties: el.properties, attributes: {} }), posts);
      // Unknown props never cross to the host; the worker lists them by element.
      for (const { element, names } of loose ?? []) {
        report(checkElement(ix, { element, properties: {}, attributes: Object.fromEntries(names.map((n) => [n, ''])) }), posts);
      }
      if (onCleanRender && loose && all.length > 0 && seen.size === 0) {
        onCleanRender();
        onCleanRender = undefined;
      }
      return Promise.all(posts).then(() => undefined);
    }).catch(() => undefined).then(() => { inflight.delete(run); });
    inflight.add(run);
    return run;
  };
  const settleInflight = async (): Promise<void> => {
    while (inflight.size > 0) await Promise.all([...inflight]);
  };
  // A scheduled scan can start while this one waits, so it waits until none is in flight, before and after its own scan.
  const scanNow = async (): Promise<void> => {
    if (timer) clearTimeout(timer);
    await settleInflight();
    await scan();
    await settleInflight();
  };
  scanners.set(widgetId, scanNow);

  const connection = receiver.connection as { mutate: (records: never) => void };
  const mutate = connection.mutate.bind(connection);
  connection.mutate = (records) => {
    mutate(records);
    if (stopped) return;
    const now = Date.now();
    if (!firstChangeAt) firstChangeAt = now;
    if (timer) clearTimeout(timer);
    // Any prop update can bring a bad value (data arrives after the first render), so every change schedules a scan.
    const wait = Math.max(0, Math.min(QUIET_MS, firstChangeAt + MAX_WAIT_MS - now), lastScanAt + MIN_SCAN_GAP_MS - now);
    timer = setTimeout(() => { void scan(); }, wait);
  };

  return () => {
    stopped = true;
    if (scanners.get(widgetId) === scanNow) scanners.delete(widgetId);
    if (timer) clearTimeout(timer);
  };
}
