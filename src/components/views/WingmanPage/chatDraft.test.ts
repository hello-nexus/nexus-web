import { afterEach, describe, expect, it } from 'vitest';
import { clearChatDraft, editedChatDraft, loadChatDraft, saveChatDraft, withRequest } from './chatDraft';

afterEach(clearChatDraft);

const draft = (text: string, request: string | null = null) => ({ text, request });

describe('withRequest', () => {
  it('uses the request for an empty or blank draft', () => {
    expect(withRequest(draft(''), 'B: ')).toEqual(draft('B: ', 'B: '));
    expect(withRequest(draft('   '), 'B: ')).toEqual(draft('B: ', 'B: '));
  });
  it('replaces a request that still stands, with or without trailing whitespace', () => {
    expect(withRequest(draft('A: ', 'A: '), 'B: ').text).toBe('B: ');
    expect(withRequest(draft('A:  \t', 'A: '), 'B: ').text).toBe('B: ');
  });
  it('keeps what the user typed before and after the replaced request', () => {
    expect(withRequest(draft('A: more', 'A: '), 'B: ').text).toBe('B: more');
    expect(withRequest(draft('note A: ', 'A: '), 'B: ').text).toBe('note B: ');
    expect(withRequest(draft('note A: more', 'A: '), 'B: ').text).toBe('note B: more');
  });
  it('never stacks over any number of requests', () => {
    const end = ['A: ', 'B: ', 'A: ', 'C: '].reduce(withRequest, draft('note'));
    expect(end).toEqual(draft('note C: ', 'C: '));
  });
  it('follows text that holds no request', () => {
    expect(withRequest(draft('hello'), 'B: ').text).toBe('hello B: ');
    expect(withRequest(draft('my own', 'A: '), 'B: ').text).toBe('my own B: ');
  });
});

describe('editedChatDraft', () => {
  it('remembers the request only while it stands in the text', () => {
    expect(editedChatDraft(draft('A: ', 'A: '), 'A: more')).toEqual(draft('A: more', 'A: '));
    expect(editedChatDraft(draft('A: ', 'A: '), '')).toEqual(draft(''));
    expect(editedChatDraft(draft('A: ', 'A: '), 'reworded')).toEqual(draft('reworded'));
  });
});

it('holds the last saved draft', () => {
  saveChatDraft(draft('A: more', 'A: '));
  expect(loadChatDraft()).toEqual(draft('A: more', 'A: '));
});
