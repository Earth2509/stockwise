import type { DateRange } from './types'

const millisecondsPerDay = 86_400_000
const fullDate = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' })
const shortDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

function dateValue(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return null
  const timestamp = Date.parse(`${value}T00:00:00.000Z`)
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value ? timestamp : null
}

export function validateDateRange({ startDate, endDate }: DateRange) {
  const start = dateValue(startDate)
  const end = dateValue(endDate)
  if (start === null || end === null) return 'Enter a valid start date and end date.'
  if (start > end) return 'The end date must be on or after the start date.'
  if ((end - start) / millisecondsPerDay + 1 > 366) return 'Select a date range of up to 366 days.'
  return ''
}

export function formatDashboardDate(date: string) {
  return fullDate.format(new Date(`${date}T00:00:00Z`))
}

export function formatChartDate(date: string) {
  return shortDate.format(new Date(`${date}T00:00:00Z`))
}
