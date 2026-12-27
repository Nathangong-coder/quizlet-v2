# Question bank, courses and problem sets

Built 2026-12-26. The owner's ask: take a 2,725-question interview bank, make it "smaller flashcard
sets people can use", and add "a more readable, studiable format besides flashcards" — problem sets
or courses.

## The bank is not in this repo, on purpose

It holds material from paid guides and club interview logs, and this repo is public. What is
committed is `scripts/data/ib-question-bank.curriculum.json` (question **ids**, our own lesson titles
and key ideas) and `ib-question-bank.lessons.json` (our own teaching text). Never commit a question, an answer or a fixture copied from the bank; tests
use made-up ones, and `.gitignore` covers the file names.

## Shape

- A **lesson is an ordinary `Set`**. Flashcards, Review, quizzes, games and categories work on it with
  no second card model. `CourseLesson` puts sets in order under a `Course`, with the key ideas.
- `CardSource` is a one-to-one sidecar on `Card` for what a plain card has no column for: the bank id,
  parent question, difficulty, type, banks, other wordings, answer kind, `core` (learn first).
- `CardResponse` is a learner's own written answer. Private to them, never graded.
- A course has **no visibility of its own**. It is readable exactly where its sets are.

## `members` visibility

New fourth value on `Set.visibility`: readable by anyone **signed in**, never by a signed-out visitor.
`link` was not enough — it serves the page to anyone. `ANONYMOUS_VISIBILITIES` is written out rather
than derived, so a future state must opt in to being public. A `members` set cannot be forked by
someone else, because a copy could then be published. The course page offers only "Only me" and
"Anyone signed in".

## Importing: `npm run import:bank`

Matches on question id only, never text. `planImport` (`src/lib/courses/plan.ts`) is pure, and
`--dry-run` runs the same function.

| The bank says | The card |
|---|---|
| New question | Created in its lesson (or "More <topic> questions" if the outline has never seen it) |
| New wording | Follows the bank |
| New answer | Follows the bank, unless the owner edited or approved the answer; then it is kept and listed |
| New labels | Follow the bank, unless the owner changed difficulty or type; those two are kept |
| Question gone | Moved to a private "retired questions" set with its study history. Not deleted |
| Question back | Moved back |

An edit is detected by hash: `CardSource.answerHash` is the hash of the text last imported, so a card
whose text no longer matches was edited. `--core-only` retires nothing.

## Problem sets

`/sets/[id]/problems` works on **any** set. Marking a problem calls `recordReview`, the same write
Review makes. No latency is sent: all the problems are on screen, so there is no honest start time.
Printing gives the questions, then an answer key on its own page. `/courses/[id]/practice` draws a set
by topic, difficulty, type, bank and what was missed; the seed is in the URL.

A behavioral card's text is a list of what to cover, not an answer. The label is stored as part of the
card text so flashcards and quizzes show it too, and the page gives room to write a story.

## Lessons

The owner's second ask: "a way to take notes / build it into lessons that they can learn (not just the
Qs) ... go through via a section & customize this".

- **`LessonSection` hangs off `Set`, not `CourseLesson`**, so any set can have a lesson. A section is a
  title, plain text, an optional worked example (steps shown one at a time) and an optional quick
  check. Plain text on purpose: blank line = paragraph, "- " = bullet, nothing can become HTML
  (`src/lib/lessons/sections.ts`).
- `/sets/[id]/learn` shows one section at a time, opens at the first unread one, and ends on the key
  ideas and five problems. `SectionRead` is progress only. **Reading never moves study memory**:
  having read something is not evidence of knowing it.
- `/sets/[id]/learn/edit` is the owner's editor. `notesToSections` turns one of their study notes into
  a first draft; it never drops text.
- The importer writes the text and treats it like an answer: `CourseLesson.sectionsHash` is the hash
  last imported, so a lesson the owner has edited (or emptied) is kept and reported. Sections are
  matched by title, so a reworded one keeps who has read it.
- Forking a set copies its lesson.

## Notes

One note per learner per set: an ordinary `StudyNote` with `setId`, so it is also on `/notes`, in
folders and in the note analysis. It autosaves, so `saveSetNote` writes only if the stored text is
still what the page last saw. Without that, an old tab would silently replace newer notes. "Make a
card" uses the selected text as the answer.

## Making it your own

All per learner. The set, its owner and other learners are untouched, and nothing from a `members` set
is copied.

- `LessonLeftOut`: `/courses/[id]/customize`. Left-out lessons leave the outline, totals, "Continue",
  previous/next and practice.
- `CardLeftOut`: "Leave out" on a problem. It leaves problems, practice, totals, the flashcard deck,
  Review and quizzes. The set page's term list still shows every card. Games do not read it yet.
  `cardsForMe`/`lessonsForMe` (`src/lib/lessons/mine.ts`) are preferences, **never access guards**.
- `LearnerCard`: a learner's own card lives in a private set they own ("My cards: ..."), one per
  course; the row says which set's problem page it also appears on, for them only.

## Deliberate limits

- **Key points are not authored for imported cards.** The cron skips them (`source: { is: null }`), or
  2,725 cards would hold its queue for years. Starting a quiz still extracts for that lesson on the
  learner's own key. To author one properly: `npm run author-klps -- --set <id>`.
- The library and the Start here pickers leave course sets out (`NOT_A_COURSE_SET`); search finds them.
- A card the owner deletes in the set builder comes back on the next import. Retire it in the bank.

## Lectures, live models, highlights and questions (2026-12-27)

The owner's third ask: in-depth, lecture-style lessons in the spirit of the BIWS/IBIG guides, but
interactive and better organized, with highlighting, annotation and asking about a passage.

- **Text.** The 51 lessons in accounting, enterprise value, valuation, DCF, M&A and LBO are now full
  lectures (about 50,000 words): a big picture, what to remember, fine details, common mistakes, how to say
  it, worked steps and checks. The guides were used for coverage only. **They are paid and this repo is
  public: every passage, number and example here is our own, and no guide text may be committed.** An
  eight-word overlap scan against them found only stock phrases. The other 64 lessons keep their short text;
  no guide was supplied for those topics.
- **Format.** `Section.body` is still plain text. `parseLecture` (`src/lib/lessons/markup.ts`, pure) reads
  `###`, tables, `=` formulas, numbered lists and `:::` blocks (`remember`, `detail`, `mistake`, `say`,
  `reveal`, `steps`, `choice`, `number`, `model`). A block it cannot read stays on the page as text, so an
  owner's typing never vanishes. HTML is never interpreted.
- **Live models** (`src/lib/lessons/models.ts`, pure; `LiveModel.tsx`): 23 small calculators, from the three
  statements to an LBO. Tests check that the balance sheet balances for every event and that shortcuts agree
  with the long way. Checks and models score nothing and never write to study memory.
- **Recap.** The last step collects every `remember` and `detail` block, so there is no second copy.
- **Highlights** (`Highlight`, `HighlightAnswer`): private to the learner. Every rendered span carries its
  offset in the section's plain text; an anchor is `start + quote + 32 characters of lead`
  (`src/lib/lessons/anchor.ts`). The server re-cuts the quote from its own copy of the lesson. If an edit
  moves the words, the highlight follows them; if it removes them, or the section, the highlight stays
  in the list marked "No longer in the lesson" (`sectionId` is `SetNull`), because the note on it is the
  learner's own.
- **Asking** is the AI task `lesson-ask` on the learner's own credentials. The prompt gets the passage, its
  section and the last four questions on it, and no learner profile. At most 20 questions a highlight and
  500 highlights a set.
