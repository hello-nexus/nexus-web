import { useEffect } from 'react';
import { useToastSafe } from '../components/common/Toast/Toast';
import { onLibraryRestorePending } from '../api/libraryNotice';
import { useTranslation } from '../lib/i18n';

/** One toast for every profile action the service refuses while the previous account's profiles are still being restored. */
export function LibraryRestoreNotice() {
  const { t } = useTranslation();
  const { push } = useToastSafe();
  useEffect(
    () => onLibraryRestorePending(() => push({ title: t('profile.library.restorePending') })),
    [push, t],
  );
  return null;
}
