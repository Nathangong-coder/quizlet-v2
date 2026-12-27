'use server';

import { auth } from '@/auth';
import { prisma } from '@/lib/db';
import { generateJson, generateJsonWithMeta, resolveTaskModel, AiGenerationError } from '@/lib/ai/generate';
import {
  MULTIPLE_CHOICE_PROMPT,
  GRADE_SHORT_ANSWER_PROMPT,
  MC_FEEDBACK_PROMPT,
  ANNOTATION_PROMPT,
  TRUE_FALSE_PROMPT,
} from '@/lib/ai/prompts/registry';
import {
  MultipleChoiceOptionsSchema,
  MultipleChoiceOptions,
  ShortAnswerGradeSchema,
  ShortAnswerGradeWithAnalysisSchema,
  MultipleChoiceFeedbackSchema,
  AnnotationSchema,
  MultipleChoiceKlpSchema,
  TrueFalseStatementSchema,
} from '@/lib/ai/schemas';
import { overallQuizScore } from '@/lib/quiz/scoring';
import { revalidatePath } from 'next/cache';
import { QuizSetup } from '@/lib/quiz/setup';
import { recordStudyEvent } from '@/lib/memory/record';
import { normalizeLatency } from '@/lib/memory/latency';
import { safeProfileBlock } from '@/lib/ai/context';
import { ActionResult } from '@/types/action';
import { SessionInsightSchema, type SessionInsight } from '@/lib/memory/insight';
import { ensureKlpsReady } from '@/actions/klp';
import { parseOptionCache, resolveDistractorProvenance, type ParsedOptions, type Corruption } from '@/lib/quiz/options';
import { pickTfVariant } from '@/lib/quiz/coin-flip';
import {
  buildAnalysisWrites,
  type ErrorTagDraft,
  type KlpResultDraft,
} from '@/lib/analysis/persist';
import { toStudySource } from '@/lib/quiz/mode';
import { createAnswerWithAnalysis } from '@/lib/analysis/write-answer';
import type { StudySource } from '@/lib/memory/scoring';
import { toStoredTags, deriveTagScores, REPEAT_WINDOW_ATTEMPTS, type RawTagRow } from '@/lib/errors/derive';
import { loadAnsweredAttemptIds } from '@/lib/quiz/history';
import { loadGradingContext, promptViewOf } from '@/lib/quiz/grading-context';
import { gradeWithOneRetry, unknownValueOf } from '@/lib/quiz/grade-retry';
import { gradeMaxOutputTokens } from '@/lib/analysis/output-cap';
import { getUserTuning } from '@/lib/tuning/store';
import { MC_TF_MAGNITUDE } from '@/lib/errors/bands';
import { cardsForMe } from '@/lib/lessons/mine';
import { readableSetWhere } from '@/lib/sets/visibility';
// Used only by `discardSkippedQuizAttempt` at the bottom of this file: the
// skipped-quiz discard reuses the erasure machinery rather than deleting rows
// itself, so the attempt, its session and its questions all go the same way
// "reset this quiz" sends them.
import { executeErasure } from '@/lib/memory/erase-execute';

/**
 * Fisher-Yates. The correct answer must not sit in a predictable slot — the
 * v2 prompt asks the model to name distractors, not place them, so shuffling
 * is on us. Not applied to the legacy v1 path: those options already come
 * back in the model's chosen order and existing tests assert on that order.
 */
function shuffle<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Why a binary-mode answer's drafts came up empty (or, for a correct answer,
 * whether crediting actually resolved anything). Distinguishes two different
 * reasons for zero rows that must NOT be conflated into one `analyzed`
 * bucket: an answer that legitimately has nothing to attribute BY DESIGN
 * (`deliberate_none`) versus one where attribution was attempted and failed
 * for a data reason (`unattributable`) — a legacy v1 cache row, a v2
 * distractor missing provenance, or a `sourceKlpId`/target that no longer
 * resolves after a mid-attempt card edit superseded the live KLP set.
 */
type Attribution = 'attributed' | 'deliberate_none' | 'unattributable';

/**
 * Analysis drafts for a binary-mode answer, with NO AI call.
 *
 * Everything needed is already on the QuizQuestion row: the generator recorded
 * which KLP each distractor corrupts and how, so a wrong pick diagnoses itself.
 *
 * `targetKlpIds` are the KLPs the QUESTION tested — a correct answer credits
 * all of them, but a wrong answer implicates ONLY the one the learner actually
 * chose. Rejecting the other distractors carries no information, because the
 * correct answer was rejected too.
 */
function binaryModeDrafts(input: {
  mode: StudySource;
  isCorrect: boolean;
  klps: { id: string; weight: number }[];
  targetKlpIds: string[];
  /** The KLP the chosen wrong answer corrupts, when known. */
  failedKlpId: string | null;
  corruption: Corruption | null;
  /**
   * True when the caller already knows there is nothing to attribute BY
   * DESIGN, not because attribution failed — TF where the learner rejected
   * the real (uncorrupted) statement. Rejecting a true statement is
   * second-guessing, not a knowledge gap, so it is a clean `deliberate_none`
   * (zero rows, but nothing went wrong — maps to `analysisStatus: 'analyzed'`).
   * Do NOT set this for an unscored answer (no `QuizQuestion` row / no answer
   * key) — that IS a missing-data case and must fall through to
   * `unattributable` (-> `no_provenance`), the same as a v1 MC cache row, or
   * Spec 3's denominator would count an unevaluated answer as "analyzed and
   * clean". Ignored when `isCorrect` is true.
   */
  deliberateEmpty?: boolean;
}): { klpResults: KlpResultDraft[]; errorTags: ErrorTagDraft[]; attribution: Attribution } {
  const refOf = (id: string) => input.klps.findIndex((k) => k.id === id);

  if (input.isCorrect) {
    const klpResults = input.targetKlpIds
      .map(refOf)
      .filter((ref) => ref >= 0)
      // `correct`, not `passed`: the alias is read-only from v4 (Spec 5 D1).
      // buildAnalysisWrites normalises it too, so this is the draft saying
      // what it means rather than the only guard.
      .map((klpRef) => ({ klpRef, status: 'correct' as const }));
    // A correct answer whose targets resolve to nothing is the SAME failure
    // as a wrong pick with no provenance, just wearing a different hat — most
    // often the mid-attempt-edit case, where every id the question was
    // generated against has since been superseded.
    return { klpResults, errorTags: [], attribution: klpResults.length > 0 ? 'attributed' : 'unattributable' };
  }

  if (input.deliberateEmpty) {
    return { klpResults: [], errorTags: [], attribution: 'deliberate_none' };
  }

  // Wrong, and nothing tells us WHICH proposition failed: no QuizQuestion
  // row, a v1 cache row, or a v2 distractor missing provenance. Record no
  // claim rather than an invented one.
  if (!input.failedKlpId) {
    return { klpResults: [], errorTags: [], attribution: 'unattributable' };
  }

  const klpRef = refOf(input.failedKlpId);
  // The id was real at generation time but no longer resolves against the
  // CURRENT live KLP set — a mid-attempt card edit superseded it.
  if (klpRef < 0) return { klpResults: [], errorTags: [], attribution: 'unattributable' };

  // Spec 5 §2: the distractor's persisted corruption IS the verdict. It is one
  // of CORRUPTIONS ⊂ KLP_VERDICTS (a test pins the inclusion), so the row says
  // `inversion`, not the flattened `failed`, and the results page reads
  // "Inverted:" through labelForKlpStatus. The error tag carries the same
  // token as its type. Without a corruption (a row that knows WHICH point but
  // not HOW — an older TF statement) the point still failed; only the shape
  // of the failure is unknown, so the row is `failed` and no tag is invented.
  if (!input.corruption) {
    return { klpResults: [{ klpRef, status: 'failed' }], errorTags: [], attribution: 'attributed' };
  }

  return {
    klpResults: [{ klpRef, status: input.corruption }],
    errorTags: [
      {
        dimension: 'accuracy',
        type: input.corruption,
        klpRef,
        magnitude: MC_TF_MAGNITUDE,
      },
    ],
    attribution: 'attributed',
  };
}

/**
 * Freezes the question as asked, with its KLP provenance. Spec 2 reads this to
 * diagnose a wrong pick with no grading call. Upsert because a user may
 * navigate back to a question before submitting. No-op without an attemptId
 * (e.g. the printable-quiz path, which has no attempt) OR when attemptId
 * doesn't belong to this user — `cardId` ownership is checked by the caller,
 * but `attemptId` is client-supplied too, and previously reached the upsert
 * unchecked, letting a caller plant a QuizQuestion row keyed to someone
 * else's attempt.
 *
 * Bookkeeping only: a failure here must never fail option generation, so
 * callers wrap this in try/catch and swallow — the ownership no-op follows
 * the same contract, silently skipping rather than throwing.
 */
async function recordQuizQuestion(
  attemptId: string | undefined,
  cardId: string,
  parsed: ParsedOptions,
  userId: string,
  /**
   * The model whose options these are. Known on both paths: a fresh generation
   * resolves it, and a cache hit is keyed on `QuizOptionCache.cardId_model`, so
   * the cached row's model IS the model that wrote those distractors.
   */
  model?: string,
): Promise<void> {
  if (!attemptId) return;
  const attempt = await prisma.quizAttempt.findFirst({
    where: { id: attemptId, userId },
    select: { id: true },
  });
  if (!attempt) return;
  const targetKlpIds = Array.from(
    new Set(parsed.options.map((o) => o.sourceKlpId).filter((id): id is string => Boolean(id))),
  );
  const card = await prisma.card.findUnique({
    where: { id: cardId },
    select: { klpVersion: true },
  });
  const data = {
    options: parsed.options as unknown as object,
    targetKlpIds,
    // Pinned: a question already asked keeps the version it was asked under,
    // even if the card is edited mid-attempt.
    klpVersion: card?.klpVersion ?? 0,
    // Omitted rather than nulled when unknown, so an upsert cannot erase an
    // attribution a previous write already established.
    ...(model ? { model } : {}),
  };
  await prisma.quizQuestion.upsert({
    where: { attemptId_cardId_mode: { attemptId, cardId, mode: 'multiple-choice' } },
    create: { attemptId, cardId, mode: 'multiple-choice', ...data },
    update: data,
  });
}

export async function getOrGenerateMultipleChoiceOptions(
  cardId: string,
  attemptId?: string,
): Promise<ActionResult<{ cardId: string; options: string[]; correctAnswer: string; cacheHit: boolean; model: string }>> {
  if (!cardId) return { success: false, error: 'Card ID is required' };
  const session = await auth();
  if (!session?.user?.id) return { success: false, error: 'Unauthorized' };

  try {
    // Resolved BEFORE generation: which credential/model will actually serve
    // is unknowable up front (the pool rotates LRU-first and fails over on
    // error), but the user's configured intent — their primary credential's
    // model, right now — is, and that's a deterministic, honest cache key.
    // `null` means no usable credential; `generateJson` below will fail with
    // the same `no_credentials` error, so we skip the cache read/write and
    // let that happen rather than caching under a null key.
    // Owner check FIRST, before the cache read. `cardId` is client-supplied;
    // an unscoped load let any authenticated user read another account's card
    // and — via ensureKlpsReady -> extractKlpsForCards — write to their KLP
    // rows. The check must precede the cache short-circuit, or a foreign card
    // with a warm cache still leaks its options.
    const card = await prisma.card.findFirst({
      where: { id: cardId, set: { userId: session.user.id } },
    });
    if (!card) return { success: false, error: 'Card not found' };

    const model = await resolveTaskModel(session.user.id, 'distractors');

    if (model) {
      const cached = await prisma.quizOptionCache.findUnique({
        where: { cardId_model: { cardId, model } },
      });

      const parsedCache = cached ? parseOptionCache(cached.options) : null;
      if (parsedCache) {
        try {
          await recordQuizQuestion(attemptId, cardId, parsedCache, session.user.id, model);
        } catch (recordErr) {
          console.error('recordQuizQuestion failed (cache hit):', recordErr);
        }
        return {
          success: true,
          data: {
            cardId,
            options: parsedCache.options.map((o) => o.text),
            correctAnswer: parsedCache.correctAnswer,
            cacheHit: true,
            model,
          },
        };
      }
    }

    // Readability-scoped: these sibling cards become MC distractors, so an
    // unguarded fetch hands a caller the full contents of any set by id.
    const set = await prisma.set.findFirst({
      where: { id: card.setId, ...readableSetWhere(session.user.id) },
      include: { cards: true },
    });
    if (!set) return { success: false, error: 'Set not found' };

    const profileBlock = await safeProfileBlock(session.user.id, card.setId, 'MC distractors');

    const klps = await ensureKlpsReady(session.user.id, cardId);

    let optionsJson: unknown;

    if (klps.length > 0) {
      // ATTRIBUTION: already recorded, by a different route. `model` here
      // comes from `resolveTaskModel` above, keys `QuizOptionCache.cardId_model`
      // and is passed to `recordQuizQuestion`, so both the cache row and the
      // QuizQuestion carry it. Switching to generateJsonWithMeta would give a
      // second source of truth for the same fact.
      const generated = await generateJson({
        userId: session.user.id,
        task: 'distractors',
        prompt: MULTIPLE_CHOICE_PROMPT.build({
          card,
          siblingCards: set.cards,
          profileBlock,
          klps: klps.map((k, ref) => ({ ref, text: k.text, kind: k.kind })),
        }),
        schema: MultipleChoiceKlpSchema,
      });

      optionsJson = {
        v: 2,
        correctAnswer: generated.correctAnswer,
        options: shuffle([
          { text: generated.correctAnswer, correct: true },
          ...generated.distractors.map((d) => ({
            text: d.text,
            correct: false,
            // Map ref -> real id here. The model never saw the cuid.
            sourceKlpId: klps[d.klpRef]?.id,
            corruption: d.corruption,
          })),
        ]),
      };
    } else {
      // No KLPs (no credential, or extraction failed): legacy prompt, legacy
      // v1 shape. The quiz still works; it just isn't diagnosable.
      // ATTRIBUTION: as above — `model` from `resolveTaskModel` keys the cache
      // row and reaches QuizQuestion via `recordQuizQuestion`.
      const legacy = await generateJson({
        userId: session.user.id,
        task: 'distractors',
        prompt: MULTIPLE_CHOICE_PROMPT.build({ card, siblingCards: set.cards, profileBlock }),
        schema: MultipleChoiceOptionsSchema,
      });
      optionsJson = legacy;
    }

    // `generateJson` above resolves against the exact same candidate pool as
    // `resolveTaskModel` did; if that pool were empty, it would have thrown
    // AiGenerationError before this point. So `model` is guaranteed non-null
    // here even though its static type is still `string | null` — the guard
    // below is defensive documentation, not an expected runtime path.
    if (!model) {
      throw new Error('unreachable: generation succeeded with no resolvable model');
    }

    // `upsert`, not `create`: two concurrent generations for the same card
    // would otherwise race on the `cardId_model` unique constraint and the
    // loser would surface as "Failed to generate quiz options."
    await prisma.quizOptionCache.upsert({
      where: { cardId_model: { cardId, model } },
      create: { cardId, model, options: optionsJson as any },
      update: { options: optionsJson as any },
    });

    const parsed = parseOptionCache(optionsJson)!;
    try {
      await recordQuizQuestion(attemptId, cardId, parsed, session.user.id, model);
    } catch (recordErr) {
      console.error('recordQuizQuestion failed (fresh generation):', recordErr);
    }

    return {
      success: true,
      data: {
        cardId,
        options: parsed.options.map((o) => o.text),
        correctAnswer: parsed.correctAnswer,
        cacheHit: false,
        model,
      },
    };
  } catch (err) {
    if (err instanceof AiGenerationError) {
      return { success: false, error: err.detail.title, detail: err.detail };
    }
    console.error('Quiz generation error:', err);
    return { success: false, error: 'Failed to generate quiz options.' };
  }
}

export async function startQuizAttempt(
  setId: string,
  modes: ('multiple-choice' | 'short-answer' | 'matching' | 'true-false')[],
  setup: QuizSetup,
  questionCount?: number,
  timerSeconds?: number
): Promise<ActionResult<{ attemptId: string; cardIds: string[]; sessionId: string }>> {
  const session = await auth();
  if (!session?.user?.id) return { success: false, error: 'Unauthorized' };

  try {
    // Readability-scoped. This was the shape Spec 2b explicitly declined to
    // patch in isolation — the set page had the same hole, so fixing one call
    // site would have been inconsistent rather than a fix. Both are fixed now.
    // Not-found, never forbidden: a distinguishable error would confirm to an
    // id-prober that a private set exists.
    const set = await prisma.set.findFirst({
      where: { id: setId, ...readableSetWhere(session.user.id) },
      include: {
        cards: {
          // Cards this learner left out of the set are not asked.
          where: cardsForMe(session.user.id),
          include: {
            categoryAssignments: { include: { category: true } },
            progress: { where: { userId: session.user.id } }
          }
        }
      },
    });
    if (!set) return { success: false, error: 'Set not found' };

    const quizAnswers = await prisma.quizAnswer.findMany({
      where: { userId: session.user.id, card: { setId } },
    });

    const enrichedCards = set.cards.map(card => ({
      ...card,
      starred: card.progress[0]?.starred || false,
      categoryIds: card.categoryAssignments.map(ca => ca.categoryId),
    }));

    const { filterQuizCards } = await import('@/lib/quiz/setup');
    const filteredCards = filterQuizCards(enrichedCards, setup, quizAnswers);

    if (filteredCards.length === 0) {
      return { success: false, error: 'No cards match the selected filters.' };
    }

    // Strict validation for Starred/Failed only
    if (setup.starredOnly && filteredCards.length < (setup.questionCount || 1)) {
      return { success: false, error: 'Error: not enough starred flashcards' };
    }

    if (setup.failedOnly && filteredCards.length < (setup.questionCount || 1)) {
      return { success: false, error: 'Error: not enough previously failed flashcards' };
    }

    const targetCount = Math.min(setup.questionCount || questionCount || set.cards.length, filteredCards.length);

    const selectedIds = filteredCards
      .sort(() => Math.random() - 0.5)
      .slice(0, targetCount)
      .map(c => c.id);

    // A StudySession envelope and the QuizAttempt are created together so an
    // attempt can never exist without one — the activity feed reads sessions,
    // so an orphaned attempt would be invisible there.
    const { attempt, sessionId } = await prisma.$transaction(async (tx) => {
      const createdSession = await tx.studySession.create({
        data: {
          userId: session.user.id,
          setId,
          kind: 'quiz',
          itemCount: selectedIds.length,
          categoryIds: setup.categoryIds ?? undefined,
        },
      });
      const createdAttempt = await tx.quizAttempt.create({
        data: {
          userId: session.user.id,
          setId,
          sessionId: createdSession.id,
          mode: modes[0] || 'multiple-choice', // Primary mode for legacy support
          selectedCardIds: selectedIds,
          questionMode: modes as any, // Store the full array
          questionCount: setup.questionCount ?? questionCount ?? selectedIds.length,
          promptSide: setup.promptSide,
          categoryIds: setup.categoryIds,
          starredOnly: setup.starredOnly,
          failedOnly: setup.failedOnly,
          printable: setup.printable,
        },
      });
      return { attempt: createdAttempt, sessionId: createdSession.id };
    });
    return { success: true, data: { attemptId: attempt.id, cardIds: selectedIds, sessionId } };
  } catch (error) {
    console.error('Error in startQuizAttempt:', error);
    return { success: false, error: `Failed to start quiz: ${error instanceof Error ? error.message : 'Unknown error'}` };
  }
}

export async function submitMultipleChoiceAnswer(input: {
  attemptId: string;
  cardId: string;
  selectedOption: string;
  correctAnswer: string;
  latencyMs?: number;
  /** Spec 6: the learner's 1-4 belief, rated after choosing and before
   *  submit. Forwarded untouched — `recordStudyEvent` is the gate. */
  selfRating?: number;
}): Promise<ActionResult<{ isCorrect: boolean; score: number; feedback?: string }>> {
  const session = await auth();
  if (!session?.user?.id) return { success: false, error: 'Unauthorized' };

  const isCorrect = input.selectedOption.trim().toLowerCase() === input.correctAnswer.trim().toLowerCase();
  const score = isCorrect ? 100 : 0;

  try {
    const attempt = await prisma.quizAttempt.findFirst({
      where: { id: input.attemptId, userId: session.user.id },
      select: { sessionId: true },
    });
    // The owner-scoped lookup above was previously never checked: a foreign
    // attemptId still fell through and deleted/inserted rows on that attempt.
    if (!attempt) return { success: false, error: 'Attempt not found' };

    let feedback = isCorrect ? 'Correct!' : 'Incorrect.';
    // NULL unless AI feedback actually succeeded: the default Correct!/Incorrect.
    // string below is written in TypeScript and has no model behind it.
    let feedbackModel: string | null = null;

    const card = await prisma.card.findUnique({ where: { id: input.cardId } });
    if (card) {
      try {
        const prompt = MC_FEEDBACK_PROMPT.build({ card, selected: input.selectedOption, correct: input.correctAnswer });
        const { value: aiResult, meta } = await generateJsonWithMeta({
          userId: session.user.id,
          task: 'distractors',
          prompt,
          schema: MultipleChoiceFeedbackSchema,
        });
        feedback = aiResult.feedback;
        feedbackModel = meta.model;
      } catch (aiErr) {
        // AI feedback is a nice-to-have here; the default Correct!/Incorrect.
        // string above already covers the case (e.g. no credential saved).
        console.error('MC feedback generation failed:', aiErr);
      }
    }

    // Diagnose the wrong pick with NO AI call: the generator already recorded
    // which KLP each distractor corrupts and how, on the QuizQuestion row.
    const question = await prisma.quizQuestion.findUnique({
      where: { attemptId_cardId_mode: { attemptId: input.attemptId, cardId: input.cardId, mode: 'multiple-choice' } },
    });
    const parsed = question?.options
      ? parseOptionCache({ v: 2, correctAnswer: input.correctAnswer, options: question.options })
      : null;
    const provenance = parsed && !isCorrect
      ? resolveDistractorProvenance(parsed, input.selectedOption)
      : null;

    const klps = await ensureKlpsReady(session.user.id, input.cardId);
    const progress = await prisma.cardProgress.findUnique({
      where: { userId_cardId: { userId: session.user.id, cardId: input.cardId } },
      select: { starred: true },
    });

    const mode = toStudySource('multiple-choice');
    const drafts = binaryModeDrafts({
      mode,
      isCorrect,
      klps: klps.map((k) => ({ id: k.id, weight: k.weight })),
      targetKlpIds: (question?.targetKlpIds as string[] | null) ?? [],
      failedKlpId: provenance?.sourceKlpId ?? null,
      corruption: provenance?.corruption ?? null,
    });

    // A pick we could not attribute (no provenance, or a stale klp id) is
    // `no_provenance`, NOT a clean answer — `binaryModeDrafts` already tells
    // us which case we're in via `attribution`.
    const forcedStatus =
      drafts.attribution === 'unattributable' ? ('no_provenance' as const) : undefined;

    const writes = buildAnalysisWrites({
      mode,
      klps: klps.map((k) => ({ id: k.id, weight: k.weight })),
      starred: progress?.starred ?? false,
      klpResults: drafts.klpResults,
      errorTags: drafts.errorTags,
      // Spec 5 Phase A: a pick carries nothing to quote, and the drafts
      // above carry no quotes — so no span is ever attempted here.
      answerText: input.selectedOption,
      relations: [],
      formReqs: [],
      relationResults: [],
      formResults: [],
      unwarranted: [],
      forcedStatus,
    });

    const answer = await createAnswerWithAnalysis(
      {
        attemptId: input.attemptId,
        userId: session.user.id,
        cardId: input.cardId,
        mode: 'multiple-choice',
        prompt: 'Multiple choice',
        correctAnswer: input.correctAnswer,
        selectedOption: input.selectedOption,
        isCorrect,
        score,
        latencyMs: normalizeLatency(input.latencyMs),
        feedback,
        model: feedbackModel,
      },
      writes,
      // Replace only this card's answer *in this mode* (a card may also be
      // tested in another mode within the same attempt — keep those intact).
      // Inside the transaction, so a failure here can never leave the learner
      // with the old answer deleted and no new one written.
      { attemptId: input.attemptId, cardId: input.cardId, mode: 'multiple-choice' },
    );

    try {
      await recordStudyEvent({
        userId: session.user.id,
        cardId: input.cardId,
        source: 'quiz-mc',
        sessionId: attempt?.sessionId ?? undefined,
        quizAnswerId: answer.id,
        outcome: { correct: isCorrect },
        // Spec 6 §3.1: retrospective — rated after answering, before submit.
        meta: { latencyMs: input.latencyMs, selfRating: input.selfRating, selfRatingMoment: 'after_answer' },
      });
    } catch (memErr) {
      console.error('recordStudyEvent failed for quiz-mc:', memErr);
    }

    const allAnswers = await prisma.quizAnswer.findMany({ where: { attemptId: input.attemptId } });
    const newScore = overallQuizScore(allAnswers);
    if (newScore !== null) {
      await prisma.quizAttempt.update({
        where: { id: input.attemptId },
        data: { score: Math.round(newScore) },
      });
    }

    return { success: true, data: { isCorrect, score, feedback } };
  } catch (error) {
    return { success: false, error: 'Failed to submit answer' };
  }
}

export async function submitTrueFalseAnswer(input: {
  attemptId: string;
  cardId: string;
  selectedOption: string;
  latencyMs?: number;
  /** Spec 6: see submitMultipleChoiceAnswer. */
  selfRating?: number;
}): Promise<ActionResult<{ isCorrect: boolean | null; score: number | null; feedback?: string }>> {
  const session = await auth();
  if (!session?.user?.id) return { success: false, error: 'Unauthorized' };

  try {
    const attempt = await prisma.quizAttempt.findFirst({
      where: { id: input.attemptId, userId: session.user.id },
      select: { sessionId: true },
    });
    // See submitMultipleChoiceAnswer: the result of this owner-scoped lookup
    // was previously discarded, so a foreign attemptId could delete another
    // user's answers, insert into their attempt, and overwrite their score.
    if (!attempt) return { success: false, error: 'Attempt not found' };

    // One-shot: true/false returns `isCorrect`, so allowing a re-submit turned
    // any wrong answer into a right one on the next round-trip (delete + create
    // + score recompute). `commitAll` in TrueFalseQuiz.tsx submits once, so
    // rejecting a second submission matches the UI's real semantics.
    const alreadyAnswered = await prisma.quizAnswer.findFirst({
      where: {
        attemptId: input.attemptId,
        userId: session.user.id,
        cardId: input.cardId,
        mode: 'true-false',
      },
      select: { id: true },
    });
    if (alreadyAnswered) {
      return { success: false, error: 'This question has already been answered.' };
    }

    const question = await prisma.quizQuestion.findUnique({
      where: {
        attemptId_cardId_mode: {
          attemptId: input.attemptId,
          cardId: input.cardId,
          mode: 'true-false',
        },
      },
    });

    // No question row means this answer predates Task 10, or generation never
    // ran. There is no answer key, so the answer is recorded UNSCORED rather
    // than graded against an assumption. The old code assumed "true" and marked
    // every such answer correct, feeding free correctness into study memory.
    const isCorrect =
      question && question.isTrue !== null
        ? (input.selectedOption === 'true') === question.isTrue
        : null;
    const score = isCorrect === null ? null : isCorrect ? 100 : 0;

    let feedback = isCorrect === null ? 'Unscored.' : isCorrect ? 'Correct!' : 'Incorrect.';
    // NULL unless AI feedback actually succeeded: the default Correct!/Incorrect.
    // string below is written in TypeScript and has no model behind it.
    let feedbackModel: string | null = null;

    const card = await prisma.card.findUnique({ where: { id: input.cardId } });
    if (card) {
      try {
        const prompt = MC_FEEDBACK_PROMPT.build({
          card,
          selected: input.selectedOption,
          correct: question?.isTrue === false ? 'false' : 'true',
        });
        const { value: aiResult, meta } = await generateJsonWithMeta({
          userId: session.user.id,
          task: 'distractors',
          prompt,
          schema: MultipleChoiceFeedbackSchema,
        });
        feedback = aiResult.feedback;
        feedbackModel = meta.model;
      } catch (aiErr) {
        // AI feedback is a nice-to-have here; the default Correct!/Incorrect.
        // string above already covers the case (e.g. no credential saved).
        console.error('TF feedback generation failed:', aiErr);
      }
    }

    const klps = await ensureKlpsReady(session.user.id, input.cardId);
    const progress = await prisma.cardProgress.findUnique({
      where: { userId_cardId: { userId: session.user.id, cardId: input.cardId } },
      select: { starred: true },
    });

    // Only a wrong answer to a CORRUPTED statement implicates a KLP. Answering
    // "false" to the real definition means the learner rejected something true —
    // second-guessing, not a knowledge gap (docs/ai/error-taxonomy.md §4).
    // Recording `failed` there would teach Spec 3 they lack a proposition they
    // may well hold.
    const rejectedTruth = question?.isTrue === true;
    const failedKlpId =
      isCorrect === false && !rejectedTruth
        ? ((question?.targetKlpIds as string[] | null) ?? [])[0] ?? null
        : null;

    const mode = toStudySource('true-false');
    const drafts = binaryModeDrafts({
      mode,
      isCorrect: isCorrect === true,
      klps: klps.map((k) => ({ id: k.id, weight: k.weight })),
      targetKlpIds: (question?.targetKlpIds as string[] | null) ?? [],
      failedKlpId,
      corruption: (question?.corruption as Corruption | null) ?? null,
      // Only the "rejected the true statement" case is deliberate. An
      // unscored answer (isCorrect === null, no question row) is missing
      // data, not a by-design non-finding — it must fall through to
      // `unattributable` on its own via the null failedKlpId/corruption
      // below, not be forced here.
      deliberateEmpty: rejectedTruth,
    });

    // A wrong pick we could not attribute (no question row, or a stale klp
    // id) is `no_provenance`, NOT a clean `analyzed` answer.
    const forcedStatus =
      drafts.attribution === 'unattributable' ? ('no_provenance' as const) : undefined;

    const writes = buildAnalysisWrites({
      mode,
      klps: klps.map((k) => ({ id: k.id, weight: k.weight })),
      starred: progress?.starred ?? false,
      klpResults: drafts.klpResults,
      errorTags: drafts.errorTags,
      // Spec 5 Phase A: a pick carries nothing to quote, and the drafts
      // above carry no quotes — so no span is ever attempted here.
      answerText: input.selectedOption,
      relations: [],
      formReqs: [],
      relationResults: [],
      formResults: [],
      unwarranted: [],
      forcedStatus,
    });

    const answer = await createAnswerWithAnalysis(
      {
        attemptId: input.attemptId,
        userId: session.user.id,
        cardId: input.cardId,
        mode: 'true-false',
        prompt: question?.statement ?? 'True/False',
        correctAnswer: question?.isTrue === false ? 'false' : 'true',
        selectedOption: input.selectedOption,
        isCorrect,
        score,
        latencyMs: normalizeLatency(input.latencyMs),
        feedback,
        model: feedbackModel,
      },
      writes,
      // Unreachable given the one-shot `alreadyAnswered` guard above, but kept
      // as a belt-and-braces idempotency guard against a partial prior write —
      // and now it also rolls back that partial write's posterior rather than
      // leaving it stepped by evidence the cascade removed.
      { attemptId: input.attemptId, cardId: input.cardId, mode: 'true-false' },
    );

    if (isCorrect !== null) {
      try {
        await recordStudyEvent({
          userId: session.user.id,
          cardId: input.cardId,
          source: 'quiz-tf',
          sessionId: attempt?.sessionId ?? undefined,
          quizAnswerId: answer.id,
          outcome: { correct: isCorrect },
          meta: { latencyMs: input.latencyMs, selfRating: input.selfRating, selfRatingMoment: 'after_answer' },
        });
      } catch (memErr) {
        console.error('recordStudyEvent failed for quiz-tf:', memErr);
      }
    }

    const allAnswers = await prisma.quizAnswer.findMany({ where: { attemptId: input.attemptId } });
    const newScore = overallQuizScore(allAnswers);
    if (newScore !== null) {
      // `updateMany` scoped by userId, not `update` by id: the score write can
      // then never touch a foreign attempt row even if the guard above is
      // later removed or refactored away.
      await prisma.quizAttempt.updateMany({
        where: { id: input.attemptId, userId: session.user.id },
        data: { score: Math.round(newScore) },
      });
    }

    return { success: true, data: { isCorrect, score, feedback } };
  } catch (error) {
    return { success: false, error: 'Failed to submit answer' };
  }
}


/**
 * Records a placeholder answer when short-answer grading itself failed to
 * produce a grade — `analysisStatus: 'failed'` rather than leaving a total
 * gap where the spec's own degradation table (§5: "No AI credential ->
 * failed") describes behaviour that never actually happens.
 *
 * Best-effort: swallows its OWN write failure so a DB hiccup here can never
 * mask the original grading error, which the caller re-throws to the
 * existing outer catch — the client-facing contract (a plain
 * `{ success: false }`) is unchanged.
 */
async function recordFailedShortAnswerAnalysis(input: {
  attemptId: string;
  userId: string;
  cardId: string;
  answer: string;
  correctAnswer: string;
  klps: { id: string; weight: number }[];
  starred: boolean;
  latencyMs?: number;
  /**
   * D6: the out-of-vocabulary label the strict verdict enum rejected, when
   * that is why grading failed. Recorded on the row as
   * `{ reason: 'unknown_status', value }` so the word the model invented is
   * visible beside the failure it caused, not only in the AI call log.
   */
  unknownStatus?: string;
}): Promise<void> {
  try {
    const writes = buildAnalysisWrites({
      mode: toStudySource('short-answer'),
      klps: input.klps,
      starred: input.starred,
      klpResults: [],
      errorTags: [],
      answerText: input.answer,
      relations: [],
      formReqs: [],
      relationResults: [],
      formResults: [],
      unwarranted: [],
      forcedStatus: 'failed',
    });
    if (input.unknownStatus) {
      writes.warnings.push({ reason: 'unknown_status', value: input.unknownStatus });
    }
    await createAnswerWithAnalysis(
      {
        attemptId: input.attemptId,
        userId: input.userId,
        cardId: input.cardId,
        mode: 'short-answer',
        prompt: input.answer,
        answer: input.answer,
        correctAnswer: input.correctAnswer,
        score: null,
        isCorrect: null,
        latencyMs: normalizeLatency(input.latencyMs),
        feedback: 'Grading failed.',
      },
      writes,
      // A failed re-grade still supersedes the prior answer — and, because it
      // goes through the same helper, still replays the posterior for whatever
      // KLPs that prior answer had credited.
      { attemptId: input.attemptId, cardId: input.cardId, mode: 'short-answer' },
    );
  } catch (writeErr) {
    console.error('Failed to record failed-grading analysis row:', writeErr);
  }
}

// D6 (Spec 5 §4): the grading call is retried ONCE in place by
// `gradeWithOneRetry` (src/lib/quiz/grade-retry.ts) — a `schema_invalid` is
// retried, an `output_truncated` is not, nothing else is; on a mixed retry the
// first failure's out-of-vocabulary label survives onto the thrown error so
// the failed row can record it.

export async function submitShortAnswer(input: {
  attemptId: string;
  cardId: string;
  answer: string;
  latencyMs?: number;
  /** Spec 6: see submitMultipleChoiceAnswer. */
  selfRating?: number;
}): Promise<ActionResult<{ grade: any; score: number }>> {
  const session = await auth();
  if (!session?.user?.id) return { success: false, error: 'Unauthorized' };
  // Captured once so the closures below (the grading call and the failed-row
  // input) carry the narrowed string without a non-null assertion.
  const userId = session.user.id;

  try {
    const attempt = await prisma.quizAttempt.findFirst({
      where: { id: input.attemptId, userId: session.user.id },
      select: { sessionId: true },
    });
    // See submitMultipleChoiceAnswer: this owner-scoped lookup's result was
    // previously discarded, leaving a foreign attemptId fully writable.
    if (!attempt) return { success: false, error: 'Attempt not found' };

    // The prior short-answer row is superseded inside the write transaction
    // (see `createAnswerWithAnalysis`), not deleted up here. Deleting first
    // meant a grading failure that also failed to record its placeholder left
    // the learner with no answer at all — and it dropped `AnswerKlpResult`
    // rows without ever rolling back the posterior they had been folded into.
    const replaces = {
      attemptId: input.attemptId,
      cardId: input.cardId,
      mode: 'short-answer',
    };

    const card = await prisma.card.findUnique({
      where: { id: input.cardId },
      include: { contentBlocks: true },
    });
    if (!card) return { success: false, error: 'Card not found' };

    // Spec 5, "The boundary": no learner profile is fetched here. The grader
    // is a stateless instrument — it answers "what does this answer
    // contain?", never "what does this person know?" — so its inputs are the
    // card, its key points, relations and form requirements, the reference
    // answer, and the learner's text. (The profile still steers MC distractor
    // GENERATION above; that is a different job.)

    // Live KLPs (empty when extraction is impossible) and starred state,
    // resolved once and shared by both branches below: both the prompt (so
    // the model can return per-KLP outcomes) and the post-grade analysis
    // write need the same KLPs and the same starred flag.
    const klps = await ensureKlpsReady(session.user.id, input.cardId);
    const progress = await prisma.cardProgress.findUnique({
      where: { userId_cardId: { userId: session.user.id, cardId: input.cardId } },
      select: { starred: true },
    });
    // No progress row means the learner has never interacted with this card —
    // a definite "not starred", not missing data.
    const starred = progress?.starred ?? false;
    const promptKlps = klps.map((k, ref) => ({ ref, text: k.text, kind: k.kind }));

    // The rest of the grader's inputs, from the same live version as `klps`.
    // `promptViewOf` renders them by ref; `context.relations` / `formReqs`
    // are handed to the writer in the same order so a verdict on [R1] lands
    // on relations[1].
    const context = await loadGradingContext(input.cardId, klps);
    const { promptRelations, promptFormReqs } = promptViewOf(klps, context);
    const gradeInputs = {
      klps: promptKlps.length > 0 ? promptKlps : undefined,
      relations: promptRelations.length > 0 ? promptRelations : undefined,
      formReqs: promptFormReqs.length > 0 ? promptFormReqs : undefined,
      referenceAnswer: context.referenceAnswer ?? undefined,
    };
    // Fluid ceiling (§4): base + one slope step per graded item.
    const maxOutputTokens = gradeMaxOutputTokens(
      promptKlps.length + promptRelations.length + promptFormReqs.length,
    );
    // v6: with key points listed, `klpResults` is REQUIRED — a reply that
    // drops the analysis section fails Zod (→ one retry, then loud) instead
    // of parsing as zero verdicts. Without key points the rubric-only shape
    // is the whole contract.
    const gradeSchema = promptKlps.length > 0 ? ShortAnswerGradeWithAnalysisSchema : ShortAnswerGradeSchema;
    const failedAnalysisInput = (gradingErr: unknown) => ({
      attemptId: input.attemptId,
      userId,
      cardId: input.cardId,
      answer: input.answer,
      correctAnswer: card.definition,
      klps: klps.map((k) => ({ id: k.id, weight: k.weight })),
      starred,
      latencyMs: input.latencyMs,
      unknownStatus: unknownValueOf(gradingErr),
    });

    // Get content blocks for the term side (what the user was asked about)
    const termBlocks = card.contentBlocks
      .filter(b => b.side === 'term')
      .sort((a, b) => a.position - b.position);

    // Use text-only path if no media
    if (termBlocks.every(b => b.type === 'text')) {
      const prompt = GRADE_SHORT_ANSWER_PROMPT.build({
        card,
        answer: input.answer,
        ...gradeInputs,
      });
      let grade;
      let gradedByModel: string | null = null;
      try {
        const graded = await gradeWithOneRetry(() =>
          generateJsonWithMeta({
            userId,
            task: 'grade',
            prompt,
            schema: gradeSchema,
            maxOutputTokens,
          }),
        );
        grade = graded.value;
        gradedByModel = graded.meta.model;
      } catch (gradingErr) {
        await recordFailedShortAnswerAnalysis(failedAnalysisInput(gradingErr));
        throw gradingErr;
      }

      let annotations: any[] = [];
      try {
        const annPrompt = ANNOTATION_PROMPT.build({ card, answer: input.answer, correct: card.definition });
        // ATTRIBUTION: the grade's model is what matters and is recorded on
        // QuizAnswer.model. Annotations are a display embellishment merged
        // into the same blob; a second model column for highlight spans would
        // record more than it explains.
        // ATTRIBUTION: as above — the grade carries the model that matters.
      const annResult = await generateJson({
          userId: session.user.id,
          task: 'grade',
          prompt: annPrompt,
          schema: AnnotationSchema,
        });
        annotations = annResult.annotations;
      } catch (e) {
        console.error('Annotation generation failed:', e);
      }

      const score = grade.overall * 10;
      const isCorrect = grade.overall >= 8;

      // Spec 2a §4: a correct SA answer writes one row per KLP on the card —
      // the grader evaluates each regardless of overall correctness. Empty
      // klpResults on a card that HAS live KLPs means the grader didn't do
      // the per-KLP judgment it was asked for, never a legitimately clean
      // grade. Unlike MC/TF there's no legacy-cache case here, so this is
      // the only no_provenance trigger for short answer.
      const forcedStatus =
        klps.length > 0 && (grade.klpResults ?? []).length === 0 ? ('no_provenance' as const) : undefined;

      const writes = buildAnalysisWrites({
        mode: toStudySource('short-answer'),
        klps: klps.map((k) => ({ id: k.id, weight: k.weight })),
        starred,
        klpResults: grade.klpResults ?? [],
        errorTags: (grade.errorTags ?? []) as ErrorTagDraft[],
        answerText: input.answer,
        // The same arrays `promptViewOf` numbered, so the grader's refs
        // resolve to these ids by position.
        relations: context.relations,
        formReqs: context.formReqs,
        relationResults: grade.relationResults ?? [],
        formResults: grade.formResults ?? [],
        unwarranted: grade.unwarranted ?? [],
        forcedStatus,
      });

      const answer = await createAnswerWithAnalysis(
        {
          attemptId: input.attemptId,
          userId: session.user.id,
          cardId: input.cardId,
          mode: 'short-answer',
          prompt: input.answer,
          answer: input.answer,
          correctAnswer: card.definition,
          grade: { ...grade, annotations, promptVersion: GRADE_SHORT_ANSWER_PROMPT.version },
          score,
          isCorrect,
          latencyMs: normalizeLatency(input.latencyMs),
          feedback: grade.summary,
          model: gradedByModel,
        },
        writes,
        replaces,
      );

      try {
        await recordStudyEvent({
          userId: session.user.id,
          cardId: input.cardId,
          source: 'quiz-sa',
          sessionId: attempt?.sessionId ?? undefined,
          quizAnswerId: answer.id,
          outcome: { overall: grade.overall },
          meta: { latencyMs: input.latencyMs, selfRating: input.selfRating, selfRatingMoment: 'after_answer' },
        });
      } catch (memErr) {
        console.error('recordStudyEvent failed for quiz-sa (text path):', memErr);
      }

      const allAnswers = await prisma.quizAnswer.findMany({ where: { attemptId: input.attemptId } });
      const newScore = overallQuizScore(allAnswers);
      if (newScore !== null) {
        await prisma.quizAttempt.update({
          where: { id: input.attemptId },
          data: { score: Math.round(newScore) },
        });
      }

      return { success: true, data: { grade, score } };
    }

    // Multimodal path: convert blocks to ContentBlocks and build parts
    const contentBlocks = termBlocks.map(b => ({
      type: b.type as any,
      text: b.text,
      position: b.position,
    })) as any;

    const { parts } = GRADE_SHORT_ANSWER_PROMPT.buildParts({
      card,
      promptBlocks: contentBlocks,
      answer: input.answer,
      ...gradeInputs,
    });

    // In a full implementation, assetToPart would be called here to add inlineData
    // For now, we just use the text parts as fallback
    let grade;
    let gradedByModel: string | null = null;
    try {
      const graded = await gradeWithOneRetry(() =>
        generateJsonWithMeta({
          userId,
          task: 'grade',
          parts,
          schema: gradeSchema,
          maxOutputTokens,
        }),
      );
      grade = graded.value;
      gradedByModel = graded.meta.model;
    } catch (gradingErr) {
      await recordFailedShortAnswerAnalysis(failedAnalysisInput(gradingErr));
      throw gradingErr;
    }

    let annotations: any[] = [];
    try {
      const annPrompt = ANNOTATION_PROMPT.build({ card, answer: input.answer, correct: card.definition });
      // ATTRIBUTION: as above — the grade carries the model that matters.
      const annResult = await generateJson({
        userId: session.user.id,
        task: 'grade',
        prompt: annPrompt,
        schema: AnnotationSchema,
      });
      annotations = annResult.annotations;
    } catch (e) {
      console.error('Annotation generation failed:', e);
    }

    const score = grade.overall * 10;
    const isCorrect = grade.overall >= 8;

    // See the text-only path above: empty klpResults on a card with live
    // KLPs is never a legitimately clean grade for short answer.
    const forcedStatus =
      klps.length > 0 && (grade.klpResults ?? []).length === 0 ? ('no_provenance' as const) : undefined;

    const writes = buildAnalysisWrites({
      mode: toStudySource('short-answer'),
      klps: klps.map((k) => ({ id: k.id, weight: k.weight })),
      starred,
      klpResults: grade.klpResults ?? [],
      errorTags: (grade.errorTags ?? []) as ErrorTagDraft[],
      answerText: input.answer,
      // See the text-only path: the arrays `promptViewOf` numbered.
      relations: context.relations,
      formReqs: context.formReqs,
      relationResults: grade.relationResults ?? [],
      formResults: grade.formResults ?? [],
      unwarranted: grade.unwarranted ?? [],
      forcedStatus,
    });

    const answer = await createAnswerWithAnalysis(
      {
        attemptId: input.attemptId,
        userId: session.user.id,
        cardId: input.cardId,
        mode: 'short-answer',
        prompt: input.answer,
        answer: input.answer,
        correctAnswer: card.definition,
        grade: { ...grade, annotations, promptVersion: GRADE_SHORT_ANSWER_PROMPT.version },
        score,
        isCorrect,
        latencyMs: normalizeLatency(input.latencyMs),
        feedback: grade.summary,
        model: gradedByModel,
      },
      writes,
      replaces,
    );

    try {
      await recordStudyEvent({
        userId: session.user.id,
        cardId: input.cardId,
        source: 'quiz-sa',
        sessionId: attempt?.sessionId ?? undefined,
        quizAnswerId: answer.id,
        outcome: { overall: grade.overall },
        meta: { latencyMs: input.latencyMs, selfRating: input.selfRating, selfRatingMoment: 'after_answer' },
      });
    } catch (memErr) {
      console.error('recordStudyEvent failed for quiz-sa (multimodal path):', memErr);
    }

    const allAnswers = await prisma.quizAnswer.findMany({ where: { attemptId: input.attemptId } });
    const newScore = overallQuizScore(allAnswers);
    if (newScore !== null) {
      await prisma.quizAttempt.update({
        where: { id: input.attemptId },
        data: { score: Math.round(newScore) },
      });
    }

    return { success: true, data: { grade, score } };
  } catch (err) {
    if (err instanceof AiGenerationError) {
      return { success: false, error: err.detail.title, detail: err.detail };
    }
    console.error('Grading error:', err);
    return { success: false, error: 'Failed to generate quiz summary' };
  }
}

export async function getQuizAttemptCards(attemptId: string): Promise<ActionResult<{ cards: any[] }>> {
  const session = await auth();
  if (!session?.user?.id) return { success: false, error: 'Unauthorized' };

  try {
    // Owner-scoped: previously findUnique({ where: { id: attemptId } }) had no
    // ownership check, letting any authenticated user fetch another user's
    // full deck of cards (term, definition, content blocks) for an
    // in-progress or completed attempt. Same fix as getQuizAttemptSummary.
    const attempt = await prisma.quizAttempt.findFirst({
      where: { id: attemptId, userId: session.user.id },
    });
    if (!attempt || !attempt.selectedCardIds) return { success: false, error: 'Attempt not found' };

    const cardIds = attempt.selectedCardIds as string[];
    const cards = await prisma.card.findMany({
      where: { id: { in: cardIds } },
      include: { contentBlocks: { orderBy: { position: 'asc' } } },
    });

    const sortedCards = cardIds.map(id => cards.find(c => c.id === id)).filter(Boolean);

    return { success: true, data: { cards: sortedCards } };
  } catch (error) {
    return { success: false, error: 'Failed to fetch quiz cards' };
  }
}

type QuizAttemptSummaryResult = {
  attempt: any;
  insight: SessionInsight | null;
};

/**
 * The slice of an included `AnswerErrorTag` that Spec 3B's read-time
 * derivation reads. Every field is a real column, so a row that reaches the
 * summary always has them; `createdAt` widens to `string` only because the
 * value survives a JSON round trip on some paths.
 *
 * Declared rather than inferred because `attempt` above is `any` — without a
 * named shape, the derivation would accept anything and fail at runtime.
 */
interface SummaryErrorTag {
  dimension: string;
  type: string;
  klpId: string | null;
  relevance: number;
  starred: boolean;
  magnitude: number | null;
  mode: string | null;
  severity: number;
  significance: number;
  createdAt: Date | string;
}

interface SummaryAnswer {
  cardId: string;
  errorTags?: SummaryErrorTag[];
}

export async function getQuizAttemptSummary(attemptId: string): Promise<ActionResult<QuizAttemptSummaryResult>> {
  const session = await auth();
  if (!session?.user?.id) return { success: false, error: 'Unauthorized' };

  try {
    // Owner-scoped: previously `findUnique({ where: { id: attemptId } })` had
    // no ownership check at all, so any authenticated user who knew or
    // guessed an attemptId could read another user's full results —
    // including, as of Spec 2b, verbatim quotes from their short answers via
    // AnswerKlpResult.evidence / AnswerErrorTag.quote. Matches the
    // owner-scoped `findFirst` pattern already used by the submit* actions.
    const attempt = await prisma.quizAttempt.findFirst({
      where: { id: attemptId, userId: session.user.id },
      include: {
        user: true,
        set: { include: { cards: true } },
        session: true,
        answers: {
          include: {
            card: { include: { contentBlocks: { orderBy: { position: 'asc' } } } },
            // Live generation only: `npm run regrade` leaves the old rows as
            // history (Spec 5 §6), and the results page shows the current
            // grader's verdicts, not every grader's.
            klpResults: {
              where: { supersededAt: null },
              include: { klp: { select: { text: true, kind: true } } },
            },
            errorTags: {
              where: { supersededAt: null },
              include: {
                klp: { select: { text: true, kind: true } },
                secondaryKlp: { select: { text: true, kind: true } },
              },
            },
          },
        },
      },
    });
    if (!attempt) return { success: false, error: 'Attempt not found' };

    // Fetch MC options for answers that are multiple-choice. `model` is no
    // longer filtered on: each user's generation now runs against whichever
    // credential/model they have configured, so a fixed value would silently
    // match nothing (same fix as src/app/sets/[id]/print/page.tsx). Take the
    // most recent cache row per card instead.
    const mcAnswers = attempt.answers.filter(a => a.mode === 'multiple-choice');
    if (mcAnswers.length > 0) {
      const cardIds = mcAnswers.map(a => a.cardId);
      const cachedOptions = await prisma.quizOptionCache.findMany({
        where: { cardId: { in: cardIds } },
        orderBy: { updatedAt: 'desc' },
      });
      // First row per cardId that parses successfully wins (list is
      // newest-first), so a corrupt newest cache entry falls through to an
      // older valid one instead of blanking the question — matches
      // src/app/sets/[id]/print/page.tsx's more tolerant read.
      const parsedByCard = new Map<string, { options: string[]; correctAnswer: string }>();
      for (const row of cachedOptions) {
        if (parsedByCard.has(row.cardId)) continue;
        const parsed = parseOptionCache(row.options);
        if (!parsed) {
          console.error(`Failed to parse options for card ${row.cardId}`);
          continue;
        }
        parsedByCard.set(row.cardId, {
          options: parsed.options.map((o) => o.text),
          correctAnswer: parsed.correctAnswer,
        });
      }

      attempt.answers = attempt.answers.map(a => {
        if (a.mode === 'multiple-choice') {
          const cache = parsedByCard.get(a.cardId);
          if (cache) return { ...a, options: cache.options };
        }
        return a;
      });
    }

    // Spec 3B §3.4: severity and significance are DERIVED here, not read from
    // the row. The stored columns reflect whichever bands were active on the
    // day the answer was graded; deriving means one number everywhere and a
    // retune visibly re-scores history, which is the point of the knob.
    const [tuning, attemptOrder] = await Promise.all([
      getUserTuning(session.user.id),
      // The learner's REAL attempt sequence — unscoped, chronological, and
      // ANSWERED-ONLY. Deriving it from the tags would make CLEAN attempts
      // invisible, so `repeatBonus` fires for an error fixed ten sittings ago.
      // The SAME helper src/lib/metrics/read.ts uses, not a second copy of the
      // query: an abandoned attempt left in the sequence here shifts every
      // index and makes the two screens disagree. Spec §3.4.1(a).
      loadAnsweredAttemptIds(prisma, session.user.id),
    ]);

    // The repeat-window CONTEXT. `deriveTagScores` builds its `seen` set only
    // from the tags handed to it and looks strictly backward, so deriving over
    // this attempt alone makes `repeatBonus` structurally always 0 — spec
    // §3.4.1(b). REPEAT_WINDOW_ATTEMPTS positions back is exactly as far as
    // the bonus can see, so a wider query would be waste and a narrower one
    // wrong. `analysisStatus: 'analyzed'` matches the dashboard's tag
    // population; an answer can carry tags under `no_klps`/`no_provenance`
    // and read.ts excludes those.
    const here = attemptOrder.indexOf(attempt.id);
    const windowIds = (here === -1 ? attemptOrder : attemptOrder.slice(0, here))
      .slice(-REPEAT_WINDOW_ATTEMPTS);

    const contextRows = windowIds.length === 0 ? [] : await prisma.answerErrorTag.findMany({
      where: {
        quizAnswer: {
          userId: session.user.id,
          attemptId: { in: windowIds },
          analysisStatus: 'analyzed',
        },
        supersededAt: null,
      },
      select: {
        dimension: true, type: true, klpId: true, relevance: true, starred: true,
        magnitude: true, mode: true, severity: true, significance: true,
        createdAt: true,
        quizAnswer: { select: { attemptId: true, cardId: true } },
      },
    });

    // One derivation across the whole attempt PLUS its context, not one per
    // answer: repeatBonus is a cross-tag judgement and must see every tag at
    // once. The context tags are then discarded — only this attempt's are read
    // back out.
    //
    // Fields are listed rather than spread into `RawTagRow`. `attempt` is
    // typed `any` (see QuizAttemptSummaryResult), so a spread would type-check
    // whatever shape happened to arrive; naming them means a renamed column is
    // a compile error here instead of a silently undefined severity input.
    const summaryAnswers = attempt.answers as SummaryAnswer[];
    const flatTags: RawTagRow[] = summaryAnswers.flatMap((a) =>
      (a.errorTags ?? []).map((t) => ({
        dimension: t.dimension,
        type: t.type,
        klpId: t.klpId,
        relevance: t.relevance,
        starred: t.starred,
        magnitude: t.magnitude,
        mode: t.mode,
        severity: t.severity,
        significance: t.significance,
        createdAt: new Date(t.createdAt),
        quizAnswer: { attemptId: attempt.id as string, cardId: a.cardId },
      })),
    );
    const derived = deriveTagScores(
      toStoredTags([...contextRows, ...flatTags]),
      tuning.bands,
      attemptOrder,
    );

    // NOT keyed positionally: deriveTagScores re-sorts chronologically and the
    // array also holds context tags from other attempts, so index alignment
    // with `flatTags` is not safe. `attemptId` is part of the key for the same
    // reason — without it a context tag could shadow one of this attempt's.
    const derivedByKey = new Map(
      derived.map((d) => [
        `${d.attemptId}::${d.cardId}::${d.type}::${d.klpId ?? 'whole'}::${d.createdAt.getTime()}`,
        d,
      ]),
    );

    // Cast on the WRITE, not on the reads above. The narrowed view drops
    // `card`/`klpResults` from the static type while the spread keeps them at
    // runtime, and the derived tags add two fields Prisma's row type does not
    // declare. One assertion here is the honest way to say that; `any` on the
    // callbacks would have hidden the field names the derivation depends on.
    attempt.answers = summaryAnswers.map((a) => ({
      ...a,
      errorTags: (a.errorTags ?? []).map((t) => {
        const d = derivedByKey.get(
          `${attempt.id}::${a.cardId}::${t.type}::${t.klpId ?? 'whole'}::${new Date(t.createdAt).getTime()}`,
        );
        // Spread the ORIGINAL row first so the joined `klp`/`secondaryKlp`
        // objects survive; overlay only the derived numbers. `repeatBonus` is
        // carried too — it is what lets a badge explain why a significance is
        // higher than the base.
        return d
          ? { ...t, severity: d.severity, significance: d.significance, repeatBonus: d.repeatBonus }
          : t;
      }),
    })) as unknown as typeof attempt.answers;

    // Read, never generate. Regenerating here is what made every render of a
    // results page cost an AI call. A blob that fails to parse (older version,
    // partial write) degrades to null and the UI offers to regenerate.
    const parsedInsight = SessionInsightSchema.safeParse(attempt.session?.insight);

    return {
      success: true,
      data: {
        attempt,
        insight: parsedInsight.success ? parsedInsight.data : null,
      },
    };
  } catch (error: any) {
    console.error('Summary generation error:', error);
    return { success: false, error: 'Failed to generate quiz summary' };
  }
}

/**
 * Resolves this attempt's true/false question for a card, generating it on
 * first request and returning ONLY the statement.
 *
 * The answer key lives in QuizQuestion.isTrue and never crosses the wire.
 * Before this existed the client rendered the real definition and
 * submitTrueFalseAnswer hardcoded `correctAnswer: 'true'`, so every true/false
 * answer was correct and the mode fed free correctness into study memory.
 */
export async function getTrueFalseQuestion(
  attemptId: string,
  cardId: string,
): Promise<ActionResult<{ statement: string }>> {
  const session = await auth();
  if (!session?.user?.id) return { success: false, error: 'Unauthorized' };

  try {
    const attempt = await prisma.quizAttempt.findFirst({
      where: { id: attemptId, userId: session.user.id },
      select: { id: true, selectedCardIds: true },
    });
    if (!attempt) return { success: false, error: 'Attempt not found' };

    // Defence in depth: the card must be one this attempt actually selected,
    // so a foreign-but-owned card cannot be injected into an attempt and get a
    // QuizQuestion row written against it. A non-array `selectedCardIds`
    // (legacy attempts predating the column) imposes no restriction — the
    // owner check below is still the hard boundary.
    if (
      Array.isArray(attempt.selectedCardIds) &&
      !(attempt.selectedCardIds as unknown[]).includes(cardId)
    ) {
      return { success: false, error: 'Card not found' };
    }

    // Already generated: return the same statement. Re-flipping on a revisit
    // would change the question under the user mid-attempt.
    const existing = await prisma.quizQuestion.findUnique({
      where: { attemptId_cardId_mode: { attemptId, cardId, mode: 'true-false' } },
    });
    if (existing?.statement) return { success: true, data: { statement: existing.statement } };

    // Owner-scoped: `cardId` is client-supplied and this path writes (via
    // ensureKlpsReady -> extractKlpsForCards) to the card's KLP rows.
    const card = await prisma.card.findFirst({
      where: { id: cardId, set: { userId: session.user.id } },
    });
    if (!card) return { success: false, error: 'Card not found' };

    const klps = await ensureKlpsReady(session.user.id, cardId);

    let statement = card.definition;
    let isTrue = true;
    let targetKlpIds: string[] = klps.map((k) => k.id);
    // Which corruption was applied to the target KLP. Persisted alongside
    // isTrue so a wrong TF answer is diagnosable with no grading call — MC
    // keeps the same fact per-option inside its `options` blob. Stays null for
    // the true variant and for the generation-failure fallback.
    let corruption: string | null = null;
    // NULL for the true variant and for the generation-failure fallback: both
    // are composed in TypeScript, so there is no model behind them.
    let statementModel: string | null = null;

    if (klps.length > 0 && pickTfVariant() === 'false') {
      try {
        const { value: generated, meta } = await generateJsonWithMeta({
          userId: session.user.id,
          task: 'distractors',
          prompt: TRUE_FALSE_PROMPT.build({
            card,
            klps: klps.map((k, ref) => ({ ref, text: k.text, kind: k.kind })),
          }),
          schema: TrueFalseStatementSchema,
        });
        // An unresolvable klpRef is treated as a generation failure, not a
        // partial success: writing isTrue=false with the default (all-KLPs)
        // targetKlpIds would be indistinguishable from a genuine true-variant
        // row, and a statement we can't attribute to a KLP isn't
        // diagnostically useful. statement/isTrue/targetKlpIds stay in
        // lockstep at their true-variant defaults below.
        const target = klps[generated.klpRef]?.id;
        if (target) {
          statement = generated.statement;
          isTrue = false;
          targetKlpIds = [target];
          corruption = generated.corruption;
          statementModel = meta.model;
        } else {
          console.error('TF statement generation returned an out-of-range klpRef:', generated.klpRef);
        }
      } catch (err) {
        // Generation failed: fall back to the true variant rather than
        // failing the question. Still diagnosable — just not this time.
        console.error('TF statement generation failed:', err);
      }
    }

    // `upsert`, not `create`: two concurrent requests for the same question
    // (StrictMode double-mount, a retry, a double navigation) would otherwise
    // both pass the findUnique check above, then race on the
    // `attemptId_cardId_mode` unique constraint — the loser's create() would
    // throw even though a perfectly valid row now exists. Matches the
    // recordQuizQuestion precedent above.
    await prisma.quizQuestion.upsert({
      where: { attemptId_cardId_mode: { attemptId, cardId, mode: 'true-false' } },
      create: { attemptId, cardId, mode: 'true-false', statement, isTrue, corruption, targetKlpIds, klpVersion: card.klpVersion, model: statementModel },
      update: { statement, isTrue, corruption, targetKlpIds, klpVersion: card.klpVersion, model: statementModel },
    });

    return { success: true, data: { statement } };
  } catch (err) {
    console.error('getTrueFalseQuestion failed:', err);
    return { success: false, error: 'Failed to load question' };
  }
}

/**
 * A quiz submitted with nothing answered leaves no trace: the attempt, its
 * StudySession and its cascading QuizQuestion rows are deleted outright.
 *
 * This is the ONE path where the learner's intent is knowable — pressing
 * Submit having answered nothing is an explicit act, unlike closing a tab,
 * which fires no handler and cannot be told from "the phone rang". Every other
 * zero-answer attempt (abandoned, printable) is HIDDEN by a read filter rather
 * than deleted, so nothing is destroyed if that rule turns out to be wrong.
 *
 * Deletion goes through `executeErasure`, the same call `resetQuizAttempt`
 * makes — `planErasure` already carries a branch written for exactly this
 * case (src/lib/memory/erase.ts:371-378: "An attempt the caller explicitly
 * targeted but that the loader never enumerated — e.g. a zero-answer,
 * never-completed quiz — must still be deleted"). No second copy of the
 * deletion rules lives here.
 *
 * Discards only when ALL FOUR conditions hold. Each has its own test, because
 * a single happy-path test passes with any one of them missing.
 *
 * Refusal is `success: true` with `discarded: false`, not an error: the caller
 * falls through to the ordinary results screen, which is a normal outcome and
 * not a failure. Only an erasure that actually threw returns `success: false`.
 */
export async function discardSkippedQuizAttempt(input: {
  attemptId: string;
  clientAnsweredCount: number;
}): Promise<ActionResult<{ discarded: boolean }>> {
  const session = await auth();
  if (!session?.user?.id) return { success: false, error: 'Unauthorized' };
  const userId = session.user.id;

  // CONDITION 1 — the learner's intent. Checked first because it is the
  // cheapest (no query) and because it is the signal the rest only guards.
  //
  // This is NOT redundant with the server-side zero-answer check below, which
  // is what it looks like at a glance. Individual answer failures do not
  // throw: `commitAll` calls `showError` and continues
  // (MultipleChoiceQuiz.tsx:83, ShortAnswerQuiz.tsx:51, TrueFalseQuiz.tsx:73).
  // So a learner who answered three questions and hit an AI failure on all
  // three ALSO reaches submit with zero stored answers and no exception.
  // Without the client's count, that learner would be shown "Quiz Skipped" and
  // have their attempt deleted — hiding a real failure behind a message saying
  // they did nothing.
  //
  // The client may never order a deletion on its own, though: this is an
  // intent signal, and conditions 2-4 below are the authority.
  if (input.clientAnsweredCount !== 0) {
    return { success: true, data: { discarded: false } };
  }

  try {
    // CONDITION 4 — ownership, via an owner-scoped `findFirst`. Not-found and
    // not-yours are deliberately indistinguishable, matching the erasure
    // module's convention: a distinguishable error confirms a row exists to
    // someone probing ids.
    const attempt = await prisma.quizAttempt.findFirst({
      where: { id: input.attemptId, userId },
      select: { id: true, printable: true, _count: { select: { answers: true } } },
    });
    if (!attempt) return { success: true, data: { discarded: false } };

    // CONDITION 3 — a printable attempt is created in order to be PRINTED and
    // never submitted, so discarding one would be reaching outside this flow.
    //
    // The reason is worth stating precisely, because the obvious one ("a
    // printed test must keep its row") is wrong: printing is not gated on this
    // flag at all. `src/app/sets/[id]/print/page.tsx:46` reads any attempt of
    // the caller's by id, and QuizContainer's own print button passes a
    // NON-printable attempt's id. So this guard does not fully protect
    // printing — a learner who prints and then submits blank still loses the
    // row. Accepted: the printed PDF already exists.
    if (attempt.printable) return { success: true, data: { discarded: false } };

    // CONDITION 2 — the server's own count is the authority behind condition 1.
    if (attempt._count.answers > 0) return { success: true, data: { discarded: false } };

    await executeErasure(userId, { kind: 'attempt', attemptId: input.attemptId });

    // Both surfaces that count attempts. Mirrors the `erase` verb in
    // src/actions/memory.ts, which revalidates the same two paths.
    revalidatePath('/profile');
    revalidatePath('/profile/memory');

    return { success: true, data: { discarded: true } };
  } catch (err) {
    // Reported as an error rather than a silent `discarded: false` so the
    // caller degrades to the normal results screen: the attempt survives, and
    // the zero-answer read filter hides it from history anyway — which is the
    // whole point of hiding rather than deleting.
    console.error('discardSkippedQuizAttempt failed:', err);
    return { success: false, error: 'Failed to discard skipped quiz' };
  }
}
