import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { auth } from '@/auth'
import { LessonEditor } from '@/components/lessons/LessonEditor'
import { loadLessonEditor } from '@/lib/lessons/load'

export const metadata: Metadata = { title: 'Edit lesson', robots: { index: false, follow: false } }

/** `/sets/[id]/learn/edit` - owner only (`loadLessonEditor` looks the set up by its owner). */
export default async function EditLessonPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await auth()
  if (!session?.user?.id) redirect(`/login?callbackUrl=${encodeURIComponent(`/sets/${id}/learn/edit`)}`)
  const page = await loadLessonEditor(session.user.id, id)
  if (!page) notFound()
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <p className="label">{page.set.title}</p>
      <h1 className="mb-6 mt-1 font-heading text-3xl font-bold tracking-tight">{page.sections.length > 0 ? 'Edit the lesson' : 'Write a lesson'}</h1>
      <LessonEditor page={page} />
    </div>
  )
}
