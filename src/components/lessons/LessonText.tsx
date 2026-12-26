import { toBlocks } from '@/lib/lessons/sections'

export function LessonText({ body }: { body: string }) {
  return (
    <div className="max-w-prose space-y-4 text-[17px] leading-relaxed">
      {toBlocks(body).map((b, i) =>
        b.kind === 'p' ? <p key={i}>{b.text}</p> : (
          <ul key={i} className="list-disc space-y-1.5 pl-5 marker:text-primary">{b.items.map((t, j) => <li key={j} className="pl-1">{t}</li>)}</ul>
        ),
      )}
    </div>
  )
}
