import { useEffect, useState } from 'react'
import { Loader2, TriangleAlert, X } from 'lucide-react'
import type { JobInfo } from '@shared/ipc'
import { remaining } from './job-time'
import { useEditor } from './store'
import { t } from '../i18n'

/** Hintergrund-Aufgaben: Fortschritt, Restzeit, Abbrechen. */
export function JobsIndicator(): React.JSX.Element | null {
  const jobs = useEditor((s) => s.jobs)
  const [open, setOpen] = useState(false)
  const [, tick] = useState(0)
  // Restzeit sekündlich neu berechnen
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(id)
  }, [])

  const active = jobs.filter((j) => j.state === 'running' || j.state === 'queued')
  const errors = jobs.filter((j) => j.state === 'error')
  if (!active.length && !errors.length) return null
  const main = active.find((j) => j.state === 'running') ?? active[0]

  return (
    <div className="relative">
      <button onClick={() => setOpen(!open)} className="flex items-center gap-2 rounded-control bg-surface-2 px-3 py-1.5 text-xs hover:bg-border">
        {main ? <Loader2 size={14} className="animate-spin text-accent" /> : <TriangleAlert size={14} className="text-danger" />}
        {main ? (
          <>
            <span className="max-w-56 truncate">{main.label}</span>
            <span className="font-mono text-muted">{Math.round(main.progress * 100)} %</span>
            {active.length > 1 && <span className="text-muted">+{active.length - 1}</span>}
          </>
        ) : (
          <span>{t('{n} Fehler', { n: errors.length })}</span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 z-50 mt-1 w-[26rem] space-y-2 rounded-panel border border-border bg-surface p-3 shadow-xl">
          {[...active, ...errors].map((j) => (
            <JobRow key={j.id} job={j} />
          ))}
        </div>
      )}
    </div>
  )
}

function JobRow({ job }: { job: JobInfo }): React.JSX.Element {
  return (
    <div className="text-xs">
      <div className="flex items-center gap-2">
        <span className="flex-1 truncate">{job.label}</span>
        <span className="text-muted">{job.state === 'queued' ? t('wartet') : job.state === 'error' ? t('Fehler') : remaining(job)}</span>
        {(job.state === 'running' || job.state === 'queued') && (
          <button onClick={() => window.veyra.jobsCancel(job.id)} className="rounded p-0.5 hover:bg-border" title={t('Abbrechen')}>
            <X size={13} />
          </button>
        )}
      </div>
      {job.state === 'error' ? (
        <div className="mt-1 line-clamp-2 text-danger">{job.error}</div>
      ) : (
        <div className="mt-1 h-1.5 overflow-hidden rounded bg-border">
          <div className="h-full bg-accent transition-all" style={{ width: `${job.progress * 100}%` }} />
        </div>
      )}
    </div>
  )
}

