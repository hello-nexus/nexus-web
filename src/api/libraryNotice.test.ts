import { describe, expect, it, vi } from 'vitest';
import { noteLibraryRefusal, onLibraryRestorePending } from './libraryNotice';

const refusal = (status: number, msg: string) => new Response(JSON.stringify({ error: true, msg }), { status });

describe('noteLibraryRefusal', () => {
  it('tells listeners when the owner profiles are still being restored', async () => {
    const heard = vi.fn();
    const off = onLibraryRestorePending(heard);
    await noteLibraryRefusal(refusal(409, 'library_restore_pending'));
    off();
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('ignores every other refusal and a body that is not JSON', async () => {
    const heard = vi.fn();
    const off = onLibraryRestorePending(heard);
    await noteLibraryRefusal(refusal(409, 'profile_name_taken'));
    await noteLibraryRefusal(refusal(500, 'library_restore_pending'));
    await noteLibraryRefusal(new Response('nope', { status: 409 }));
    off();
    expect(heard).not.toHaveBeenCalled();
  });
});
