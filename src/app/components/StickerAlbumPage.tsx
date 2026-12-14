'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatStars } from '@/lib/formatStars';
import { starWord } from '@/lib/history';
import { useOffline } from '@/app/components/offline/OfflineProvider';
import { readPeekMode } from '@/app/components/usePeekMode';
import { PEEK_READ_ONLY_ACTION_MESSAGE } from '@/lib/peekMode';
import { createRunId } from '@/lib/offline/runnerSession';
import { METRIC_PLACEHOLDER } from '@/lib/metricDisplay';
import { Modal } from '@/app/components/Modal';
import { CHILD_PROFILES } from '@/lib/profiles';
import { ALL_STICKERS, STICKER_PAGES, pageById, type Sticker } from '@/lib/stickers';
import type { Learner } from '@/lib/shared/types';

type AlbumData = {
  // The parent's switch; absent from an older server means on.
  enabled?: boolean;
  balance: number;
  price: number;
  // Absent from an older server: gifting is not offered.
  giftPrice?: number;
  sibling?: { learner: Learner; enabled: boolean; owned: string[] };
  owned: Array<{ stickerId: string; acquiredAt: string; giftedBy?: Learner }>;
};

// The sticker's picture: a drawn one when there is one, else the emoji.
function StickerArt({ sticker, className }: { sticker: Sticker; className: string }) {
  if (sticker.image) {
    // eslint-disable-next-line @next/next/no-img-element -- a small local SVG; next/image adds nothing
    return <img className={`${className} art`} src={sticker.image} alt='' aria-hidden />;
  }
  return <span aria-hidden className={className}>{sticker.emoji}</span>;
}

type Reveal = { sticker: Sticker; pageTitle: string; pageComplete: boolean; balanceAfter: number };

// Kleepsualbum: one album page at a time, with a slot for every sticker. A
// child buys a sticker for the page they are looking at; the new one is shown
// big first, then sits in its slot. No sound (owner decision).
export default function StickerAlbumPage({ learner }: { learner: Learner }) {
  const profile = CHILD_PROFILES[learner];
  const { online } = useOffline();
  const [data, setData] = useState<AlbumData | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [error, setError] = useState('');
  const [pageId, setPageId] = useState(STICKER_PAGES[0].id);
  const [busy, setBusy] = useState(false);
  // One retry key per tap on "Osta kleeps", kept until the purchase succeeds,
  // so a re-tap after a lost response cannot pay twice.
  const [purchaseKey, setPurchaseKey] = useState<string | null>(null);
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const [opened, setOpened] = useState<Sticker | null>(null);
  // Gifting the opened sticker: ask first, then one retry key per gift.
  const [giftAsk, setGiftAsk] = useState(false);
  const [giftKey, setGiftKey] = useState<string | null>(null);
  const [giftError, setGiftError] = useState('');
  const [gifted, setGifted] = useState<{ sticker: Sticker; balanceAfter: number } | null>(null);

  const load = useCallback(() => {
    fetch(`/api/store/album?learner=${learner}`)
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((next: AlbumData) => {
        setData(next);
        setLoadFailed(false);
      })
      .catch(() => setLoadFailed(true));
  }, [learner]);

  useEffect(() => {
    load();
  }, [load]);

  const owned = useMemo(() => new Set(data?.owned.map((row) => row.stickerId) ?? []), [data]);
  const giftedBy = useMemo(() => new Map((data?.owned ?? []).filter((row) => row.giftedBy).map((row) => [row.stickerId, row.giftedBy!])), [data]);
  const sibling = data?.sibling ? CHILD_PROFILES[data.sibling.learner] : null;
  const page = pageById(pageId) ?? STICKER_PAGES[0];
  const pageOwned = page.stickers.filter((sticker) => owned.has(sticker.id)).length;
  const pageFull = pageOwned === page.stickers.length;
  const price = data?.price ?? 0;
  const balance = data?.balance ?? null;
  const missingStars = balance === null ? 0 : Math.max(0, price - balance);
  // The parent turned the album off: nothing to show or buy (owned stickers stay saved).
  const closed = data?.enabled === false;
  const canBuy = online && data !== null && !closed && !pageFull && missingStars === 0 && !busy;

  const buy = async () => {
    if (!canBuy) return;
    if (readPeekMode()) {
      setError(PEEK_READ_ONLY_ACTION_MESSAGE);
      return;
    }
    const key = purchaseKey ?? createRunId();
    setPurchaseKey(key);
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/store/sticker', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ learner, pageId: page.id, clientPurchaseId: key })
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message || 'Ostu ei saanud teha.');
      setPurchaseKey(null);
      setReveal({ sticker: body.sticker, pageTitle: page.title, pageComplete: body.pageComplete, balanceAfter: body.balanceAfter });
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ostu ei saanud teha.');
    } finally {
      setBusy(false);
    }
  };

  const closeOpened = () => {
    setOpened(null);
    setGiftAsk(false);
    setGiftKey(null);
    setGiftError('');
  };

  const giftPrice = data?.giftPrice ?? null;
  // Why the opened sticker cannot be given right now, or null when it can.
  const giftBlocked = (sticker: Sticker): string | null => {
    if (!data?.sibling || giftPrice === null || !sibling) return null;
    if (!data.sibling.enabled) return `${sibling.adessive} on album praegu suletud.`;
    if (data.sibling.owned.includes(sticker.id)) return `${sibling.adessive} on see kleeps juba olemas.`;
    if ((balance ?? 0) < giftPrice) return `Kinkimiseks on vaja ${giftPrice} ⭐.`;
    if (!online) return 'Kinkimiseks on vaja internetiühendust.';
    return null;
  };

  const give = async (sticker: Sticker) => {
    if (busy || giftBlocked(sticker)) return;
    if (readPeekMode()) {
      setGiftError(PEEK_READ_ONLY_ACTION_MESSAGE);
      return;
    }
    const key = giftKey ?? createRunId();
    setGiftKey(key);
    setBusy(true);
    setGiftError('');
    try {
      const res = await fetch('/api/store/sticker-gift', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ learner, stickerId: sticker.id, clientPurchaseId: key })
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message || 'Kinkimine ebaõnnestus.');
      closeOpened();
      setGifted({ sticker, balanceAfter: body.balanceAfter });
      load();
    } catch (err) {
      setGiftError(err instanceof Error ? err.message : 'Kinkimine ebaõnnestus.');
    } finally {
      setBusy(false);
    }
  };

  const buyLabel = data === null
    ? 'Laadin…'
    : pageFull
    ? 'Leht on täis! 🎉'
    : missingStars > 0
      ? `Puudu: ${formatStars(missingStars)} ⭐`
      : busy
        ? 'Avan…'
        : `Osta kleeps · ${price} ⭐`;

  return (
    <main className='store-page album-page'>
      <section className='store-shell' data-accent={profile.accent}>
        <div className='store-top'>
          <Link className='practice-back-button store-back' href={profile.home}>← {profile.name}</Link>
          <h1>Album</h1>
          {balance === null ? (
            <span className='store-balance' aria-label={loadFailed ? 'Tähtede seisu ei saanud laadida' : 'Laadin tähtede seisu'}>⭐ {METRIC_PLACEHOLDER}</span>
          ) : (
            <span className='store-balance' aria-label={`Sul on ${formatStars(balance)} ${starWord(formatStars(balance))}`}>⭐ {formatStars(balance)}</span>
          )}
        </div>

        {loadFailed && <p className='offline-warning' role='status'>Albumit ei saanud laadida. Albumi vaatamiseks ja kleepsude ostmiseks on vaja internetiühendust.</p>}
        {error && <p className='error'>{error}</p>}
        {closed && <p className='offline-warning' role='status'>Kleepsualbum on praegu suletud.</p>}

        {!closed && <>
        <p className='album-total'>Kogutud <strong>{owned.size}/{ALL_STICKERS.length}</strong> kleepsu</p>

        <nav className='album-tabs' aria-label='Albumi lehed'>
          {STICKER_PAGES.map((entry) => {
            const have = entry.stickers.filter((sticker) => owned.has(sticker.id)).length;
            const full = have === entry.stickers.length;
            return (
              <button
                key={entry.id}
                type='button'
                className='album-tab'
                aria-pressed={entry.id === page.id}
                data-full={full}
                aria-label={`${entry.title}, ${have}/${entry.stickers.length}`}
                onClick={() => setPageId(entry.id)}
              >
                <span aria-hidden className='album-tab-emoji'>{entry.emoji}</span>
                <span aria-hidden className='album-tab-count'>{full ? '✓' : `${have}/${entry.stickers.length}`}</span>
              </button>
            );
          })}
        </nav>

        <section className='album-sheet' aria-labelledby='album-page-title' data-full={pageFull} data-family={Boolean(page.family)}>
          <h2 id='album-page-title'>{page.emoji} {page.title} <small>{pageOwned}/{page.stickers.length}</small></h2>
          <ul className='album-grid'>
            {page.stickers.map((sticker, index) => {
              const have = owned.has(sticker.id);
              return (
                <li key={sticker.id}>
                  {have ? (
                    <button
                      type='button'
                      className='album-slot'
                      data-golden={Boolean(sticker.golden)}
                      data-new={reveal?.sticker.id === sticker.id}
                      onClick={() => setOpened(sticker)}
                      aria-label={`${sticker.name}${sticker.golden ? ', kuldne kleeps' : ''}${giftedBy.has(sticker.id) ? `, kingitus ${CHILD_PROFILES[giftedBy.get(sticker.id)!].ablative}` : ''}`}
                    >
                      {giftedBy.has(sticker.id) && <span aria-hidden className='album-slot-gift'>🎁</span>}
                      <StickerArt sticker={sticker} className='album-slot-emoji' />
                      <span className='album-slot-name'>{sticker.name}</span>
                    </button>
                  ) : (
                    <span className='album-slot empty' data-golden={Boolean(sticker.golden)} aria-label={sticker.golden ? 'Tühi koht kuldsele kleepsule' : 'Tühi koht'}>
                      <span aria-hidden className='album-slot-emoji'>{sticker.golden ? '✨' : '?'}</span>
                      <span aria-hidden className='album-slot-name'>{index + 1}</span>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          <button type='button' className='album-buy' disabled={!canBuy} onClick={buy}>{buyLabel}</button>
          {!pageFull && <small className='album-hint'>{page.family ? 'Kleeps tuleb sellele lehele ja on alati uus.' : 'Kleeps tuleb sellele lehele ja on alati uus. Kuldne ✨ on haruldane.'}</small>}
        </section>
        </>}
      </section>

      {reveal && (
        <Modal titleId='sticker-reveal-title' onClose={() => setReveal(null)} className='sticker-reveal' dataAttributes={{ 'data-golden': String(Boolean(reveal.sticker.golden)) }}>
          <h2 id='sticker-reveal-title'>{reveal.sticker.golden ? 'Kuldne kleeps! ✨' : 'Uus kleeps!'}</h2>
          <span className='sticker-reveal-card' aria-hidden><StickerArt sticker={reveal.sticker} className='sticker-reveal-art' /></span>
          <p>{reveal.sticker.name}</p>
          <span className='sticker-reveal-fact'>{reveal.sticker.fact}</span>
          {reveal.pageComplete && <strong className='sticker-reveal-complete'>Leht „{reveal.pageTitle}“ on täis! 🎉</strong>}
          <button type='button' autoFocus onClick={() => setReveal(null)}>Kleebi albumisse</button>
        </Modal>
      )}

      {opened && (
        <Modal titleId='sticker-open-title' onClose={closeOpened} className='sticker-reveal' dataAttributes={{ 'data-golden': String(Boolean(opened.golden)) }}>
          <span className='sticker-reveal-card still' aria-hidden><StickerArt sticker={opened} className='sticker-reveal-art' /></span>
          <h2 id='sticker-open-title'>{opened.name}</h2>
          {giftedBy.has(opened.id) && <span className='sticker-gift-from'>🎁 Kingitus {CHILD_PROFILES[giftedBy.get(opened.id)!].ablative}</span>}
          <span className='sticker-reveal-fact'>{opened.fact}</span>
          {giftError && <p className='error'>{giftError}</p>}
          {sibling && giftPrice !== null && (giftAsk ? (
            <div className='sticker-gift-ask'>
              <strong>Kingid kleepsu „{opened.name}“ {sibling.allative}? See läheb sinu albumist ära ja maksab {giftPrice} ⭐.</strong>
              <div className='sticker-gift-actions'>
                <button type='button' className='sticker-gift-yes' disabled={busy} onClick={() => give(opened)}>{busy ? 'Kingin…' : `Jah, kingi · ${giftPrice} ⭐`}</button>
                <button type='button' className='sticker-gift-no' disabled={busy} onClick={() => setGiftAsk(false)}>Ei</button>
              </div>
            </div>
          ) : (
            <>
              <button type='button' className='sticker-gift-button' disabled={Boolean(giftBlocked(opened))} onClick={() => setGiftAsk(true)}>🎁 Kingi {sibling.allative} · {giftPrice} ⭐</button>
              {giftBlocked(opened) && <small className='album-hint'>{giftBlocked(opened)}</small>}
            </>
          ))}
          <button type='button' autoFocus onClick={closeOpened}>Selge</button>
        </Modal>
      )}

      {gifted && sibling && (
        <Modal titleId='sticker-gifted-title' onClose={() => setGifted(null)} className='sticker-reveal' dataAttributes={{ 'data-golden': String(Boolean(gifted.sticker.golden)) }}>
          <h2 id='sticker-gifted-title'>Kingitud! 🎁</h2>
          <span className='sticker-reveal-card' aria-hidden><StickerArt sticker={gifted.sticker} className='sticker-reveal-art' /></span>
          <p>{gifted.sticker.name} on nüüd {sibling.genitive} albumis.</p>
          <button type='button' autoFocus onClick={() => setGifted(null)}>Tore</button>
        </Modal>
      )}
    </main>
  );
}
