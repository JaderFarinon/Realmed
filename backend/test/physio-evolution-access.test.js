const test = require('node:test')
const assert = require('node:assert/strict')
const { POLICIES, DEFAULT_POLICY, normalizePolicy, canAccessEvolution } = require('../services/physioEvolutionAccess')

const date = '2026-11-23'
const at = time => Date.parse(`${date}T${time}:00-03:00`)
const session = (id, start, end, schedule = 'agenda-a') => ({ id, schedule_id: schedule, start_minute: start, end_minute: end })
const sessions = [session('previous', 720, 780), session('current', 780, 825), session('next', 825, 870), session('gap', 900, 945)]

test('evolution access defaults safely to the current session', () => {
  assert.equal(DEFAULT_POLICY, POLICIES.CURRENT_SESSION)
  assert.equal(normalizePolicy('invalid'), POLICIES.CURRENT_SESSION)
  assert.throws(() => normalizePolicy('invalid', true), { code: 'PHYSIO_EVOLUTION_ACCESS_INVALID' })
  assert.equal(canAccessEvolution({ sessions, target: sessions[1], date, now: at('13:20'), policy: POLICIES.CURRENT_SESSION }), true)
  assert.equal(canAccessEvolution({ sessions, target: sessions[0], date, now: at('13:20'), policy: POLICIES.CURRENT_SESSION }), false)
})

test('adjacent policy permits only immediate touching sessions in the same agenda', () => {
  for (const target of sessions.slice(0, 3)) assert.equal(canAccessEvolution({ sessions, target, date, now: at('13:20'), policy: POLICIES.CURRENT_AND_ADJACENT }), true)
  assert.equal(canAccessEvolution({ sessions, target: sessions[3], date, now: at('13:20'), policy: POLICIES.CURRENT_AND_ADJACENT }), false)
  assert.equal(canAccessEvolution({ sessions: [...sessions, session('other', 825, 870, 'agenda-b')], target: session('other', 825, 870, 'agenda-b'), date, now: at('13:20'), policy: POLICIES.CURRENT_AND_ADJACENT }), false)
})

test('day and unrestricted policies use server date without widening agenda scope', () => {
  assert.equal(canAccessEvolution({ sessions, target: sessions[3], date, now: at('08:00'), policy: POLICIES.DAY }), true)
  assert.equal(canAccessEvolution({ sessions, target: sessions[3], date: '2026-11-22', now: at('08:00'), policy: POLICIES.DAY }), false)
  assert.equal(canAccessEvolution({ sessions, target: sessions[3], date: '2026-11-22', now: NaN, policy: POLICIES.UNRESTRICTED }), true)
  assert.equal(canAccessEvolution({ sessions, target: null, date, now: at('13:20'), policy: POLICIES.UNRESTRICTED }), false)
})
