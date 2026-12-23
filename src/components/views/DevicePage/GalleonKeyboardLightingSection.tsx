import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from '../../../lib/i18n';
import {
  fetchLightingDevices, previewGalleonStill, saveGalleonStill, setLightingDeviceSaveToDevice,
  type GalleonStillError, type GalleonStillResponse, type LightingDevice,
} from '../../../api/lighting';
import { useTopicCallback } from '../../../hooks/useMultiplexSocket';
import { SettingRow, SettingToggle } from '../../common/SettingRow/SettingRow';
import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { Button } from '../../common/Button/Button';
import { ConfirmModal } from '../../common/ConfirmModal/ConfirmModal';
import { useToast } from '../../common/Toast/Toast';
import { isGalleonDeck } from '../../../lib/galleonDeck';
import { useStreamDecks } from '../../../hooks/useStreamDecks';
import { GALLEON_SAVE_ANCHOR, keyboardCardForDeck } from './galleonKeyboardLighting';
import { GalleonStillPreview } from './GalleonStillPreview';

const SAVE_BLOCKED_KEYS = {
  'foreign-host': 'devices.galleon.saveColors.reason.foreignHost',
  'write-failed': 'devices.galleon.saveColors.reason.writeFailed',
  'write-cap': 'devices.galleon.saveColors.reason.writeCap',
  animated: 'devices.galleon.saveColors.reason.animated',
} as const;

const STILL_ERROR_KEYS: Record<GalleonStillError, string> = {
  'not-connected': 'devices.galleon.saveStill.error.notConnected',
  'saving-off': 'devices.galleon.saveStill.error.notLive',
  'not-live': 'devices.galleon.saveStill.error.notLive',
  blackout: 'devices.galleon.saveStill.error.blackout',
  'all-off': 'devices.galleon.saveStill.error.allOff',
  busy: 'devices.galleon.saveStill.error.busy',
  expired: 'devices.galleon.saveStill.error.expired',
  'foreign-host': 'devices.galleon.saveStill.error.foreignHost',
  'write-cap': 'devices.galleon.saveStill.error.writeCap',
  'write-failed': 'devices.galleon.saveStill.error.writeFailed',
};

const stillErrorKey = (res: GalleonStillResponse | null) =>
  STILL_ERROR_KEYS[res?.error ?? 'write-failed'] ?? STILL_ERROR_KEYS['write-failed'];

type StillPreview = { token: string; keys: NonNullable<GalleonStillResponse['keys']>; colors: string[] };

/**
 * The Galleon page's keyboard lighting group. It lives outside the Stream Deck
 * control gate: the keyboard is lit by the lighting stack whether or not Nexus
 * holds the deck. Renders nothing until the service lists a keyboard card that
 * can save its colors.
 */
export function GalleonKeyboardLightingSection({ serial, className }: { serial: string | null | undefined; /** Wraps the section; the wrapper only exists while the section does. */ className?: string }) {
  const { t } = useTranslation();
  const { push } = useToast();
  const { decks } = useStreamDecks(true);
  const deckKey = decks.filter(isGalleonDeck).map(d => d.serial).join('|');
  const [cards, setCards] = useState<LightingDevice[]>([]);
  // An optimistic value holds until the newest write settles; only that write may roll back.
  const [pending, setPending] = useState<boolean | null>(null);
  const seqRef = useRef(0);
  const mountedRef = useRef(true);
  const [preview, setPreview] = useState<StillPreview | null>(null);
  const [stillError, setStillError] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [saving, setSaving] = useState(false);
  // Set synchronously so a double click cannot start a second capture or write before the re-render.
  const stillBusyRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const load = useCallback(async () => {
    const res = await fetchLightingDevices().catch(() => null);
    if (!mountedRef.current || !res) return;
    setCards(res.devices);
  }, []);

  useEffect(() => { void load(); }, [load]);
  useTopicCallback('lighting', true, () => { void load(); });

  const card = keyboardCardForDeck(cards, serial, deckKey ? deckKey.split('|') : []);
  const checked = pending ?? card?.savedToDevice === true;
  const showsStill = !!card && checked && card.savedToDevice === true && card.savedToDeviceReason === 'animated' && card.saveStillSupported === true;
  // A look that turned static while the preview was open would be overwritten by a stale still.
  useEffect(() => {
    if (showsStill || saving) return;
    setPreview(null);
    setStillError(null);
  }, [showsStill, saving]);

  if (!card?.deviceId) return null;
  const deviceId = card.deviceId;
  const reasonKey = checked && card.savedToDeviceReason && !showsStill ? SAVE_BLOCKED_KEYS[card.savedToDeviceReason] : undefined;

  const openStill = () => {
    if (stillBusyRef.current) return;
    stillBusyRef.current = true;
    setCapturing(true);
    previewGalleonStill(deviceId)
      .catch(() => null)
      .then(res => {
        if (!mountedRef.current) return;
        if (res?.token && res.keys && res.colors && !res.error) {
          setStillError(null);
          setPreview({ token: res.token, keys: res.keys, colors: res.colors });
        } else {
          push({ title: t(stillErrorKey(res)) });
        }
      })
      .finally(() => {
        stillBusyRef.current = false;
        if (mountedRef.current) setCapturing(false);
      });
  };

  const confirmStill = () => {
    if (!preview || stillBusyRef.current) return;
    stillBusyRef.current = true;
    setSaving(true);
    setStillError(null);
    saveGalleonStill(deviceId, preview.token)
      .catch(() => null)
      .then(res => {
        if (!mountedRef.current) return;
        if (res && !res.error) {
          setPreview(null);
          push({ title: t(res.unchanged ? 'devices.galleon.saveStill.unchanged' : 'devices.galleon.saveStill.done') });
        } else if (res?.error === 'not-live') {
          setPreview(null);
          push({ title: t(stillErrorKey(res)) });
        } else {
          setStillError(t(stillErrorKey(res)));
        }
      })
      .finally(() => {
        stillBusyRef.current = false;
        if (mountedRef.current) setSaving(false);
      });
  };

  const onChange = (next: boolean) => {
    const seq = ++seqRef.current;
    setPending(next);
    setLightingDeviceSaveToDevice(deviceId, next)
      .then(res => {
        if (res && !res.error) return;
        throw new Error('save failed');
      })
      .then(() => load())
      .catch(() => {
        if (seq === seqRef.current && mountedRef.current) push({ title: t('devices.galleon.saveColors.failed') });
      })
      .finally(() => {
        if (seq === seqRef.current && mountedRef.current) setPending(null);
      });
  };

  const section = (
    <SettingsSection title={t('devices.galleon.keyboardLighting')}>
      <SettingToggle
        anchorId={GALLEON_SAVE_ANCHOR}
        label={t('devices.galleon.saveColors.label')}
        description={t('devices.galleon.saveColors.description')}
        checked={checked}
        onChange={onChange}
      />
      {reasonKey && <SettingRow description={t(reasonKey)} />}
      {showsStill && (
        <SettingRow label={t('devices.galleon.saveStill.label')} description={t('devices.galleon.saveStill.description')}>
          <Button size="sm" onClick={openStill} loading={capturing} disabled={saving || preview !== null}>
            {t('devices.galleon.saveStill.button')}
          </Button>
        </SettingRow>
      )}
      <ConfirmModal
        open={preview !== null}
        title={t('devices.galleon.saveStill.title')}
        message={t('devices.galleon.saveStill.message')}
        size="wide"
        destructive={false}
        confirmLabel={t(saving ? 'devices.saving' : 'devices.galleon.saveStill.confirm')}
        confirmDisabled={saving}
        cancelDisabled={saving}
        note={stillError ?? undefined}
        // eslint-disable-next-line i18next/no-literal-string -- enum tone value, not user-facing text
        noteTone="critical"
        onConfirm={confirmStill}
        onCancel={() => { setPreview(null); setStillError(null); }}
      >
        {preview && <GalleonStillPreview keys={preview.keys} colors={preview.colors} />}
      </ConfirmModal>
    </SettingsSection>
  );
  return className ? <div className={className}>{section}</div> : section;
}
