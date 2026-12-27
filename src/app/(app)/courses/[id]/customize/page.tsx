import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { auth } from '@/auth'
import { ChooseLessons } from '@/components/lessons/ChooseLessons'
import { PageHeader } from '@/components/ui/page-header'
import { loadCourse } from '@/lib/courses/load'

export const metadata: Metadata = { title: 'Choose your lessons', robots: { index: false, follow: false } }

export default async function CustomizeCoursePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await auth()
  if (!session?.user?.id) redirect(`/login?callbackUrl=${encodeURIComponent(`/courses/${id}/customize`)}`)
  const course = await loadCourse(session.user.id, id)
  if (!course) notFound()
  return (
    <div className="max-w-4xl">
      <PageHeader title="Choose your lessons" lede={`Keep what you need from ${course.title}. This changes the course for you only, and your progress is kept if you change your mind.`} />
      <ChooseLessons courseId={id} modules={course.modules} />
    </div>
  )
}
