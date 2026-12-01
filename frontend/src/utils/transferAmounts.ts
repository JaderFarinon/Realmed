const decimal = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false })
const real = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

export const currency = (cents: number | null) => cents === null ? '—' : real.format(cents / 100)
export const percentage = (bps: number | null) => bps === null ? '—' : `${decimal.format(bps / 100)}%`
export const decimalInput = (value?: number) => value === undefined ? '' : decimal.format(value / 100)

export function hundredths(input: string) {
  const match = /^(\d+)(?:[,.](\d{1,2}))?$/.exec(input.trim())
  if (!match) return null
  const value = Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'))
  return Number.isSafeInteger(value) ? value : null
}
