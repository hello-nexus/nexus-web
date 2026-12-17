// The unsent text of the main chat box. Leaving the Wingman page unmounts it, so the text is held here until Nexus reloads.
let saved = '';

export const loadChatDraft = (): string => saved;

export function saveChatDraft(text: string): void {
  saved = text;
}
