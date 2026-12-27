/**
 * The task categories a generation call can belong to. Used by
 * `generateJson` (src/lib/ai/generate.ts), the `AiTaskRouting` actions, and the
 * settings routing panel. Single source of truth — the UI must import
 * `AI_TASKS` rather than re-listing these.
 */
/**
 * `author` is separate from `grade`, deliberately. Authoring (the KLP
 * discrimination pipeline, `src/lib/klp/authoring.ts`) is judgment-heavy and
 * runs rarely — a handful of calls per card, once. Runtime grading is
 * latency-sensitive and runs constantly, on every quiz answer. Sharing one
 * task would force a single routing decision onto two workloads with
 * opposite cost/latency tradeoffs; splitting them lets a user pin authoring
 * to a strong model without touching the model that grades live answers.
 */
/**
 * `klp-extract` and `concept-tree` were split OUT of `autocomplete` on
 * 2026-09-05. That one task had been doing four jobs: card autofill (cosmetic,
 * thrown away after one screen), legacy KLP extraction fired from `after()` on
 * every set save, and both halves of the concept tree — seeding/placement and
 * summarising. Three of those four write PERSISTED knowledge.
 *
 * Two things were wrong with that. Pinning `autocomplete` to a cheap model in
 * settings silently sent background KLP extraction there too, which is a
 * quality decision nobody made. And once `/staff/ai-history` started reporting
 * per-task model performance, the `autocomplete` tab was averaging a
 * latency-sensitive typeahead together with a judgment-heavy extraction pass —
 * so the number said nothing about either.
 *
 * Adding task names is additive: `AiTaskRouting.task` stores strings, so
 * existing pins keep applying to whatever they already named, and the new
 * tasks simply start unpinned.
 */
export const AI_TASKS = [
  'grade',
  'plan',
  'distractors',
  'autocomplete',
  'klp-extract',
  'concept-tree',
  'note-analysis',
  'diagnostic',
  'author',
  /**
   * The two game tasks (2026-09-15). `game-pieces` was logged as
   * `distractors` and hid inside "Multiple-choice distractors" on the usage
   * dashboard; `hot-seat` (the interviewer's follow-up question) was logged
   * as `grade`. Each is its own workload with its own routing decision.
   */
  'game-pieces',
  'hot-seat',
  /**
   * The form-requirements pass (Spec 5 §5, 2026-09-17): one call per card
   * that writes 3-5 SHAPE rules over an already-authored reference answer and
   * the live key points, plus one grading call that checks the stored
   * memorised-template trap against them. Its own task because it is
   * grader-family work — a judgment about the question, not writing — and
   * riding on `author` would send it Z.ai-first at `high` effort, while
   * riding on `klp-extract` would hide its cost inside background extraction
   * on the usage page.
   */
  'form-reqs',
  /**
   * The grader benchmark's adversary (Spec 5 §8, 2026-09-17): one call per
   * card that writes the fixed panel — four answers at four intended levels,
   * or one per failure shape — the runtime grader is then measured against.
   * Writer-family, authoring-grade work. Not `author`, because a panel is
   * written once per (card, klpVersion) and re-graded on every grader change,
   * so it wants its own routing decision and its own line on the usage page;
   * not `grade`, because the grader must never be the model that wrote what
   * it grades. The grading half of the benchmark runs under `grade` — the
   * runtime grader exactly as shipped is the point.
   */
  'grader-panel',
  // A learner's question about a passage they highlighted in a lesson.
  'lesson-ask',
] as const;

export type AiTask = (typeof AI_TASKS)[number];

/**
 * Human names for the tasks. Lives here, beside the vocabulary it labels, so
 * adding a task and forgetting its label is a type error rather than a raw
 * slug leaking into the UI — `Record<AiTask, string>` is total.
 */
export const AI_TASK_LABELS: Record<AiTask, string> = {
  grade: 'Grading (short-answer & spoken)',
  plan: 'Training plan generation',
  distractors: 'Multiple-choice distractors',
  autocomplete: 'Card autocomplete & autofill',
  'klp-extract': 'Key point extraction (background)',
  'concept-tree': 'Concept tree (background)',
  'note-analysis': 'Study note analysis',
  diagnostic: 'Diagnostic test generation & grading',
  author: 'KLP authoring (reference answers & discrimination test)',
  'game-pieces': 'Game pieces (Blitz, Crossword, Match)',
  'hot-seat': 'Hot Seat interviewer (follow-up questions)',
  'form-reqs': 'Form requirements (answer-shape rules, background)',
  'grader-panel': 'Grader benchmark panel (adversary answers, background)',
  'lesson-ask': 'Questions about a lesson',
};
