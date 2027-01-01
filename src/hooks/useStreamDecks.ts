import { useCallback, useEffect, useRef, useState } from 'react';
import { getStreamDecks, updateStreamDeck, type StreamDeckInfoScreen, type StreamDeckPageKeys, type StreamDeckRingLighting, type StreamDeckSummary } from '../api/streamdeck';
import { isLocalhostUnreachable } from '../api/service';
import { useTopicCallback } from './useMultiplexSocket';

/**
 * Detected + persisted physical Stream Decks. Desktop-only: the caller's
 * `enabled` flag must already be gated to the locally-served desktop
 * dashboard (see the surface check in DeckSettings/StreamDeckDevicePage) -
 * this hook additionally refuses to fetch on a phone/relay origin so a
 * misused call site still can't leak /streamdeck/* traffic off a paired
 * phone or kiosk session.
 */
export function useStreamDecks(enabled: boolean) {
  const active = enabled && !isLocalhostUnreachable();
  const [decks, setDecks] = useState<StreamDeckSummary[]>([]);
  const [loaded, setLoaded] = useState(false);
  const mountedRef = useRef(true);

  const refresh = useCallback(async () => {
    const data = await getStreamDecks();
    if (!mountedRef.current) return;
    setDecks(data);
    setLoaded(true);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    if (!active) { setDecks([]); setLoaded(false); return; }
    void refresh();
    return () => { mountedRef.current = false; };
  }, [active, refresh]);

  useTopicCallback('streamdeck', active, () => {
    void refresh();
  });

  const rename = useCallback(async (serial: string, name: string) => {
    setDecks(prev => prev.map(d => (d.serial === serial ? { ...d, name } : d)));
    const ok = await updateStreamDeck(serial, { name });
    if (!ok) await refresh();
    return ok;
  }, [refresh]);

  const setBrightness = useCallback(async (serial: string, brightness: number) => {
    setDecks(prev => prev.map(d => (d.serial === serial ? { ...d, brightness } : d)));
    const ok = await updateStreamDeck(serial, { brightness });
    if (!ok) await refresh();
    return ok;
  }, [refresh]);

  const setOrientation = useCallback(async (serial: string, orientation: number) => {
    setDecks(prev => prev.map(d => (d.serial === serial ? { ...d, orientation } : d)));
    const ok = await updateStreamDeck(serial, { orientation });
    if (!ok) await refresh();
    return ok;
  }, [refresh]);

  const setSleepAfterSeconds = useCallback(async (serial: string, sleepAfterSeconds: number) => {
    setDecks(prev => prev.map(d => (d.serial === serial ? { ...d, sleepAfterSeconds } : d)));
    const ok = await updateStreamDeck(serial, { sleepAfterSeconds });
    if (!ok) await refresh();
    return ok;
  }, [refresh]);

  const setSleepWhenLocked = useCallback(async (serial: string, sleepWhenLocked: boolean) => {
    setDecks(prev => prev.map(d => (d.serial === serial ? { ...d, sleepWhenLocked } : d)));
    const ok = await updateStreamDeck(serial, { sleepWhenLocked });
    if (!ok) await refresh();
    return ok;
  }, [refresh]);

  const setInfoScreen = useCallback(async (serial: string, infoScreen: StreamDeckInfoScreen) => {
    setDecks(prev => prev.map(d => (d.serial === serial ? { ...d, infoScreen } : d)));
    const ok = await updateStreamDeck(serial, { infoScreen });
    if (!ok) await refresh();
    return ok;
  }, [refresh]);

  /** '' restores the default background. */
  const setDialScreenBackground = useCallback(async (serial: string, dialScreenBackground: string) => {
    setDecks(prev => prev.map(d => (d.serial === serial ? { ...d, dialScreenBackground: dialScreenBackground || null } : d)));
    const ok = await updateStreamDeck(serial, { dialScreenBackground });
    if (!ok) await refresh();
    return ok;
  }, [refresh]);

  /** '' removes the image. */
  const setDialScreenBackgroundImage = useCallback(async (serial: string, dialScreenBackgroundImage: string) => {
    setDecks(prev => prev.map(d => (d.serial === serial ? { ...d, dialScreenBackgroundImage: dialScreenBackgroundImage || null } : d)));
    const ok = await updateStreamDeck(serial, { dialScreenBackgroundImage });
    if (!ok) await refresh();
    return ok;
  }, [refresh]);

  const setDialScreenSplit = useCallback(async (serial: string, dialScreenSplit: boolean) => {
    setDecks(prev => prev.map(d => (d.serial === serial ? { ...d, dialScreenSplit } : d)));
    const ok = await updateStreamDeck(serial, { dialScreenSplit });
    if (!ok) await refresh();
    return ok;
  }, [refresh]);

  const setPageKeys = useCallback(async (serial: string, pageKeys: StreamDeckPageKeys) => {
    setDecks(prev => prev.map(d => (d.serial === serial ? { ...d, pageKeys } : d)));
    const ok = await updateStreamDeck(serial, { pageKeys });
    if (!ok) await refresh();
    return ok;
  }, [refresh]);

  const setRingLighting = useCallback(async (serial: string, ringLighting: StreamDeckRingLighting) => {
    setDecks(prev => prev.map(d => (d.serial === serial ? { ...d, ringLighting } : d)));
    const ok = await updateStreamDeck(serial, { ringLighting });
    if (!ok) await refresh();
    return ok;
  }, [refresh]);

  const setRingShowLevel = useCallback(async (serial: string, ringShowLevel: boolean) => {
    setDecks(prev => prev.map(d => (d.serial === serial ? { ...d, ringShowLevel } : d)));
    const ok = await updateStreamDeck(serial, { ringShowLevel });
    if (!ok) await refresh();
    return ok;
  }, [refresh]);

  return {
    decks, loaded, rename, setBrightness, setOrientation, setSleepAfterSeconds, setSleepWhenLocked, setInfoScreen,
    setDialScreenBackground, setDialScreenBackgroundImage, setDialScreenSplit, setPageKeys, setRingLighting, setRingShowLevel, refresh,
  };
}
