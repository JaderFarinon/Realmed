const { createHash } = require('node:crypto')
const { timestamp } = require('./receptionAgendaRead')

function digest(value) {
  const ordered = JSON.stringify(value, (_, item) => item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item)
  return createHash('sha256').update(ordered).digest('hex')
}

const procedureTypes = new Set(['session', 'procedure', 'consultation', 'evaluation'])

function procedureTerms(item) {
  const service = item?.expense
  const amounts = item && [item.factor, item.unitInsurance, item.unitParticular, item.totalInsurance, item.totalParticular]
  if (!procedureTypes.has(service?.type) || !service.id || !service.code || !Number.isFinite(item.quantity) || item.quantity <= 0 ||
      !amounts.every(value => Number.isFinite(value) && value >= 0))
    return null
  return [service.id, service.code, service.type, item.quantity, ...amounts]
}

function financiallyUntouched(item) {
  const billing = item.billing
  const untouchedBilling = billing == null || (typeof billing === 'object' && !Array.isArray(billing) &&
    Object.entries(billing).every(([key, value]) => ['accountId', 'status'].includes(key) && value == null))
  return item.paid === false && item.return === false && item.paidAt == null &&
    item.accountId == null && item.cashRegisterEntryId == null && untouchedBilling
}

function expenseProfile(row) {
  const expenses = row.expenses
  if (!Array.isArray(expenses)) return { expenseRevision: null, expenseTerms: null, expenseCopyable: false }
  const expenseRevision = digest(expenses)
  const expenseCount = expenses.length
  const terms = expenses.map(procedureTerms)
  if (!terms.length || terms.some(item => !item))
    return { expenseRevision, expenseCount, expenseTerms: null, expenseCopyable: false }
  // Keep single-procedure previews compatible. Sort multiple rows without discarding duplicates.
  const expenseTerms = terms.length === 1 ? digest(terms[0]) : digest(terms.map(item => JSON.stringify(item)).sort())
  return {
    expenseRevision,
    expenseCount,
    expenseTerms,
    expenseCopyable: expenses.every(financiallyUntouched),
  }
}

function expenseAssessment(series, now) {
  if (series.every(row => row.hasExpenses === false)) return { terms: null }
  const root = series.find(row => row.id === row.bundleId)
  const future = series.filter(row => ['scheduled', 'confirmed'].includes(row.status) && timestamp(row.startAt) > +now)
  // Only the new appointment must be financially independent. The full
  // expense revision of every existing member is reconciled separately.
  if (!root?.expenseTerms || !future.length || series.some(row => !row.expenseRevision) ||
      future.some(row => row.expenseTerms !== root.expenseTerms))
    return { problem: 'Os procedimentos ou valores do primeiro atendimento e dos horários futuros precisam ser conferidos no Stenci.' }
  return { terms: root.expenseTerms }
}

function expensePlan(series, now) {
  const assessment = expenseAssessment(series, now)
  return assessment.problem ? null : assessment
}

module.exports = { expenseProfile, expenseAssessment, expensePlan }
