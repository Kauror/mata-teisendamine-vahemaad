import Link from 'next/link';
import ResultFilter from '@/app/components/ResultFilter';
import { formatDateTime, formatElapsed } from '@/lib/validation';
import { compactTopicLabel, dayWord, isKirsiAttempt, rewardStatusMessage } from '@/lib/history';
import { KIUR_LENGTH_TOPIC_ID } from '@/lib/kiurMathTopics';
import { formatStars } from '@/lib/formatStars';
import { getStudyReward } from '@/lib/learningPoints';
import { getCanonicalRewardSummary } from '@/lib/server/rewards/projection';
import { resolveCorrectAnswer, resolveCorrectOrder, shouldAppendUnit } from '@/lib/reviewAnswers';
import AnalogClockVisual from '@/app/components/AnalogClockVisual';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type OrderingCard = { id: string; label: string; valueMm: number };
type SavedQuestion = {
  id: string;
  question: string;
  userAnswer: string;
  expectedUnit?: string;
  correctAnswer: number;
  correctAnswers?: number[];
  isCorrect: boolean;
  kind?: 'numeric' | 'ordering' | 'choice';
  orderingCards?: OrderingCard[];
  orderingDirection?: 'asc' | 'desc';
  estonian?: string;
  explanation?: string;
  choiceOptions?: string[];
  image?: string;
  selectedWord?: string;
  correctWord?: string;
  text?: string;
  selectedAnswer?: string;
  correctAnswerText?: string;
  sourceAuthor?: string;
  sourceTitle?: string;
  sourceCollection?: string;
  evidenceText?: string;
  type?: string;
  emoji?: string;
  objectLabel?: string;
  count?: number;
  clockHour?: number;
  clockMinutes?: 0 | 15 | 30 | 45;
};

async function getDb() {
  return (await import('@/lib/db')).default;
}

type AttemptRow = {
  id: number;
  createdAt: string;
  category: string;
  difficulty: string;
  questionCount: number;
  score: number;
  elapsedSeconds: number | null;
  questions: string;
  learner?: string | null;
  subject?: string | null;
  topic?: string | null;
  rewardSettlementStatus?: string | null;
  protocolVersion?: number | null;
};

function safeParseQuestions(raw: string): SavedQuestion[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed as SavedQuestion[] : [];
  } catch {
    return [];
  }
}

function safeParseMetadata(raw: string | null | undefined) {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed as { resolvedCount?: number } : {};
  } catch {
    return {};
  }
}

function CountingHistoryGrid({ question }: { question: SavedQuestion }) {
  if (question.type !== 'counting' || !question.emoji || !question.count) return null;
  return (
    <div className='counting-object-grid' aria-label={`${question.count} ${question.objectLabel ?? 'asja'}`}>
      {Array.from({ length: question.count }, (_, index) => <span key={index}>{question.emoji}</span>)}
    </div>
  );
}

function ClockHistoryVisual({ question }: { question: SavedQuestion }) {
  if (question.clockHour == null || question.clockMinutes == null) return null;
  return (
    <div className='clock-question-visual'>
      <AnalogClockVisual hour={question.clockHour} minutes={question.clockMinutes} />
    </div>
  );
}

export default async function HistoryDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = await getDb();
  const row = db.prepare('SELECT * FROM attempts WHERE id = ? AND deletedAt IS NULL').get(id) as AttemptRow | undefined;

  if (!row) {
    return <main className='container'><div className='card'><p>Testi ei leitud.</p><Link href='/'>Tagasi</Link></div></main>;
  }

  const questions = safeParseQuestions(row.questions);
  // Protocol-v2 rewards live in attempt_reward_components (study + streak + rule);
  // the legacy getStudyReward reads v1-only tables and under-reports the total.
  // Use the canonical component total for v2 so this page agrees with the history
  // list and the actual balance (RTM4-M01).
  const canonicalReward = row.protocolVersion === 2 ? getCanonicalRewardSummary(row.id) : null;
  const reward = canonicalReward ? null : getStudyReward(row.id);
  const remediationSession = db.prepare('SELECT metadataJson FROM remediation_sessions WHERE historyAttemptId = ?').get(row.id) as { metadataJson?: string | null } | undefined;
  const remediationMetadata = safeParseMetadata(remediationSession?.metadataJson);

  const isKirsi = isKirsiAttempt(row.category, row.learner);
  const isRemediation = row.subject === 'kordamine' || row.topic === 'kordamine' || row.category === 'Kordamine';

  const isOldRingPattern = (row.topic === 'ring-ja-ringjoon' || !row.topic) && row.category === 'Mustrid';
  const retryTopic = isOldRingPattern ? 'mustrid' : (row.topic || (isKirsi ? 'arvutamine' : KIUR_LENGTH_TOPIC_ID));
  const retryCategory = (retryTopic === 'ring-ja-ringjoon' || retryTopic === 'mustrid') ? 'Segaharjutus' : row.category;

  const isEnglish = row.subject === 'inglise-keel';
  const isScience = row.subject === 'loodusopetus';
  const isKirsiReading = row.learner === 'kirsi' && row.subject === 'lugemine';
  const isKiurReading = row.learner === 'kiur' && row.subject === 'lugemine';
  const isReading = row.subject === 'lugemine';
  const reviewCtx = { isReading, isKirsiReading, isEnglish, isKirsi };
  const attemptLabel = isScience ? 'Loodusõpetus' : (compactTopicLabel(row.topic, row.category) || row.category);

  const retryParams = new URLSearchParams({
    learner: row.learner || (isKirsi ? 'kirsi' : 'kiur'),
    subject: row.subject || 'matemaatika',
    topic: retryTopic,
    category: retryCategory,
    count: '15',
    seed: String(Date.now())
  });

  const retryHref = isRemediation
    ? (row.learner === 'kirsi' ? '/kirsi' : '/kiur')
    : isEnglish && (row.topic === 'sonavara' || row.topic === 'lisatest')
    ? '/kiur/inglise-keel'
    : isEnglish
    ? '/kiur/inglise-keel/sprint'
    : isScience
    ? '/kiur/loodusopetus'
    : isKiurReading
      ? '/kiur/lugemine'
    : isKirsiReading && row.topic === 'esimene-haalik'
      ? '/kirsi/lugemine/esimene-haalik'
    : isKirsiReading
      ? '/kirsi/lugemine/pilt-ja-sona'
    : `/test?${retryParams.toString()}`;

  return (
    <main className='result-page'>
      <section className='result-shell'>
        <div className='result-top'>
          <Link className='practice-back-button' href='/history'>← Ajalugu</Link>
          <h1>Tulemus</h1>
        </div>
        <section className='result-summary-card'>
          {rewardStatusMessage(row.rewardSettlementStatus) && (
            <p className='result-held-notice' role='status'>{rewardStatusMessage(row.rewardSettlementStatus)}</p>
          )}
          <div className='result-score-row'>
            <p className='result-score'>{row.score} / {row.questionCount} <span>õige</span></p>
            {(reward || canonicalReward) && <span className='result-earned'>+{formatStars(reward ? reward.awardedAmount : canonicalReward!.total)} ⭐</span>}
          </div>
          <p className='result-meta-line'>
            {attemptLabel} · aeg {typeof row.elapsedSeconds === 'number' && Number.isFinite(row.elapsedSeconds) ? formatElapsed(row.elapsedSeconds) : 'puudub'} · {formatDateTime(row.createdAt)}
          </p>
          {reward && (
            <div className='result-meta-grid'>
              <span>Õpiseeria: {reward.streakLength} {dayWord(reward.streakLength)}</span>
              {isRemediation && typeof remediationMetadata.resolvedCount === 'number' && <span>Parandatud: {remediationMetadata.resolvedCount}</span>}
              {reward.streakBonusAwarded && <span>Seeriaboonus: +{formatStars(reward.streakBonusAmount)} ⭐</span>}
              {reward.streakRewards.map((streakReward) => <span key={streakReward.ruleId}>Auhind ({streakReward.thresholdDays} {dayWord(streakReward.thresholdDays)}): +{formatStars(streakReward.amount)} ⭐</span>)}
              {reward.capReached && reward.awardedAmount === 0 && <span>Tänane õppimise punktipiir on täis.</span>}
            </div>
          )}
          {canonicalReward && (canonicalReward.streakBonus > 0 || canonicalReward.ruleRewards.length > 0) && (
            <div className='result-meta-grid'>
              {canonicalReward.streakBonus > 0 && <span>Seeriaboonus: +{formatStars(canonicalReward.streakBonus)} ⭐</span>}
              {canonicalReward.ruleRewards.map((ruleReward) => <span key={ruleReward.componentKey}>Auhind: +{formatStars(ruleReward.amount)} ⭐</span>)}
            </div>
          )}
        </section>

        <ResultFilter wrongCount={questions.filter((q) => !q.isCorrect).length} total={questions.length}>
        {questions.map((q, i) => {
          const order = resolveCorrectOrder(q);
          const correctChoiceAnswer = resolveCorrectAnswer(q, reviewCtx);
          const unit = shouldAppendUnit(q, reviewCtx) ? ` ${q.expectedUnit || ''}` : '';

          const isReadingPair = isKirsiReading && (q.image || q.question.includes('—'));
          const isEnglishPair = isEnglish && (q.estonian || q.question.includes('—'));
          return (
            <article key={q.id || `q-${i}`} className={q.isCorrect ? 'result-review-card correct' : 'result-review-card wrong'}>
              <p className='result-question'>{i + 1}. {isEnglishPair || isReadingPair ? q.question.replace('—', '↔') : q.question}</p>
              <CountingHistoryGrid question={q} />
              <ClockHistoryVisual question={q} />
              {q.kind === 'ordering'
                ? <div className='answer-review-grid'><p className='answer-line'><span>Sinu järjestus:</span> <strong>{q.userAnswer || '—'}</strong></p><p className='answer-line'><span>Õige järjestus:</span> <strong>{order || '—'}</strong></p></div>
                : <div className='answer-review-grid'><p className='answer-line'><span>Sinu vastus:</span> <strong>{q.userAnswer || '—'}{unit}</strong></p><p className='answer-line'><span>Õige vastus:</span> <strong>{correctChoiceAnswer}{unit}</strong></p></div>}
              <p className={q.isCorrect ? 'result-status correct' : 'result-status wrong'}>{q.isCorrect ? 'Õige' : 'Vale vastus'}</p>
              {(isReading || isRemediation) && q.text && (
                <div className='reading-history-detail'>
                  <p>{q.text}</p>
                  {(q.sourceAuthor || q.sourceTitle || q.sourceCollection) && <span>Allikas: {[q.sourceAuthor, q.sourceTitle ? `"${q.sourceTitle}"` : '', q.sourceCollection].filter(Boolean).join(', ')}</span>}
                  {!q.isCorrect && q.evidenceText ? <p><strong>Tekstis oli kirjas:</strong> {q.evidenceText}</p> : null}
                </div>
              )}
              {q.explanation && <p className='answer-line'><span>Selgitus:</span> <strong>{q.explanation}</strong></p>}
            </article>
          );
        })}
        </ResultFilter>

      <div className='result-actions'>
        <Link className='btn' href={retryHref}>{isRemediation ? 'Tagasi' : `Tee ${attemptLabel.toLowerCase()} uuesti`}</Link>
        <Link className='btn chip active' href={row.learner === 'kirsi' || isKirsi ? '/kirsi' : '/kiur'}>Vali uus harjutus</Link>
      </div>
      </section>
    </main>
  );
}
