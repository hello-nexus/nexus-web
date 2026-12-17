/** The unsent text of the main chat box, and the request text another page last placed in it. */
export interface ChatDraft {
  text: string;
  request: string | null;
}

const EMPTY: ChatDraft = { text: '', request: null };

// Leaving the Wingman page unmounts it, and the Edit button on the Lighting page is only reachable by leaving.
let saved: ChatDraft = EMPTY;

export const loadChatDraft = (): ChatDraft => saved;

export function saveChatDraft(draft: ChatDraft): void {
  saved = draft;
}

export function clearChatDraft(): void {
  saved = EMPTY;
}

/** The draft after an edit: its request is remembered only while it still stands in the text. */
export function editedChatDraft(draft: ChatDraft, text: string): ChatDraft {
  return { text, request: draft.request !== null && text.includes(draft.request) ? draft.request : null };
}

/**
 * The draft with a requested text in it. A request still standing unsent is replaced where it stands, never stacked,
 * so what the user typed around it stays. Otherwise the request follows the text already there, on the same line
 * since the box is a single line.
 */
export function withRequest(draft: ChatDraft, request: string): ChatDraft {
  const { text, request: previous } = draft;
  const at = previous === null ? -1 : text.lastIndexOf(previous);
  if (previous !== null && at >= 0) {
    const after = text.slice(at + previous.length);
    return { text: text.slice(0, at) + request + (after.trim() ? after : ''), request };
  }
  return { text: text.trim() ? `${text.trimEnd()} ${request}` : request, request };
}
