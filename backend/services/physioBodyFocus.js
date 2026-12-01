const { createHash } = require('node:crypto')
const { serialize } = require('./evaluationValidation')

const pointLabels = { PAIN: 'Dor', LIMITATION: 'Limitação', ATTENTION: 'Atenção' }
const fail = (message, code, status) => Object.assign(new Error(message), { code, status })

async function bodyFocus(db, processId, bindings, requestedKey = '') {
  if (typeof requestedKey !== 'string' || !/^(?:[a-f0-9]{64})?$/.test(requestedKey)) {
    throw fail('Selecione um ponto válido do mapa corporal.', 'PHYSIO_BODY_POINT_INVALID', 422)
  }
  const row = processId ? await db('physiotherapy_evaluations')
    .where({ guide_process_id: processId, status: 'COMPLETED' }).first('body_marks') : null
  const savedMarks = serialize(row)?.body_marks
  const marks = Array.isArray(savedMarks) ? savedMarks : []
  const byKey = new Map(bindings.map(binding => [binding.body_point_key, binding]))
  const general = byKey.get('')
  const points = new Map()
  for (const [index, mark] of marks.entries()) {
    if (!mark || !Object.hasOwn(pointLabels, mark.kind) || ![mark.x, mark.y].every(value => Number.isFinite(value) && value >= 0 && value <= 1)) continue
    const key = createHash('sha256').update(JSON.stringify([mark.kind, mark.x, mark.y])).digest('hex')
    if (!points.has(key)) points.set(key, {
      key, number: index + 1, kind: mark.kind, x: mark.x, y: mark.y,
      label: `Ponto ${index + 1} · ${pointLabels[mark.kind]}`,
      covered: general?.state === 'FINISHED' || byKey.get(key)?.state === 'FINISHED',
    })
  }
  const binding = byKey.get(requestedKey) || null
  if (requestedKey && !points.has(requestedKey) && !binding) {
    throw fail('O mapa corporal mudou. Confira os pontos da avaliação.', 'PHYSIO_BODY_POINT_UNAVAILABLE', 409)
  }
  return {
    binding,
    key: requestedKey,
    label: binding?.body_point_label || points.get(requestedKey)?.label || null,
    points: [...points.values()],
    coveredByGeneral: Boolean(requestedKey && general?.state === 'FINISHED'),
    requiresPoint: !requestedKey && !general && bindings.length > 0,
    canChooseGeneral: Boolean(general || !bindings.length),
    completed: bindings.filter(item => item.state === 'FINISHED').map(item => ({
      key: item.body_point_key,
      label: item.body_point_label || 'Evolução geral',
    })),
  }
}

module.exports = { bodyFocus }
