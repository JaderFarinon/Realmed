const { fail } = require('./whatsappAutomation')
const { amountForItem } = require('./financialTransfers')

const limit = 1_000_000_000_000
const inRange = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max
const validMoney = value => inRange(value, -limit, limit)
const legacyFields = {
  gross: 'Valor bruto R$', insurance: 'Valor convênio R$', net: 'Valor líquido R$',
  institution: 'Instituição R$', recipient: 'Acerto executante R$', rule: 'Regra executante',
}

function fromDemonstrative(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (Math.abs(value) < 0.005) return 0
    value = String(value)
  }
  if (typeof value !== 'string') return null
  let text = value.trim().replace(/R\$|RS|%|\s/gi, '')
  if (text.includes(',')) text = text.replace(/\./g, '').replace(',', '.')
  const match = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(text)
  if (!match) return null
  const fractions = (match[3] || '').padEnd(3, '0')
  const rounded = (Number(match[2]) * 100 + Number(fractions.slice(0, 2)) + Number(fractions[2] >= '5')) * (match[1] === '-' ? -1 : 1)
  return validMoney(rounded) ? rounded : null
}

function adjustmentOutput(snapshot, originalCents, amountCents) {
  const { calculation, ...source } = snapshot
  if (!source.legacy) return calculation ? { ...source, ...calculation } : source
  if (!calculation && amountCents === originalCents) return source
  const raw = { ...source.legacy.raw, ...calculation?.raw }
  const net = fromDemonstrative(raw[legacyFields.net])
  if (net !== null && amountCents !== null) {
    raw[legacyFields.recipient] = amountCents / 100
    raw[legacyFields.institution] = (net - amountCents) / 100
  }
  return { ...source, calculatedCents: calculation?.calculatedCents ?? originalCents,
    legacy: { ...source.legacy, raw, ruleType: calculation?.ruleType ?? source.legacy.ruleType,
      rulePercent: calculation ? calculation.rulePercent : source.legacy.rulePercent } }
}

function changeList(before, after, fields) {
  return fields.flatMap(([key, label, unit]) => {
    const previous = before[key] ?? null, next = after[key] ?? null
    return previous === next ? [] : [{ label, unit, before: previous, after: next }]
  })
}

function recalculateLegacy(snapshot, originalCents, amountCents, adjustment) {
  const { field, value, kind } = adjustment
  if (!['gross', 'insurance', 'net', 'institution', 'rule'].includes(field)) throw fail('Campo indisponível para o repasse V1.', 422)
  if (field === 'rule' ? !(kind === 'percent' ? inRange(value, 0, 10000) : kind === 'fixed' && validMoney(value)) : !validMoney(value)) {
    throw fail('Informe um valor válido ou um percentual entre 0 e 100.', 422)
  }
  const current = adjustmentOutput(snapshot, originalCents, amountCents).legacy
  if (!current?.raw) throw fail('O demonstrativo deste atendimento não está disponível.', 422)
  const before = Object.fromEntries(Object.entries(legacyFields).map(([key, name]) => [key, key === 'rule' ? current.raw[name] : fromDemonstrative(current.raw[name])]))
  const beforeRule = typeof before.rule === 'string' && before.rule.includes('%') ? 'percent'
    : typeof before.rule === 'string' && /r\$|rs$/i.test(before.rule) ? 'fixed' : null
  const ruleKind = field === 'rule' ? kind : beforeRule
  const rule = field === 'rule' ? value : fromDemonstrative(before.rule)
  const after = { ...before }
  if (field === 'gross') {
    if ([before.gross, before.insurance, before.net].some(part => part === null)) throw fail('Confira os valores do demonstrativo antes de alterar o bruto.', 422)
    after.insurance += value - before.gross
    after.net += value - before.gross
  }
  if (field !== 'rule') after[field] = value
  if (field === 'rule' && (ruleKind !== beforeRule || rule !== fromDemonstrative(before.rule))) {
    const formatted = new Intl.NumberFormat('pt-BR', { useGrouping: false, maximumFractionDigits: 2 }).format(value / 100)
    after.rule = kind === 'percent' ? formatted + '%' : 'R$ ' + formatted
  }
  if (after[field] === before[field]) return null
  if (after.net === null || (field !== 'institution' && (ruleKind === null || rule === null || (ruleKind === 'percent' && after.insurance === null)))) {
    throw fail('Confira o valor líquido, o valor do convênio e a regra do executante.', 422)
  }
  const calculatedCents = field === 'institution' ? snapshot.calculation?.calculatedCents ?? originalCents
    : ruleKind === 'fixed' ? rule : amountForItem(after.insurance, 1, rule)
  const payable = field === 'institution' ? after.net - value : calculatedCents
  after.recipient = payable
  after.institution = after.net - payable
  if (!validMoney(payable) || Object.keys(legacyFields).some(key => key !== 'rule' && after[key] !== null && !validMoney(after[key]))) {
    throw fail('O cálculo excede o limite de valores do repasse.', 422)
  }
  const raw = Object.fromEntries(Object.entries(legacyFields).map(([key, name]) => [name, key === 'rule' || after[key] === null ? after[key] : after[key] / 100]))
  return { amountCents: payable, calculation: { raw, calculatedCents,
    ruleType: ruleKind === 'percent' ? 'Percentual' : ruleKind === 'fixed' ? 'Valor fixo' : current.ruleType,
    rulePercent: ruleKind === 'percent' ? rule / 10000 : ruleKind === 'fixed' && after.insurance ? calculatedCents / after.insurance : null },
  changes: changeList(before, after, Object.entries(legacyFields).map(([key, label]) => [key, label, key === 'rule' ? 'text' : 'money'])) }
}

function recalculateProcedures(snapshot, originalCents, amountCents, adjustment) {
  const { field, value, procedureIndex } = adjustment
  const labels = { unitCents: 'Valor unitário', regularBps: 'Percentual principal', indicationBps: 'Percentual de indicação', regularCents: 'Parcela principal', indicationCents: 'Parcela de indicação' }
  const current = adjustmentOutput(snapshot, originalCents, amountCents)
  if (!Array.isArray(current.procedures) || !inRange(procedureIndex, 0, current.procedures.length - 1) ||
      !['unitCents', 'regularBps', 'indicationBps'].includes(field) || !inRange(value, 0, field === 'unitCents' ? 100000000 : 10000)) {
    throw fail('Confira o procedimento, o valor unitário e os percentuais.', 422)
  }
  const before = current.procedures[procedureIndex]
  if (!inRange(before.quantity, 1, 10000) || !Number.isSafeInteger(before[field])) throw fail('Este dado aguarda confirmação na origem.', 422)
  if (before[field] === value) return null
  const after = { ...before, [field]: value }
  for (const [percentage, amount] of [['regularBps', 'regularCents'], ['indicationBps', 'indicationCents']]) {
    after[amount] = Number.isSafeInteger(after.unitCents) && Number.isSafeInteger(after[percentage])
      ? amountForItem(after.unitCents, after.quantity, after[percentage]) : null
  }
  const procedures = current.procedures.map((procedure, index) => index === procedureIndex ? after : procedure)
  const sum = key => originalCents === null ? null : procedures.reduce((total, item) => total + (item[key] ?? 0), 0)
  const regularCents = sum('regularCents'), indicationCents = sum('indicationCents')
  const calculatedCents = originalCents === null ? null : regularCents + indicationCents
  if (calculatedCents !== null && !validMoney(calculatedCents)) throw fail('O cálculo excede o limite de valores do repasse.', 422)
  const name = `${after.code || 'Procedimento'} (${procedureIndex + 1})`
  const changes = changeList(before, after, Object.entries(labels).map(([key, label]) => [key, `${name} · ${label}`, key.endsWith('Bps') ? 'percent' : 'money']))
  return { amountCents: calculatedCents ?? amountCents, calculation: { procedures, regularCents, indicationCents, calculatedCents }, changes }
}

function recalculate(version, snapshot, originalCents, amountCents, adjustment) {
  if (!adjustment || typeof adjustment !== 'object' || Array.isArray(adjustment)) throw fail('Informe o campo que deseja alterar.', 422)
  return version === 'V1'
    ? recalculateLegacy(snapshot, originalCents, amountCents, adjustment)
    : recalculateProcedures(snapshot, originalCents, amountCents, adjustment)
}

module.exports = { adjustmentOutput, recalculate, fromDemonstrative }
