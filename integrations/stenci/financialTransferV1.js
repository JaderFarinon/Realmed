const { fail } = require('../../backend/services/whatsappAutomation')
const { run } = require('../../backend/services/financialTransferV1Worker')

// Explicit remote IDs in the n8n generator. Only selected IDs are sent.
const unimed = new Set([
  '64da8897cc716f7d0719683a', '64da88f43b16127d52710db0', '67eec7b6736d1308f5e1d53c', '5e824f41907b920e6a4036bf',
  '68dd36aaa80ceab9fe3a1b9e',
])
const other = new Set([
  '69bd9a35f97b9fe00fdc39ca', '618aafcc0e98e60b7bc8b364', '68a4f4a6e2f2123e532b2024', '67eec8d241a6fa08f9bed4f4',
  '64da22632fd7b87caedd7ea2', '64da7b55b1944b0ad69786e6', '5e824f41907b920e6a4036ec', '605a1be9b66de80bcfe9428a',
  '68d684696c9ba347610a0263', '64da7745cc716f7d07e6c2b9', '64dd2516f9b3e30ad59445fe', '5e824f41907b920e6a4036f0',
  '64da7c613b16127d5240ad54', '64da7c79faeeec0ad4168153', '5e824f3f907b920e6a403541', '64da81edfaeeec0ad420fcc5',
  '64da821e2fd7b87cae2cbe4b', '5e824f3f907b920e6a403546', '672e144519f4b00b38139d4c', '5e824f41907b920e6a403697',
  '67e1e5890403ae08bb6fc10a', '64da83c76f67e67cce5d6bfb', '64da8417b1944b0ad6bb0728', '5e84adaecd75442bd22f37ea',
  '5e824f41907b920e6a40369b', '68e8eeed74234a2dfe1b6c47', '64da848f30337b0adbc2f555', '64da84e76f67e67cce5fdde3',
  '67e1e3993b32849eaab03b27', '64da855ae246a77ce6a34f40', '67eed457ea0aaf08bed03df4', '5e824f41907b920e6a403696',
  '64da85a66f67e67cce623909', '64dd26273d54f20b0061aa09', '5e82685896d637118beec306', '64dd263a0911db0ada9e6cd7',
  '64dd27056e4f1a0b03c17d83', '5e824f3e907b920e6a40348c', '64dd2752f9b3e30ad59768af', '5e824f41907b920e6a40372a',
  '6732106105fa5b03646802fc', '673210d073113d2be7fb6176', '68e8ef23d4314fc7cdb6a61e', '6074a2ab8a172e0bc8b8089b',
  '67eecabb736d1308f5e2d72b', '675722d7574ff73d518a1f3f', '673b277343051308f61447de', '66474feb5dc9810b341fa0d5',
  '6647500d5dc9810b341fc435', '5e824f41907b920e6a4036a9', '64da8610b1944b0ad6bd3171', '64da868e05bb2b7cc1b13b2d',
  '5e824f41907b920e6a4036aa', '64da86fb0df7577d7eecf19e', '64da8757e246a77ce6a5dd21', '5e824f41907b920e6a4036ab',
  '6a5693878cfb92383cd7c7c8', '697a0d84647a88b1c1bfc9df', '603d5fd53d86850bc08a4724', '67901301231b2d09cb40d5cf',
  '67901318231b2d09cb40d5ec', '60b64342cc43eb0c1c1b5441', '64da879105bb2b7cc1b2a699', '64da87e90df7577d7eee7e5b',
  '66d8514e00e3e5124ecfc969', '5e824f41907b920e6a4036b5', '679a1bcb45eb1a0a118a998d', '679a1be344276209d5e19d7b',
  '65b7eb551522584fd4e67abd',
])
const groupOf = id => unimed.has(id) ? 'unimed' : other.has(id) ? 'other' : null
// GET /v1/insurance-plans in the legacy report capture returns parent id and nested plan.id.
// billing-demonstrative calls its filter insuranceIds but receives those nested plan IDs.
const plansByProvider = Object.freeze({
  '69bd9a2ef97b9fe00fdc3767': ['69bd9a35f97b9fe00fdc39ca'],
  '66bfad776823720b2fa2ca9b': ['618aafcc0e98e60b7bc8b364', '68a4f4a6e2f2123e532b2024'],
  '64d2d2cc05534d1e15fc0478': ['67eec8d241a6fa08f9bed4f4', '64da22632fd7b87caedd7ea2', '64da7b55b1944b0ad69786e6', '5e824f41907b920e6a4036ec'],
  '64d2d1d905534d1e15fbe0b9': ['605a1be9b66de80bcfe9428a', '68d684696c9ba347610a0263', '64da7745cc716f7d07e6c2b9', '64dd2516f9b3e30ad59445fe'],
  '64d2d1a105534d1e15fbde53': ['5e824f41907b920e6a4036f0', '64da7c613b16127d5240ad54', '64da7c79faeeec0ad4168153'],
  '64d2d1ad05534d1e15fbde66': ['5e824f3f907b920e6a403541', '64da81edfaeeec0ad420fcc5', '64da821e2fd7b87cae2cbe4b'],
  '667c0469dd55b90b370878e8': ['5e824f3f907b920e6a403546', '672e144519f4b00b38139d4c'],
  '64d2d19605534d1e15fbdd02': ['5e824f41907b920e6a403697', '67e1e5890403ae08bb6fc10a', '64da83c76f67e67cce5d6bfb', '64da8417b1944b0ad6bb0728'],
  '6665c43dd09aa30b480aecf1': ['5e84adaecd75442bd22f37ea'],
  '64d2d18a05534d1e15fbdcee': ['5e824f41907b920e6a40369b', '68e8eeed74234a2dfe1b6c47', '64da848f30337b0adbc2f555', '64da84e76f67e67cce5fdde3', '67e1e3993b32849eaab03b27'],
  '64d2d46005534d1e15fc4f18': ['64da855ae246a77ce6a34f40', '67eed457ea0aaf08bed03df4', '5e824f41907b920e6a403696', '64da85a66f67e67cce623909'],
  '5f2dbb4b0ec8e81ee237d678': ['64dd26273d54f20b0061aa09', '5e82685896d637118beec306', '64dd263a0911db0ada9e6cd7'],
  '5f2dbb4b0ec8e81ee237d679': ['64dd27056e4f1a0b03c17d83', '5e824f3e907b920e6a40348c', '64dd2752f9b3e30ad59768af'],
  '67320ee36d17680dce348955': ['5e824f41907b920e6a40372a', '6732106105fa5b03646802fc', '673210d073113d2be7fb6176', '68e8ef23d4314fc7cdb6a61e'],
  '68248eadc7f82608c84f9eaa': ['6074a2ab8a172e0bc8b8089b'],
  '64d2d47f05534d1e15fc507c': ['67eecabb736d1308f5e2d72b', '675722d7574ff73d518a1f3f', '673b277343051308f61447de'],
  '66474eb88848e50b38eece0c': ['66474feb5dc9810b341fa0d5', '6647500d5dc9810b341fc435', '5e824f41907b920e6a4036a9'],
  '64d2d1ba05534d1e15fbde74': ['64da8610b1944b0ad6bd3171', '64da868e05bb2b7cc1b13b2d', '5e824f41907b920e6a4036aa'],
  '64d2d23205534d1e15fbf3b2': ['64da86fb0df7577d7eecf19e', '64da8757e246a77ce6a5dd21', '5e824f41907b920e6a4036ab'],
  '6a5693712f852ad4c636fa51': ['6a5693878cfb92383cd7c7c8'],
  '697a0d7a09b533177b1eee6d': ['697a0d84647a88b1c1bfc9df'],
  '67900a1c70864b09c69359e0': ['603d5fd53d86850bc08a4724', '67901301231b2d09cb40d5cf', '67901318231b2d09cb40d5ec'],
  '64d2d1c805534d1e15fbde85': ['60b64342cc43eb0c1c1b5441', '64da879105bb2b7cc1b2a699', '64da87e90df7577d7eee7e5b'],
  '67adf9d6e2270a09d8538618': ['66d8514e00e3e5124ecfc969'],
  '678ee25925b0100e35c5b7a6': ['5e824f41907b920e6a4036b5', '679a1bcb45eb1a0a118a998d', '679a1be344276209d5e19d7b'],
  '667c047831b9440b336fdf39': ['65b7eb551522584fd4e67abd'],
  '64d2d17d05534d1e15fbd764': ['64da8897cc716f7d0719683a', '64da88f43b16127d52710db0', '67eec7b6736d1308f5e1d53c', '5e824f41907b920e6a4036bf', '68dd36aaa80ceab9fe3a1b9e'],
})
const plansForProvider = providerId => plansByProvider[providerId] || []
const normalizeCode = value => String(value ?? '').replace(/\D/g, '')
const idPattern = /^[a-f0-9]{24}$/i
const datePattern = /^\d{4}-\d{2}-\d{2}$/
const error = () => fail('O Stenci retornou um demonstrativo ou catálogo incompleto.', 502, 'TRANSFER_V1_STENCI_INVALID')

function catalog(result) {
  if (!Array.isArray(result?.items) || result.hasMore === true) throw error()
  return result.items
}

async function listFinancialTransferV1Professionals(client) {
  client.assertAuthenticated()
  const found = new Map()
  const load = async query => {
    const result = await client.request('/v1/professionals', { base: 'apiX', query: { active: true, ...query } })
    if (!Array.isArray(result?.items) || typeof result.hasMore !== 'boolean') throw error()
    return result
  }
  const add = rows => {
    for (const row of rows) {
      if (row?.professional?.active === false) continue
      if (typeof row?.id !== 'string' || !idPattern.test(row.id) || typeof row.name !== 'string' || !row.name.trim()) throw error()
      const id = row.id.toLowerCase()
      found.set(id, { id, full_name: row.name.trim().slice(0, 255), active: true })
    }
  }
  const all = await load({ limit: 0 })
  if (!all.hasMore) add(all.items)
  else {
    let offset = 0, hasMore = true
    while (hasMore && offset < 10000) {
      const page = await load({ limit: 100, offset })
      const before = found.size
      add(page.items)
      if (page.hasMore && (!page.items.length || found.size === before)) throw error()
      hasMore = page.hasMore
      offset += page.items.length
    }
    if (hasMore) throw error()
  }
  return [...found.values()].sort((a, b) => a.full_name.localeCompare(b.full_name, 'pt-BR') || a.id.localeCompare(b.id))
}

async function financialTransferV1(client, { professionals, windows }, worker = run) {
  client.assertAuthenticated()
  if (!professionals.length || !windows.length || professionals.some(person => typeof person.external_id !== 'string' || !idPattern.test(person.external_id)) ||
      windows.some(window => !['unimed', 'other'].includes(window.group) || !datePattern.test(window.from) ||
        !datePattern.test(window.to) || window.from > window.to || !window.insuranceIds.length ||
        window.insuranceIds.some(id => groupOf(id) !== window.group))) {
    throw fail('Seleção inválida para o demonstrativo V1.', 422, 'TRANSFER_V1_SCOPE_INVALID')
  }
  const available = new Map((await listFinancialTransferV1Professionals(client)).map(person => [person.id, person]))
  const selected = professionals.map(person => ({ ...person, external_id: person.external_id.toLowerCase(),
    full_name: available.get(person.external_id.toLowerCase())?.full_name }))
  if (selected.some(person => !person.full_name)) {
    throw fail('Um profissional selecionado saiu da lista ativa do Stenci. Atualize a seleção e tente novamente.', 422, 'TRANSFER_V1_PROFESSIONAL_UNAVAILABLE')
  }

  const expenseByCode = new Map()
  let expensesLoaded = false
  const tablesByExpense = new Map()
  async function tablesFor(rows) {
    if (rows.length && !expensesLoaded) {
      const entries = catalog(await client.request('/v1/expenses', { query: { limit: 0, active: true } }))
      for (const entry of entries) {
        if (!idPattern.test(entry?.id)) continue
        const tuss = normalizeCode(entry.tuss?.code)
        const external = normalizeCode(entry.externalCode)
        if (tuss) expenseByCode.set(tuss, entry.id)
        if (external && !expenseByCode.has(external)) expenseByCode.set(external, entry.id)
      }
      expensesLoaded = true
    }
    const tables = {}
    for (const code of new Set(rows.map(row => normalizeCode(row['Código'])).filter(Boolean))) {
      const expenseId = expenseByCode.get(code)
      if (!expenseId) continue
      if (!tablesByExpense.has(expenseId)) {
        const received = catalog(await client.request('/v1/expense-tables', { query: { active: true, limit: 0, expenseId } }))
        tablesByExpense.set(expenseId, received.map(row => ({
          name: row.name, startDate: row.startDate, endDate: row.endDate,
          definition: { insuranceValue: row.definition?.insuranceValue },
        })))
      }
      tables[code] = tablesByExpense.get(expenseId)
    }
    return tables
  }
  const items = [], duplicates = {}
  for (const professional of selected) {
    duplicates[professional.id] = { other: 0, unimed: 0 }
    for (const window of windows) {
      const { token } = await client.request('/v1/download-token') || {}
      if (typeof token !== 'string' || !token.trim()) throw error()
      const data = await client.request('/v1/reports/billing-demonstrative', {
        method: 'POST', query: { token }, binaryLimit: 16 * 1024 * 1024,
        body: {
          printType: 'sheet', startDate: window.from, endDate: window.to, periodType: 'account', type: 'detailed',
          group: 'insurance', return: false, sort: 'date', insuranceIds: window.insuranceIds.join(','),
          professionalIds: professional.external_id, courtesy: false,
        },
      })
      if (!Buffer.isBuffer(data) || data.toString('ascii', 0, 2) !== 'PK') throw error()
      const parsed = await worker('parse', { workbook: data.toString('base64') })
      const result = await worker('calculate', { ...parsed, group: window.group, tables: await tablesFor(parsed.rows) })
      duplicates[professional.id][window.group] += result.duplicates
      if (items.length + result.rows.length > 25000) {
        throw fail('A seleção excede 25 mil itens neste demonstrativo.', 422, 'TRANSFER_V1_REPORT_LIMIT')
      }
      for (const item of result.rows) {
        items.push({ ...item, professionalId: professional.id,
          legacy: { ...item.legacy, accountPeriod: { from: window.from, to: window.to } } })
      }
    }
  }
  return { items, duplicates, professionals: selected }
}

module.exports = { financialTransferV1, listFinancialTransferV1Professionals, groupOf, plansForProvider }
