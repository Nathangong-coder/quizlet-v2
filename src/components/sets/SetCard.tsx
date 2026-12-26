import Link from 'next/link'
import { Card, CardHeader, CardTitle, CardDescription, CardFooter } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { CalendarDays, Layers, Link2, Lock } from 'lucide-react'
import { format } from 'date-fns'
import type { SetStudySummary } from '@/lib/sets/study-summary'
import { toSetVisibility } from '@/lib/sets/visibility'

interface SetCardProps {
  set: {
    id: string
    title: string
    description?: string | null
    visibility?: string
    _count?: {
      cards: number
    }
    createdAt: Date
  }
  /** Absent for a signed-out viewer, or for a set with no progress rows. */
  summary?: SetStudySummary
  /**
   * The creator's public handle, for a set that is not the viewer's.
   *
   * Optional because most callers render the viewer's OWN library, where "@you"
   * on every card is noise. Passed by "Jump back in", which deliberately mixes
   * your sets with ones shared to you — there, the ABSENCE of a credit is what
   * tells you a set is yours.
   *
   * NEVER `User.name`: that field comes from the OAuth provider and is usually
   * a real full name, so printing it would publish it to everyone a set reached.
   * No handle means no credit line.
   */
  ownerHandle?: string | null
}

export function SetCard({ set, summary, ownerHandle }: SetCardProps) {
  const cardCount = set._count?.cards ?? 0
  const shared = set.visibility !== undefined && toSetVisibility(set.visibility) !== 'private'

  return (
    <Link href={`/sets/${set.id}`} className="block group">
      <Card className="shadow-[var(--shadow-sm)] transition-[border-color,box-shadow,transform] group-hover:-translate-y-px group-hover:border-primary/50 group-hover:shadow-[var(--shadow-md)]">
        <CardHeader>
          <div className="flex justify-between items-start gap-2 mb-2">
            <Badge variant="secondary" className="flex gap-1 items-center">
              <Layers className="w-3 h-3" />
              {cardCount} cards
            </Badge>
            {/* Visibility shipped in queue item 1 and was shown nowhere in the
                list — the one place a learner scans to check what is shared. */}
            {set.visibility !== undefined && (
              <Badge
                variant="outline"
                className="flex gap-1 items-center shrink-0"
                title={!shared ? 'Only you can see this set' : set.visibility === 'members' ? 'Anyone signed in with the link can view this set' : 'Anyone with the link can view this set'}
              >
                {shared ? <Link2 className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                {shared ? 'Shared' : 'Private'}
              </Badge>
            )}
          </div>
          <CardTitle className="line-clamp-1 transition-colors group-hover:text-primary">
            {set.title}
          </CardTitle>
          <CardDescription className="line-clamp-2 min-h-[2.5rem]">
            {set.description || 'No description provided.'}
          </CardDescription>
        </CardHeader>

        {/*
          The study-signal row — mean confidence, "N of M studied" and a due
          badge — was removed deliberately, not lost. Scanning your own library
          should not mean being scored on every set in it. `summary` is still
          taken, and still drives the last-studied date below, which is an
          activity fact rather than a judgement.
        */}

        <CardFooter className="flex justify-between items-center text-xs text-muted-foreground">
          <div className="flex items-center gap-1 min-w-0">
            <CalendarDays className="w-3 h-3 shrink-0" />
            <span className="truncate">
              {summary?.lastStudiedAt
                ? `studied ${format(new Date(summary.lastStudiedAt), 'MMM d')}`
                : format(new Date(set.createdAt), 'MMM d, yyyy')}
            </span>
            {ownerHandle && (
              <>
                <span aria-hidden="true">·</span>
                <span className="truncate">{`@${ownerHandle}`}</span>
              </>
            )}
          </div>
          {/* A SPAN, not a Button. The whole card is already a link, and a
              <button> inside an <a> is invalid HTML — it also gave keyboard
              users a second stop that navigates to the same place. */}
          <span className="text-primary group-hover:underline">View Set</span>
        </CardFooter>
      </Card>
    </Link>
  )
}
