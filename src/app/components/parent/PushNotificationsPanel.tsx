'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParentApi } from './useParentApi';

// "Teavitused" under "See seade": switches phone notifications on for this
// bound device (src/app/api/parent/push/route.ts). Who it reaches follows the
// binding: a child's phone gets that child's 17:00 practice reminder on days
// they have done nothing, a parent device gets "waiting for your decision".

type Binding = 'kiur' | 'kirsi' | 'both';
type PushState = { publicKey: string; thisDevice: string | null; binding: Binding | null; devicesWithNotifications: string[] };
type Support = 'ok' | 'unsupported' | 'ios-browser' | 'denied';

const READY_TIMEOUT_MS = 8000;

function urlBase64ToUint8Array(value: string) {
  const padded = `${value}${'='.repeat((4 - (value.length % 4)) % 4)}`.replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(padded);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

function runsAsApp() {
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function support(): Support {
  if (typeof window === 'undefined') return 'unsupported';
  const ios = /iPhone|iPad/.test(navigator.userAgent);
  if (ios && !runsAsApp()) return 'ios-browser';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return 'ok';
}

async function registration() {
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Rakendus pole veel valmis. Laadi leht uuesti ja proovi siis.')), READY_TIMEOUT_MS))
  ]);
}

function sameKey(subscription: PushSubscription, publicKey: string) {
  const key = subscription.options?.applicationServerKey;
  if (!key) return true;
  const a = new Uint8Array(key);
  const b = urlBase64ToUint8Array(publicKey);
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

export function audienceText(binding: Binding | null) {
  if (binding === 'kiur') return 'Kiur saab kell 17 meeldetuletuse, kui ta pole täna veel midagi harjutanud.';
  if (binding === 'kirsi') return 'Kirsi saab kell 17 meeldetuletuse, kui ta pole täna veel midagi harjutanud.';
  if (binding === 'both') return 'Saad teate, kui laps märgib midagi, mis vajab sinu kinnitust (kodutööd, kontrolltööd).';
  return 'Seo see seade enne teavituste sisselülitamist.';
}

export function PushNotificationsPanel({ binding, onDevicesChange }: { binding: Binding | null; onDevicesChange?: (ids: string[]) => void }) {
  const api = useParentApi();
  const [state, setState] = useState<PushState | null>(null);
  const [supported, setSupported] = useState<Support>('unsupported');
  const [endpoint, setEndpoint] = useState<string | null>(null);

  const apply = useCallback((next: PushState | null) => {
    setState(next);
    if (next) onDevicesChange?.(next.devicesWithNotifications);
  }, [onDevicesChange]);

  useEffect(() => {
    let cancelled = false;
    const s = support();
    setSupported(s);
    void api.getJson<PushState>('/api/parent/push').then((value) => { if (!cancelled) apply(value); }).catch(() => {});
    if (s === 'ok') {
      void registration()
        .then((reg) => reg.pushManager.getSubscription())
        .then((sub) => { if (!cancelled) setEndpoint(sub?.endpoint ?? null); })
        .catch(() => {});
    }
    return () => { cancelled = true; };
  }, [api, apply, binding]);

  const post = useCallback(async (body: Record<string, unknown>) => {
    const response = await api.request('/api/parent/push', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const payload = await response.json().catch(() => ({})) as Partial<PushState> & { message?: string };
    if (!response.ok) throw new Error(payload.message || 'Teavitusi ei saanud muuta.');
    apply(payload as PushState);
  }, [api, apply]);

  const enable = useCallback(() => api.guarded(async () => {
    try {
      if (!state) return;
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setSupported(permission === 'denied' ? 'denied' : 'ok');
        api.setError('Teavitusi ei lubatud. Luba need telefoni seadetes ja proovi uuesti.');
        return;
      }
      const reg = await registration();
      let sub = await reg.pushManager.getSubscription();
      if (sub && !sameKey(sub, state.publicKey)) {
        await sub.unsubscribe();
        sub = null;
      }
      sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(state.publicKey) });
      await post({ subscribe: sub.toJSON() });
      setEndpoint(sub.endpoint);
      api.setNotice('Teavitused on selles seadmes sees.');
    } catch (error) {
      api.setError(error instanceof Error ? error.message : 'Teavitusi ei saanud sisse lülitada.');
    }
  }), [api, post, state]);

  const disable = useCallback(() => api.guarded(async () => {
    try {
      const reg = await registration();
      const sub = await reg.pushManager.getSubscription();
      const gone = sub?.endpoint ?? endpoint;
      if (sub) await sub.unsubscribe().catch(() => false);
      if (gone) await post({ unsubscribe: gone });
      setEndpoint(null);
      api.setNotice('Teavitused on selles seadmes väljas.');
    } catch (error) {
      api.setError(error instanceof Error ? error.message : 'Teavitusi ei saanud välja lülitada.');
    }
  }), [api, endpoint, post]);

  const test = useCallback(() => api.guarded(async () => {
    try {
      await post({ test: true });
      api.setNotice('Proovi-teavitus on teel.');
    } catch (error) {
      api.setError(error instanceof Error ? error.message : 'Proovi-teavitust ei saanud saata.');
    }
  }), [api, post]);

  if (!state) return null;
  const on = Boolean(endpoint && state.thisDevice && state.devicesWithNotifications.includes(state.thisDevice));

  return (
    <div className='push-panel'>
      <h3>Teavitused selles seadmes {on ? '🔔' : ''}</h3>
      <p className='pv-hint'>{audienceText(binding)}</p>
      {supported === 'ios-browser' && <p className='offline-warning' role='alert'>iPhone’is töötavad teavitused ainult avaekraani Harjutaja äpis. Ava see äpp ja lülita teavitused seal sisse.</p>}
      {supported === 'unsupported' && <p className='pv-hint'>See brauser ei toeta teavitusi.</p>}
      {supported === 'denied' && <p className='offline-warning' role='alert'>Teavitused on selle seadme seadetes keelatud. Luba need telefoni seadetes (Harjutaja → Teavitused) ja proovi uuesti.</p>}
      {binding !== null && supported === 'ok' && (
        <div className='pv-chips'>
          {on ? (
            <>
              <button type='button' className='pv-btn' onClick={() => void test()}>Saada proovi-teavitus</button>
              <button type='button' className='pv-btn' data-k='no' onClick={() => void disable()}>Lülita teavitused välja</button>
            </>
          ) : (
            <button type='button' className='pv-btn' data-k='ok' onClick={() => void enable()}>Lülita teavitused sisse</button>
          )}
        </div>
      )}
    </div>
  );
}
