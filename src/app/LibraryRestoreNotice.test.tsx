import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LibraryRestoreNotice } from './LibraryRestoreNotice';
import { noteLibraryRefusal } from '../api/libraryNotice';

const push = vi.fn();
vi.mock('../components/common/Toast/Toast', () => ({ useToastSafe: () => ({ push }) }));
vi.mock('../lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

describe('LibraryRestoreNotice', () => {
  it('raises one toast when the service refuses an action while the restore is pending', async () => {
    render(<LibraryRestoreNotice />);
    await noteLibraryRefusal(new Response(JSON.stringify({ error: true, msg: 'library_restore_pending' }), { status: 409 }));
    expect(push).toHaveBeenCalledWith({ title: 'profile.library.restorePending' });
  });
});
