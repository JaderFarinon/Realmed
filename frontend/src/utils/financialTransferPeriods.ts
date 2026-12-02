export interface TransferPeriod {
  startOffset: number
  startDay: number | null
  endOffset: number
  endDay: number | null
  revision: number
}

export type TransferVersion = 'V1' | 'V2'

export const transferOriginLabels = {
  ATTENDANCE: 'Atendimento',
  BILLING: 'Cobrança',
  RECEIPT: 'Recebimento',
} as const
export type TransferOrigin = keyof typeof transferOriginLabels

export interface TransferInsurer {
  id: number
  name: string
  period: TransferPeriod
}

export const monthOffsets = [
  { value: -1, label: 'M−1 · Mês anterior' },
  { value: 0, label: 'M0 · Mês de referência' },
  { value: 1, label: 'M+1 · Mês posterior' },
]

export const transferDate = (value: string) => value.split('-').reverse().join('/')
export const transferMonth = transferDate
export const transferLabel = (value: { id: number; label?: string | null }) => value.label || `Repasse #${value.id}`

export function transferRange(month: string, period: TransferPeriod) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return ''
  const [year, monthNumber] = month.split('-').map(Number)
  function limit(offset: number, day: number | null) {
    const date = new Date(Date.UTC(year, monthNumber + offset, 0))
    if (day !== null) date.setUTCDate(Math.min(day, date.getUTCDate()))
    return date.toISOString().slice(0, 10)
  }
  const from = limit(period.startOffset, period.startDay)
  const to = limit(period.endOffset, period.endDay)
  return from <= to ? `${transferDate(from)} a ${transferDate(to)}` : 'Período inválido'
}

export function transferError(error: unknown, fallback: string) {
  return (error as { response?: { data?: { error?: string } } })?.response?.data?.error || fallback
}
