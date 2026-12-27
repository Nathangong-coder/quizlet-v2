/**
 * Single re-export point for every versioned prompt module (Stage 6 Task 5).
 *
 * Each module exports an object shaped `{ id, version, build(input), schema
 * [, buildParts(input) for multimodal variants] }`. Call sites (src/actions/
 * *.ts) should import directly from the specific module (e.g.
 * `@/lib/ai/prompts/grade-short-answer`) or from this barrel — both resolve
 * to the same objects. `src/lib/ai/prompts.ts` (the pre-Task-5 monolithic
 * file) now re-exports the old function names as thin shims delegating to
 * these modules, kept only so any not-yet-updated import doesn't break.
 *
 * `promptVersion` (persisted on `QuizAnswer.grade` and `TrainingPlan`) should
 * always be read from these `.version` fields, not hardcoded, so bumping a
 * prompt's wording and its version stay in lockstep.
 */

export { MULTIPLE_CHOICE_PROMPT } from './multiple-choice';
export type { MultipleChoiceBuildInput, MultipleChoiceBuildPartsInput } from './multiple-choice';

export { GRADE_SHORT_ANSWER_PROMPT } from './grade-short-answer';
export type {
  GradeShortAnswerBuildInput,
  GradeShortAnswerBuildPartsInput,
} from './grade-short-answer';

export { ANNOTATION_PROMPT } from './annotation';
export type { AnnotationBuildInput } from './annotation';

export { MC_FEEDBACK_PROMPT } from './mc-feedback';
export type { McFeedbackBuildInput } from './mc-feedback';

export { TRAINING_PLAN_PROMPT } from './training-plan';
export type { TrainingPlanContext } from './training-plan';

export { AUTOCOMPLETE_PROMPT, CARD_AUTOFILL_PROMPT } from './autocomplete';
export type { AutocompleteBuildInput, CardAutofillBuildInput } from './autocomplete';

export { STUDY_NOTE_ANALYSIS_PROMPT } from './study-note';
export type { StudyNoteAnalysisBuildInput } from './study-note';

export { DIAGNOSTIC_QUESTIONS_PROMPT, DIAGNOSTIC_GRADING_PROMPT, DIAGNOSTIC_REPORT_PROMPT } from './diagnostic';
export type { DiagnosticQuestionsBuildInput, DiagnosticGradingBuildInput, DiagnosticReportBuildInput, DiagnosticProbePromptInput } from './diagnostic';

export { SESSION_INSIGHT_PROMPT } from './session-insight';
export type { SessionInsightBuildInput } from './session-insight';

export { learnerContextBlock, distractorMemoryHint } from './shared';

export { OMIT_KLP_PROMPT } from './omit-klp';
export type { OmitKlpBuildInput } from './omit-klp';

export { PROBE_INDEPENDENCE_PROMPT } from './probe-independence';
export type { ProbeIndependenceBuildInput } from './probe-independence';

export { WRITE_PANEL_PROMPT } from './write-panel';
export type { WritePanelBuildInput } from './write-panel';

export { CLASSIFY_ABSTRACTION_PROMPT } from './classify-abstraction';
export type { ClassifyAbstractionBuildInput } from './classify-abstraction';

export { EXTRACT_KLPS_PROMPT } from './extract-klps';
export type { ExtractKlpsBuildInput } from './extract-klps';

export { TRUE_FALSE_PROMPT } from './true-false';
export type { TrueFalseBuildInput } from './true-false';

export { SUMMARIZE_KLTS_PROMPT } from './summarize-klts';
export type { SummarizeKltsBuildInput } from './summarize-klts';

export { PLACE_KLTS_PROMPT } from './place-klts';
export type { PlaceKltsBuildInput } from './place-klts';

export { SUGGEST_SKELETON_PROMPT } from './suggest-skeleton';

export { MAKE_GAME_PIECES_PROMPT } from './make-game-pieces';
export type { MakeGamePiecesBuildInput } from './make-game-pieces';

export { HOT_SEAT_PROBE_PROMPT } from './hot-seat-probe';
export type { HotSeatProbeBuildInput } from './hot-seat-probe';
export type { SuggestSkeletonBuildInput } from './suggest-skeleton';

export { WRITE_FORM_REQS_PROMPT } from './write-form-reqs';
export type { WriteFormReqsBuildInput } from './write-form-reqs';

export { WRITE_GRADER_PANEL_PROMPT } from './write-grader-panel';
export { REVIEW_PANEL_GRADE_PROMPT } from './review-panel-grade';
export { LESSON_ASK_PROMPT } from './lesson-ask';
export type { LessonAskBuildInput } from './lesson-ask';

export { SUPERVISE_DEFINITION_PROMPT } from './supervise-definition';
export type { WriteGraderPanelBuildInput } from './write-grader-panel';

import { LESSON_ASK_PROMPT } from './lesson-ask';
import { MULTIPLE_CHOICE_PROMPT } from './multiple-choice';
import { GRADE_SHORT_ANSWER_PROMPT } from './grade-short-answer';
import { ANNOTATION_PROMPT } from './annotation';
import { MC_FEEDBACK_PROMPT } from './mc-feedback';
import { TRAINING_PLAN_PROMPT } from './training-plan';
import { AUTOCOMPLETE_PROMPT } from './autocomplete';
import { CARD_AUTOFILL_PROMPT } from './autocomplete';
import { STUDY_NOTE_ANALYSIS_PROMPT } from './study-note';
import { DIAGNOSTIC_QUESTIONS_PROMPT, DIAGNOSTIC_GRADING_PROMPT, DIAGNOSTIC_REPORT_PROMPT } from './diagnostic';
import { SESSION_INSIGHT_PROMPT } from './session-insight';
import { EXTRACT_KLPS_PROMPT } from './extract-klps';
import { TRUE_FALSE_PROMPT } from './true-false';
import { SUMMARIZE_KLTS_PROMPT } from './summarize-klts';
import { PLACE_KLTS_PROMPT } from './place-klts';
import { SUGGEST_SKELETON_PROMPT } from './suggest-skeleton';
import { MAKE_GAME_PIECES_PROMPT } from './make-game-pieces';
import { HOT_SEAT_PROBE_PROMPT } from './hot-seat-probe';
import { WRITE_FORM_REQS_PROMPT } from './write-form-reqs';
import { WRITE_GRADER_PANEL_PROMPT } from './write-grader-panel';
import { REVIEW_PANEL_GRADE_PROMPT } from './review-panel-grade';
import { SUPERVISE_DEFINITION_PROMPT } from './supervise-definition';

/** All registry entries keyed by `id`, for introspection/tooling. */
export const PROMPT_REGISTRY = {
  [MULTIPLE_CHOICE_PROMPT.id]: MULTIPLE_CHOICE_PROMPT,
  [GRADE_SHORT_ANSWER_PROMPT.id]: GRADE_SHORT_ANSWER_PROMPT,
  [ANNOTATION_PROMPT.id]: ANNOTATION_PROMPT,
  [MC_FEEDBACK_PROMPT.id]: MC_FEEDBACK_PROMPT,
  [TRAINING_PLAN_PROMPT.id]: TRAINING_PLAN_PROMPT,
  [AUTOCOMPLETE_PROMPT.id]: AUTOCOMPLETE_PROMPT,
  [CARD_AUTOFILL_PROMPT.id]: CARD_AUTOFILL_PROMPT,
  [STUDY_NOTE_ANALYSIS_PROMPT.id]: STUDY_NOTE_ANALYSIS_PROMPT,
  [DIAGNOSTIC_QUESTIONS_PROMPT.id]: DIAGNOSTIC_QUESTIONS_PROMPT,
  [DIAGNOSTIC_GRADING_PROMPT.id]: DIAGNOSTIC_GRADING_PROMPT,
  [DIAGNOSTIC_REPORT_PROMPT.id]: DIAGNOSTIC_REPORT_PROMPT,
  [SESSION_INSIGHT_PROMPT.id]: SESSION_INSIGHT_PROMPT,
  [EXTRACT_KLPS_PROMPT.id]: EXTRACT_KLPS_PROMPT,
  [TRUE_FALSE_PROMPT.id]: TRUE_FALSE_PROMPT,
  [SUMMARIZE_KLTS_PROMPT.id]: SUMMARIZE_KLTS_PROMPT,
  [PLACE_KLTS_PROMPT.id]: PLACE_KLTS_PROMPT,
  [SUGGEST_SKELETON_PROMPT.id]: SUGGEST_SKELETON_PROMPT,
  [MAKE_GAME_PIECES_PROMPT.id]: MAKE_GAME_PIECES_PROMPT,
  [HOT_SEAT_PROBE_PROMPT.id]: HOT_SEAT_PROBE_PROMPT,
  [WRITE_FORM_REQS_PROMPT.id]: WRITE_FORM_REQS_PROMPT,
  [WRITE_GRADER_PANEL_PROMPT.id]: WRITE_GRADER_PANEL_PROMPT,
  [REVIEW_PANEL_GRADE_PROMPT.id]: REVIEW_PANEL_GRADE_PROMPT,
  [SUPERVISE_DEFINITION_PROMPT.id]: SUPERVISE_DEFINITION_PROMPT,
  [LESSON_ASK_PROMPT.id]: LESSON_ASK_PROMPT,
} as const;
