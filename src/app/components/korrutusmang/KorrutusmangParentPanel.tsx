'use client';

import { useEffect, useState } from 'react';
import type { KmFactLevelName, KmParentOverview, KmParentSettings } from '@/lib/korrutusmang/types';
import { factKey } from '@/lib/korrutusmang/facts';
import KmFactGrid from './KmFactGrid';
import KmParentStats from './KmParentStats';
import { parentKorrutusmangClient } from './korrutusmangClient';

const FIELDS: Array<{ key: keyof KmParentSettings; label: string; step: number; hint: string }> = [
  { key: 'bossPrizeStars', label: 'Valvuri esimene võit (⭐)', step: 0.5, hint: '0 = ei anna tähti.' },
  { key: 'weeklyPrizeStars', label: 'Nädala võitja (⭐)', step: 0.5, hint: 'Võitja peab mängima vähemalt 3 päeval.' },
  { key: 'familyGoalCrowns', label: 'Pere eesmärk (krooni nädalas)', step: 1, hint: 'Mõlema lapse uued kroonid kokku. Sama taseme kordamine uusi kroone ei anna.' },
  { key: 'familyGoalStars', label: 'Pere eesmärgi auhind (⭐ kummalegi)', step: 0.5, hint: '0 = ei anna tähti.' },
  { key: 'kiurSpeedSeconds', label: 'Kiuri kiire vastuse piir (sekundites)', step: 1, hint: 'Ainult Kiurile. Tehe loetakse selgeks alles siis, kui Kiur on sellele vähemalt korra nii kiiresti vastanud. 0 = kiirust ei arvestata.' }
];

// The parent's Korrutusmäng section. Showing or hiding the game for a child
// is done in Harjutused like every other exercise; here are each child's
// statistics and table of facts, the prizes and Kiur's speed rule. There is
// no daily time limit.
export default function KorrutusmangParentPanel() {
  const [data, setData] = useState<KmParentOverview | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [shown, setShown] = useState<string | null>(null);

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

  const selected = data.children.find((child) => child.learner === shown) ?? data.children[0];
  const facts: Record<string, KmFactLevelName> = selected ? Object.fromEntries(selected.facts.map((fact) => [factKey(fact), fact.level])) : {};

  return (
    <div className='kmg-parent'>
      <p className='pv-hint'>Mängu saab lapsele näidata või peita lehel Harjutused, nagu teisigi harjutusi. Voorude eest saab tähti tavareeglite järgi.</p>
      {message ? <p role='status'>{message}</p> : null}
      <div className='pv-chips' role='group' aria-label='Kelle mängu näidata'>
        {data.children.map((child) => (
          <button key={child.learner} type='button' className='pv-chip' aria-pressed={child.learner === selected?.learner} onClick={() => setShown(child.learner)}>
            {child.name}
          </button>
        ))}
      </div>
      {selected ? (
        <section key={selected.learner} className='kmg-parent-child'>
          <h3>{selected.name}</h3>
          <p>
            {selected.rank.level}. {selected.rank.title} · 👑 {selected.crowns} · {selected.levelsDone} {selected.levelsDone === 1 ? 'tase' : 'taset'} läbitud · {selected.learnt} {selected.learnt === 1 ? 'tehe' : 'tehet'} selge
          </p>
          <KmParentStats name={selected.name} stats={selected.stats} />
          <div className='kmg-parent-grid'>
            <KmFactGrid facts={facts} caption={`${selected.name}: tehted`} />
          </div>
        </section>
      ) : null}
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
