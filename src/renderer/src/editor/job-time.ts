import type { JobInfo } from '@shared/ipc'
import { t } from '../i18n'

/** „35 % · noch 2 min“ – Restzeit aus bisherigem Tempo (erst ab 3 %, vorher zu ungenau). */
export function remaining(job: JobInfo): string {
  const pct = `${Math.round(job.progress * 100)} %`
  if (!job.startedAt || job.progress < 0.03) return pct
  const elapsed = (Date.now() - job.startedAt) / 1000
  const rest = (elapsed / job.progress) * (1 - job.progress)
  const m = Math.floor(rest / 60)
  return `${pct} · ${t('noch {time}', { time: m > 0 ? `${m} min` : `${Math.round(rest)} s` })}`
}
