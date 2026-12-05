'use client';

import { useEffect, useState } from 'react';
import type { KmFactLevelName, KmParentOverview, KmParentSettings } from '@/lib/korrutusmang/types';
import { factKey } from '@/lib/korrutusmang/facts';
import KmFactGrid from './KmFactGrid';
import { parentKorrutusmangClient } from './korrutusmangClient';

const FIELDS: Array<{ key: keyof KmParentSettings; label: string; step: number; hint: string }> = [
  { key: 'capMinutes', label: 'Mänguaeg päevas (min)', step: 1, hint: 'Kehtib mõlemale lapsele.' },
  { key: 'bossPrizeStars', label: 'Valvuri esimene võit (⭐)', step: 0.5, hint: '0 = ei anna tähti.' },
  { key: 'weeklyPrizeStars', label: 'Nädala võitja (⭐)', step: 0.5, hint: 'Võitja peab mängima vähemalt 3 päeval.' },
  { key: 'familyGoalCrowns', label: 'Pere eesmärk (krooni nädalas)', step: 1, hint: 'Mõlema lapse kroonid kokku.' },
  { key: 'familyGoalStars', label: 'Pere eesmärgi auhind (⭐ kummalegi)', step: 0.5, hint: '0 = ei anna tähti.' },
  { key: 'kiurSpeedSeconds', label: 'Kiuri kiire vastuse piir (sekundites)', step: 1, hint: 'Ainult Kiurile. Tehe loetakse selgeks alles siis, kui Kiur on sellele vähemalt korra nii kiiresti vastanud. 0 = kiirust ei arvestata.' }
];

// The parent's Korrutusmäng section. Showing or hiding the game for a child
// is done in Harjutused like every other exercise; here are the time cap
// (and lifting it for today), the prizes, Kiur's speed rule and each child's
// table of facts.
export default function KorrutusmangParentPanel() {
  const [data, setData] = useState<KmParentOverview | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);

  const load = (next: KmParentOverview) => {
    setData(next);
    setDraft(Object.fromEntries(FIELDS.map((field) => [field.key, String(next.settings[field.key])])));
  };

  useEffect(() => {
    void parentKorrutusmangClient.overview().then((result) => {
      if (result.ok) load(result.data);
      else setMessage(result.message);
    });
  }, []);

  const change = async (body: Record<string, unknown>, done: string) => {
    const result = await parentKorrutusmangClient.change(body);
    if (result.ok) {
      load(result.data);
      setMessage(done);
    } else setMessage(result.message);
  };

  const saveSettings = (event: React.FormEvent) => {
    event.preventDefault();
    void change({ action: 'settings', ...Object.fromEntries(FIELDS.map((field) => [field.key, Number(draft[field.key])])) }, 'Seaded salvestatud.');
  };

  if (!data) return <p>{message ?? 'Laadin...'}</p>;

  return (
    <div className='kmg-parent'>
      <p className='pv-hint'>Mängu saab lapsele näidata või peita lehel Harjutused, nagu teisigi harjutusi. Voorude eest saab tähti tavareeglite järgi.</p>
      {message ? <p role='status'>{message}</p> : null}
      {data.children.map((child) => {
        const facts: Record<string, KmFactLevelName> = Object.fromEntries(child.facts.map((fact) => [factKey(fact), fact.level]));
        return (
          <section key={child.learner} className='kmg-parent-child'>
            <h3>{child.name}</h3>
            <p>
              {child.rank.level}. {child.rank.title} · 👑 {child.crowns} · {child.levelsDone} {child.levelsDone === 1 ? 'tase' : 'taset'} läbitud · {child.learnt} {child.learnt === 1 ? 'tehe' : 'tehet'} selge · sel nädalal {child.minutesThisWeek} min
            </p>
            <p>
              Täna mängitud {child.cap.minutesUsed} min, lubatud {child.cap.capMinutes} min{child.cap.lifted ? ' (täna on lisaaeg lubatud)' : child.cap.locked ? ' (tänane aeg on täis)' : ''}.
            </p>
            <div className='parent-action-row'>
              {child.cap.lifted
                ? <button type='button' onClick={() => void change({ action: 'unlift', learner: child.learner }, `${child.name}: tänane piirang taastatud.`)}>Taasta tänane piirang</button>
                : <button type='button' onClick={() => void change({ action: 'lift', learner: child.learner }, `${child.name} võib täna kauem mängida.`)}>Luba täna kauem mängida</button>}
            </div>
            <div className='kmg-parent-grid'>
              <KmFactGrid facts={facts} caption={`${child.name}: tehted`} />
            </div>
          </section>
        );
      })}
      <form className='parent-form parent-task-form' onSubmit={saveSettings}>
        <h3>Seaded</h3>
        {FIELDS.map((field) => (
          <label key={field.key}>
            <span>{field.label}</span>
            <input type='number' inputMode='decimal' min={0} step={field.step} value={draft[field.key] ?? ''} onChange={(event) => setDraft((value) => ({ ...value, [field.key]: event.target.value }))} />
            <small>{field.hint}</small>
          </label>
        ))}
        <div className='parent-action-row'><button type='submit'>Salvesta seaded</button></div>
      </form>
    </div>
  );
}
