// Watches a Wingman widget's element tree and reports each prop-contract issue once through the error
// path the model reads back (see propContract.ts). Other apps are untouched: their authors have the CLI.

import { NODE_TYPE_ELEMENT } from '@remote-dom/core';
import type { RemoteReceiver, RemoteReceiverElement, RemoteReceiverNode } from '@remote-dom/core/receivers';
import { reportAppError } from '../telemetry/appErrorReporting';
import { checkElement, formatIssue, indexCatalog, type Catalog, type ContractIndex, type PropIssue } from './propContract';

const SETTLE_MS = 400;
const MAX_REPORTS = 12;

let indexPromise: Promise<ContractIndex> | null = null;

/** The catalog is 190 KB of JSON, so it loads as its own chunk the first time a Wingman widget renders. */
function loadIndex(): Promise<ContractIndex> {
  indexPromise ??= import('../../sdk/docs/catalog.json').then((m) => indexCatalog(m.default as unknown as Catalog));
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
): () => void {
  const seen = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;

  const scan = (): void => {
    timer = null;
    if (stopped || seen.size >= MAX_REPORTS) return;
    const report = (issues: PropIssue[]): void => {
      for (const issue of issues) {
        const text = formatIssue(issue);
        if (seen.has(text) || seen.size >= MAX_REPORTS) continue;
        seen.add(text);
        reportAppError(widgetId, 'render-failed', new Error(text));
      }
    };
    void Promise.all([loadIndex(), unknownProps().catch(() => [])]).then(([ix, loose]) => {
      if (stopped) return;
      const all: RemoteReceiverElement[] = [];
      elementsOf(receiver.root.children, all);
      for (const el of all) report(checkElement(ix, { element: el.element, properties: el.properties, attributes: {} }));
      // Unknown props never cross to the host; the worker lists them by element.
      for (const { element, names } of loose) {
        report(checkElement(ix, { element, properties: {}, attributes: Object.fromEntries(names.map((n) => [n, ''])) }));
      }
    }).catch(() => undefined);
  };

  const connection = receiver.connection as { mutate: (records: never) => void };
  const mutate = connection.mutate.bind(connection);
  connection.mutate = (records) => {
    mutate(records);
    // A burst of mutations is one render; scan after it settles.
    if (!stopped && !timer) timer = setTimeout(scan, SETTLE_MS);
  };

  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}
