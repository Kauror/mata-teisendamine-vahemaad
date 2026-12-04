'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { findCountry, nameOf, quizCapital } from '@/content/kaardimang/catalog';
import { findCounty } from '@/content/kaardimang/regions';
import type { MapViewData } from '@/content/kaardimang/types';
import type { AnswerFeedback, RoundView } from '@/lib/kaardimang/api';
import MapView, { type MapLabel, type MapPick, type MapPin } from './MapView';
import { answerIdFor, playAreaPaint, playPaint, scoreLine } from './mapAnswers';
import { newActionId, type createKaardimangClient } from './kaardimangClient';

type Props = {
  client: ReturnType<typeof createKaardimangClient>;
  map: MapViewData;
  initialRound: RoundView;
  title: string;
  onPlayAgain: () => void;
  onLeave: () => void;
};

// Older servers sent no total: then every question was in the round.
const totalOf = (round: RoundView) => round.total ?? round.questions.length;
// The map while the next question is on its way: plain, nothing to tap.
const NO_PAINT = () => null;
const NO_FOCUS = () => false;
const NO_LABELS: MapLabel[] = [];
const NO_PINS: MapPin[] = [];

// Mängi: one question at a time over a map that never moves. The server
// grades; this screen only shows the question, sends the tap or button, and
// keeps a resolved question on screen until the child presses "Järgmine".
export default function PlayMode({ client, map, initialRound, title, onPlayAgain, onLeave }: Props) {
  const [round, setRound] = useState(initialRound);
  const [shown, setShown] = useState(Math.min(initialRound.cursor, totalOf(initialRound) - 1));
  const [feedback, setFeedback] = useState<AnswerFeedback | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showSummary, setShowSummary] = useState(initialRound.status === 'completed');
  // A counted competition round's next question comes from …/shown; set when that failed.
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [fetchTry, setFetchTry] = useState(0);

  const total = totalOf(round);
  const question = round.questions[shown];
  const resolved = Boolean(question?.state.resolved);
  const finished = showSummary && Boolean(round.summary);

  // Tell the server the question is on screen: it starts the speed clock and,
  // in a counted competition round, hands the question out only now (audit
  // 4.12 #13), so the reply carries it.
  const markedShown = useRef(new Set<string>());
  useEffect(() => {
    if (finished || resolved || round.status !== 'active' || shown !== round.cursor) return;
    const key = `${round.roundId}:${shown}:${fetchTry}`;
    if (markedShown.current.has(key)) return;
    markedShown.current.add(key);
    const roundId = round.roundId;
    const index = shown;
    void client.shown(roundId, index).then((result) => {
      if (!result.ok) {
        setFetchError(result.error.message);
        return;
      }
      const next = result.data.round;
      if (!next) return;
      // Only fill in a question this screen does not have yet; never step back
      // over an answer that arrived meanwhile.
      setRound((current) => (current.roundId === next.roundId && !current.questions[index] && next.revision >= current.revision ? next : current));
    });
  }, [client, finished, resolved, round.cursor, round.roundId, round.status, shown, fetchTry]);

  const retryFetch = () => {
    setFetchError(null);
    setFetchTry((count) => count + 1);
  };

  const send = useCallback(async (answerId: string) => {
    if (busy || resolved || round.status !== 'active') return;
    setBusy(true);
    setError(null);
    const result = await client.answer(round.roundId, { actionId: newActionId(), revision: round.revision, questionIndex: shown, answerId });
    setBusy(false);
    if (result.ok) {
      setRound(result.data.round);
      setFeedback(result.data.feedback);
      return;
    }
    if (result.error.round) {
      // Another tab moved on: show the newest state of the same round.
      setRound(result.error.round);
      setShown(Math.min(result.error.round.cursor, totalOf(result.error.round) - 1));
      setFeedback(null);
    }
    setError(result.error.message);
  }, [busy, resolved, round, shown, client]);

  const onPick = useCallback((pick: MapPick) => {
    if (!question || question.answering !== 'map') return;
    void send(answerIdFor(question, pick));
  }, [question, send]);

  const next = () => {
    setFeedback(null);
    setError(null);
    setFetchError(null);
    if (shown >= total - 1) setShowSummary(true);
    else setShown(shown + 1);
  };

  const paint = useCallback((feature: { id: string; wp?: string | null; ct?: string | null }) => (question ? playPaint(question, feature) : null), [question]);
  const areaPaint = useCallback((id: string) => (question ? playAreaPaint(question, id) : null), [question]);

  // Nothing on the map names the answer before it is resolved. Afterwards the
  // right place is labelled, and a country's capital is pinned.
  const { labels, pins } = useMemo(() => {
    const labels: MapLabel[] = [];
    const pins: MapPin[] = [];
    if (!question) return { labels, pins };
    // Eesti: the county is named and its keskus pinned once resolved.
    const county = question.correctId && question.targetId ? findCounty(question.targetId) : undefined;
    if (county) {
      const at = map.labels[county.id];
      if (at) labels.push({ id: county.id, text: county.nameEt, x: at[0], y: at[1], room: at[2], strong: true });
      const pin = map.capitals.find((item) => item.id === county.centreId);
      if (pin) {
        pins.push({ id: pin.id, x: pin.x, y: pin.y, tone: 'answer' });
        labels.push({ id: `cap-${pin.id}`, text: county.centreEt, x: pin.x, y: pin.y - 14 * (map.width / 1000), room: 999, strong: true });
      }
    }
    if (question.correctId && question.targetId && (question.targetType === 'country' || question.targetType === 'capital')) {
      const countryId = question.targetId;
      const at = map.labels[countryId] ?? (() => {
        const marker = map.markers.find((item) => item.id === countryId);
        return marker ? [marker.x, marker.y, 0] as [number, number, number] : null;
      })();
      if (at) labels.push({ id: countryId, text: nameOf(countryId), x: at[0], y: at[1], room: at[2], strong: true });
      const country = findCountry(countryId);
      const capital = country ? quizCapital(country) : null;
      const pin = capital ? map.capitals.find((item) => item.id === capital.id) : null;
      if (pin && capital) {
        pins.push({ id: pin.id, x: pin.x, y: pin.y, tone: 'answer' });
        labels.push({ id: `cap-${pin.id}`, text: capital.nameEt, x: pin.x, y: pin.y - 14 * (map.width / 1000), room: 999, strong: true });
      }
    }
    for (const wrong of question.state.wrongIds) {
      const at = map.labels[wrong];
      if (at && question.targetType !== 'continent' && question.targetType !== 'worldPart') labels.push({ id: `wrong-${wrong}`, text: nameOf(wrong), x: at[0], y: at[1], room: at[2] });
    }
    return { labels, pins };
  }, [question, map]);

  if (!question && !finished) {
    // The next question of a counted round is on its way from the server.
    const over = round.status !== 'active';
    return (
      <section className='km-play' aria-label={`${title}: mäng`}>
        <div className='km-card km-question'>
          {/* Not .km-prompt: that is the question itself, which is not here yet. */}
          <div className='km-question-head'>
            <p className='km-wait' role='status'>{over ? 'See mänguvoor on juba lõppenud.' : fetchError ? fetchError : 'Küsimus tuleb…'}</p>
            <p className='km-progress' aria-label={`Küsimus ${Math.min(shown + 1, total)} / ${total}`}>{Math.min(shown + 1, total)} / {total}</p>
          </div>
          {over || fetchError ? (
            <div className='tb-actions'>
              {over ? null : <button type='button' className='tb-button tb-button-primary' onClick={retryFetch}>Proovi uuesti</button>}
              <button type='button' className='tb-button' onClick={onLeave}>Vali teine kaart</button>
            </div>
          ) : null}
        </div>
        <MapView data={map} ariaLabel={`${title} – kaart`} paint={NO_PAINT} areaPaint={NO_PAINT} showAreas={false} uniform={map.id === 'antarctica' || (map.id === 'world' && round.setId !== 'largest')} labels={NO_LABELS} pins={NO_PINS} focusable={NO_FOCUS} nameOf={nameOf} onPick={null} />
      </section>
    );
  }
  if (!question) return null;

  const summary = round.summary;
  // Only the areas the question is about can be tapped: the seas for a sea
  // question, otherwise the oceans (open water elsewhere is just sea).
  const shownMap = map.areas.some((area) => area.kind === 'sea')
    ? { ...map, areas: map.areas.filter((area) => area.kind === (question.targetType === 'sea' ? 'sea' : 'ocean')) }
    : map;
  const options = question.options?.filter((option) => !question.state.removedOptionIds.includes(option.id) || option.id === question.correctOptionId) ?? [];
  const tone = feedback?.questionIndex === shown ? feedback.outcome : null;
  const message = feedback?.questionIndex === shown ? feedback.messageEt : question.state.attempts > 0 && !resolved ? `Proovi veel. ${question.hintEt ?? ''}`.trim() : '';

  return (
    <section className='km-play' aria-label={`${title}: mäng`}>
      {finished && summary ? (
        <div className='km-card km-summary' role='status'>
          <h2>Voor läbi!</h2>
          <p className='km-summary-score'>{scoreLine(summary.correct, summary.total)}</p>
          {round.competition ? <p className='km-comp-points'>🏆 Võistluspunkte selles voorus: <strong>{round.competition.points}</strong></p> : null}
          {summary.firstTryCorrect < summary.correct ? <p className='tb-muted'>Esimese korraga õigesti: {summary.firstTryCorrect}</p> : null}
          {summary.practicedOf > 0 && round.setId !== 'continents' && round.setId !== 'worldParts' && round.setId !== 'oceans' && round.setId !== 'seas' ? (
            <p>{map.id === 'estonia' ? 'Harjutatud maakondi' : 'Harjutatud riike'} {summary.practiced} / {summary.practicedOf}</p>
          ) : null}
          {summary.reviewNames.length ? <p>Järgmine kord võiksid üle vaadata: {summary.reviewNames.join(', ')}</p> : <p>Kõik läks esimese korraga – tubli!</p>}
          <div className='tb-actions'>
            <button type='button' className='tb-button tb-button-primary' onClick={onPlayAgain}>▶ Mängi uuesti</button>
            <button type='button' className='tb-button' onClick={onLeave}>Vali teine kaart</button>
          </div>
        </div>
      ) : (
        <div className='km-card km-question'>
          <div className='km-question-head'>
            <h2 className='km-prompt'>{question.prompt}</h2>
            <p className='km-progress' aria-label={`Küsimus ${shown + 1} / ${total}${round.competition ? `, võistluspunkte ${round.competition.points}` : ''}`}>
              {round.competition ? <span className='km-progress-points'>🏆 {round.competition.points} · </span> : null}{shown + 1} / {total}
            </p>
          </div>
          {question.answering === 'buttons' ? (
            <div className='km-options'>
              {options.map((option) => {
                const state = question.correctOptionId === option.id ? 'correct' : question.wrongOptionIds.includes(option.id) ? 'wrong' : undefined;
                return (
                  <button
                    key={option.id}
                    type='button'
                    className='km-option'
                    data-state={state}
                    disabled={busy || resolved || question.state.removedOptionIds.includes(option.id)}
                    onClick={() => void send(option.id)}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          ) : null}
          {/* Empty until there is something to say: the prompt already says what to do. */}
          <p className='km-feedback' role='status' aria-live='polite' data-tone={tone ?? undefined} data-empty={message ? undefined : 'true'}>
            {message ? `${tone === 'correct' ? '✓ ' : tone === 'revealed' ? '→ ' : ''}${message}` : null}
          </p>
          {error ? <p className='km-error' role='alert'>{error}</p> : null}
          {resolved ? (
            <div className='tb-actions'>
              <button type='button' className='tb-button tb-button-primary' onClick={next} autoFocus>
                {shown >= total - 1 ? 'Vaata tulemust' : 'Järgmine'}
              </button>
            </div>
          ) : null}
        </div>
      )}
      <MapView
        data={shownMap}
        ariaLabel={`${title} – kaart`}
        paint={paint}
        areaPaint={areaPaint}
        showAreas={question.targetType === 'ocean' || question.targetType === 'sea'}
        uniform={map.id === 'antarctica' || (map.id === 'world' && round.setId !== 'largest')}
        labels={labels}
        pins={pins}
        focusable={(id) => !finished && question.answering === 'map' && (map.features.some((feature) => feature.id === id && (feature.role === 't' || question.targetType !== 'country')) || map.markers.some((marker) => marker.id === id))}
        nameOf={nameOf}
        onPick={!finished && question.answering === 'map' && !resolved && !busy ? onPick : null}
      />
    </section>
  );
}
