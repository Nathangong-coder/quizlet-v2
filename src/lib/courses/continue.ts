import { composeSetWhere, readableSetWhere } from '@/lib/sets/visibility'
import { loadLessonNav } from './load'

export interface ContinueLesson {
  courseId: string
  courseTitle: string
  setId: string
  title: string
  sections: number
  sectionsRead: number
}

/**
 * The lesson to go back to: the one last read or studied, or the one after it
 * once every part has been read. Null for someone who has not started a course.
 */
export async function loadContinue(viewerId: string): Promise<ContinueLesson | null> {
  const { prisma } = await import('@/lib/db')
  const readable = readableSetWhere(viewerId)
  const inCourse = { AND: [readable, { courseLesson: { isNot: null } }] }
  const [read, studied, drilled] = await Promise.all([
    prisma.sectionRead.findFirst({ where: { userId: viewerId, section: { set: inCourse } }, orderBy: { readAt: 'desc' }, select: { readAt: true, section: { select: { setId: true } } } }),
    prisma.cardProgress.findFirst({ where: { userId: viewerId, lastSeenAt: { not: null }, card: { set: inCourse } }, orderBy: { lastSeenAt: 'desc' }, select: { lastSeenAt: true, card: { select: { setId: true } } } }),
    prisma.cardProgress.findFirst({ where: { userId: viewerId, lastSeenAt: { not: null }, card: { set: { deckOf: { is: inCourse } } } }, orderBy: { lastSeenAt: 'desc' }, select: { lastSeenAt: true, card: { select: { set: { select: { deckOfId: true } } } } } }),
  ])
  const last = [
    { at: read?.readAt, setId: read?.section.setId },
    { at: studied?.lastSeenAt, setId: studied?.card.setId },
    { at: drilled?.lastSeenAt, setId: drilled?.card.set.deckOfId },
  ].flatMap((x) => (x.at && x.setId ? [{ at: x.at.getTime(), setId: x.setId }] : [])).sort((a, b) => b.at - a.at)[0]
  if (!last) return null

  const lesson = async (setId: string) => {
    const [nav, set] = await Promise.all([
      loadLessonNav(viewerId, setId),
      prisma.set.findFirst({ where: composeSetWhere(viewerId, { id: setId }), select: { lessonSections: { select: { reads: { where: { userId: viewerId }, select: { userId: true } } } } } }),
    ])
    if (!nav || !set) return null
    return { nav, sections: set.lessonSections.length, sectionsRead: set.lessonSections.filter((s) => s.reads.length > 0).length }
  }
  let setId = last.setId
  let found = await lesson(setId)
  if (found && found.sectionsRead === found.sections) {
    if (!found.nav.next) return null
    setId = found.nav.next.setId
    found = await lesson(setId)
  }
  if (!found) return null
  return { courseId: found.nav.courseId, courseTitle: found.nav.courseTitle, setId, title: found.nav.title, sections: found.sections, sectionsRead: found.sectionsRead }
}
