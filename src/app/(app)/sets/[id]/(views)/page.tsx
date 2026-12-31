import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { notFound } from 'next/navigation'
import FlashcardSection from '@/components/flashcard/FlashcardSection'
import { TermsList } from '@/components/sets/TermsList'
import { SetListToggle } from '@/components/sets/SetListToggle'
import { KlpCardPanel } from '@/components/klp/KlpCardPanel'
import { loadCardKlpGraphs } from '@/lib/klp/card-graphs'
import { isAdmin } from '@/lib/auth/roles'
import { PracticePanel } from '@/components/lessons/PracticePanel'
import { ActivityTiles } from '@/components/sets/ActivityTiles'
import { DiagnosticPrompt } from '@/components/diagnostic/DiagnosticPrompt'
import { loadParentQuestions } from '@/lib/courses/load'
import { loadDeck } from '@/lib/lessons/load'
import { cardsForMe } from '@/lib/lessons/mine'
import { readableSetWhere } from '@/lib/sets/visibility'
import { normalizeTextMarks } from '@/lib/cards/content'

/**
 * Study — what you DO with the set.
 *
 * Deliberately unchanged in substance. The study flow was the one part of the
 * app nobody complained about, so this view kept its activity tiles, its
 * carousel and its full term list; what left was the header (now in the
 * layout, shared by all three tabs) and the outline "Concepts" button (now the
 * Knowledge tab).
 *
 * CATEGORY CHIPS AND CONFIDENCE STAY ON THE CARDS. Knowledge AGGREGATES them;
 * it does not take them away. A chip on a card answers "what is this?" in
 * context; the same data on Knowledge answers "how am I doing across them?"
 * Those are different questions, and the second does not replace the first.
 *
 * ON THE ENFORCED_PATHS CHECKLIST. The layout above also reads the set through
 * `readableSetWhere`, but this page issues its OWN read for the cards and must
 * carry its own guard — a layout's check is not inherited by a page's query,
 * and relying on it would be a guard that exists somewhere else.
 */
export default async function SetStudyPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ list?: string }>
}) {
  const { id } = await params
  const { list } = await searchParams
  const session = await auth()
  const viewerId = session?.user?.id ?? null
  const viewerIsAdmin = isAdmin(session?.user?.role)
  const listView = list === 'klp' ? 'klp' : 'terms'

  const [set, progressList, kept, facts] = await Promise.all([
    prisma.set.findFirst({
      where: { id, ...readableSetWhere(viewerId) },
      select: {
        id: true,
        title: true,
        userId: true,
        deckOfId: true,
        _count: { select: { lessonSections: true } },
        cards: {
          orderBy: { position: 'asc' },
          include: {
            contentBlocks: { orderBy: { position: 'asc' } },
            categoryAssignments: { include: { category: true } },
            // For the diagnostic prompt: is there anything to diagnose?
            _count: { select: { klps: { where: { supersededAt: null } } } },
          },
        },
        // The prompt is for a set the viewer has NOT diagnosed yet.
        diagnosticAttempts: viewerId ? { where: { userId: viewerId, status: 'completed' }, take: 1, select: { id: true } } : false,
      },
    }),
    viewerId
      ? prisma.cardProgress.findMany({
          where: { userId: viewerId, card: { setId: id } },
          select: { cardId: true, confidence: true, starred: true },
        })
      : Promise.resolve([]),
    prisma.card.findMany({ where: { setId: id, set: readableSetWhere(viewerId), ...cardsForMe(viewerId) }, select: { id: true } }),
    loadDeck(viewerId, id),
  ])

  if (!set) notFound()

  // Loaded only for the view that shows it. `readableSetWhere` above has
  // already authorised this set for this viewer; `loadCardKlpGraphs` gates
  // nothing itself, so the guard has to be the one immediately above it.
  const klpGraphs = listView === 'klp' ? await loadCardKlpGraphs(id) : []

  const partOf = await loadParentQuestions(id)

  const progressByCardId = new Map(progressList.map((p) => [p.cardId, p]))

  const cards = set.cards.map((c) => ({
    id: c.id,
    term: c.term,
    definition: c.definition,
    categories: c.categoryAssignments.map((a) => ({
      name: a.category.name,
      color: a.category.color,
    })),
    contentBlocks: c.contentBlocks.map((b) => ({
      id: b.id,
      type: b.type as 'text' | 'image' | 'video' | 'file',
      position: b.position,
      side: b.side as 'term' | 'definition',
      text: b.text ?? undefined,
      assetId: b.assetId ?? undefined,
      marks: normalizeTextMarks(b.marks, (b.text ?? '').length),
    })),
  }))

  // The deck is the learner's; the list below is the whole set, so a card they
  // left out can still be looked up.
  const keptIds = new Set(kept.map((c) => c.id))
  const deck = cards.filter((c) => keptIds.has(c.id))

  const offerDiagnostic = viewerId !== null && set.cards.some((c) => c._count.klps > 0) && (!set.diagnosticAttempts || set.diagnosticAttempts.length === 0)

  return (
    <>
      {facts
        ? <div className="mb-8"><PracticePanel setId={id} deck={facts} questions={deck.length} signedIn={viewerId !== null} /></div>
        : <ActivityTiles id={id} userId={viewerId ?? undefined} canWriteLesson={set.userId === viewerId && set._count.lessonSections === 0 && !set.deckOfId} isDeck={set.deckOfId !== null} />}
      {offerDiagnostic && <DiagnosticPrompt setId={id} setTitle={set.title} />}

      {deck.length > 0 && <FlashcardSection cards={deck} />}

      <div className="space-y-4">
        {!set.deckOfId && <SetListToggle setId={id} current={listView} />}

        {listView === 'klp' ? (
          klpGraphs.length === 0 ? (
            <p className="py-8 text-sm text-muted-foreground">
              This set has no key points yet. They are written when a card is analysed &mdash; a set
              whose cards were only just added will not have them.
            </p>
          ) : (
            <div className="space-y-4">
              {klpGraphs.map((g) => (
                <KlpCardPanel
                  key={g.cardId}
                  cardTerm={g.cardTerm}
                  cardDefinition={g.cardDefinition}
                  klps={g.klps}
                  relations={g.relations}
                  separation={g.separation}
                  status={g.status}
                  isAdmin={viewerIsAdmin}
                />
              ))}
            </div>
          )
        ) : (
          <TermsList
            cards={cards}
            progressMap={progressByCardId}
            userId={viewerId ?? undefined}
            setId={id}
            partOf={partOf}
          />
        )}
      </div>
    </>
  )
}
