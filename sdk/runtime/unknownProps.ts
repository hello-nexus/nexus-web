// The props the host never receives: remote-dom syncs only an element's declared properties, so any other
// prop an author passes is left as a plain attribute in the worker's DOM, where the host's prop check reads it.

export interface UnknownProps { element: string; names: string[] }

export function collectUnknownProps(root: Element): UnknownProps[] {
  const out: UnknownProps[] = [];
  const walk = (parent: Element): void => {
    for (const child of Array.from(parent.children)) {
      const names = Array.from(child.attributes, (a) => a.name).filter((n) => n !== 'slot');
      if (names.length > 0) out.push({ element: child.localName, names });
      walk(child);
    }
  };
  walk(root);
  return out;
}
