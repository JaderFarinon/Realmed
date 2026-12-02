// Synthetic demonstrative: exercises the legacy parser and exports without a Stenci account.
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const { financialTransferV1 } = require('../integrations/stenci/financialTransferV1')
const { run } = require('../backend/services/financialTransferV1Worker')
const { reviewTransfers } = require('../backend/services/financialTransferReview')

const python = process.env.REALMED_TRANSFER_V1_PYTHON || (process.platform === 'win32' ? 'python' : 'python3')
const program = String.raw`
from datetime import datetime
from io import BytesIO
import sys
from openpyxl import Workbook
w = Workbook()
s = w.active
s.title = "contas"
s.append(["Demonstrativo"])
s.append(["Período de conta"])
s.append([])
s.append(["Convênio", "Data atendimento", "Paciente", "Código", "Procedimento", "Valor convênio R$",
          "Valor bruto R$", "Valor líquido R$", "Recebido através", "Regra executante", "Instituição R$", "Acerto executante R$"])
def row(patient, hour, rule, amount):
    return ["Convênio sintético", datetime(2026, 6, 15, hour), patient, "20103492",
            "Sessão de teste", 100, 100, 100, "Convênio", rule, 60, amount]
s.append(row("Paciente fictício A", 8, "40%", 40))
s.append(row("Paciente fictício A", 8, "40%", 40))
s.append(row("Paciente fictício B", 9, "R$ 31,555", 31.55))
s.append(row("Paciente fictício C", 10, "25%", 30))
s.append(row("Paciente fictício D", 11, "R$ -2,00", -2))
s.append(["Total"])
buffer = BytesIO()
w.save(buffer)
sys.stdout.buffer.write(buffer.getvalue())
`
const verify = String.raw`
from io import BytesIO
import sys
from openpyxl import load_workbook
w = load_workbook(BytesIO(sys.stdin.buffer.read()), read_only=True, data_only=True)
assert w.sheetnames == ["Resumo", "Outros convênios", "Unimed", "Erros", "Alertas"]
assert w["Resumo"]["A2"].value == "Identificação: Unidade Hauer"
totals = {a: b for a, b, *_ in w["Resumo"].iter_rows(min_row=3, values_only=True)}
assert totals["Valor total a pagar"] == 109.56, totals["Valor total a pagar"]
assert totals["Duplicatas removidas"] == 1
assert totals["Erros"] == 1
assert totals["Alertas"] == 4
assert any("2 ocorrências" in str(row[-1]) for row in w["Alertas"].iter_rows(min_row=5, values_only=True))
headers = [cell.value for cell in w["Outros convênios"][4]]
assert "Ajuste no Realmed" in headers and "Valor calculado original R$" in headers
assert any(row[headers.index("Ajuste no Realmed")] == "Sim" for row in w["Outros convênios"].iter_rows(min_row=5, values_only=True))
`

async function main() {
  await run('check')
  const source = spawnSync(python, ['-I', '-c', program])
  assert.equal(source.status, 0, source.stderr.toString())
  const calls = []
  const externalId = 'b'.repeat(24)
  const client = {
    assertAuthenticated() {},
    async request(route, config) {
      calls.push({ route, config })
      if (route === '/v1/professionals') {
        assert.deepEqual(config, { base: 'apiX', query: { limit: 0, active: true } })
        return { items: [{ id: 'a'.repeat(24), name: 'Profissional fictício' },
          { id: externalId, name: 'Profissional de outra unidade' }], hasMore: false }
      }
      if (route === '/v1/download-token') return { token: 'synthetic-token' }
      if (route === '/v1/reports/billing-demonstrative') return source.stdout
      if (route === '/v1/expenses') return { items: [{ id: 'e'.repeat(24), tuss: { code: '20103492' } }] }
      if (route === '/v1/expense-tables') return { items: [{ name: 'Convênio sintético', definition: { insuranceValue: 104 } }] }
      throw Error('Unexpected request')
    },
  }
  const selection = {
    professionals: [{ id: 2, external_id: 'a'.repeat(24) }, { id: externalId, external_id: externalId }],
    windows: [{ group: 'other', from: '2026-11-01', to: '2026-11-30', insuranceIds: ['69bd9a35f97b9fe00fdc39ca'] }],
  }
  const { items: allItems, duplicates, professionals } = await financialTransferV1(client, selection)
  const reports = calls.filter(call => call.route === '/v1/reports/billing-demonstrative')
  const request = reports[0].config
  assert.equal(request.body.periodType, 'account')
  assert.equal(request.body.startDate, '2026-11-01')
  assert.equal(request.body.return, false)
  assert.equal(request.body.courtesy, false)
  assert.equal(request.body.insuranceIds, selection.windows[0].insuranceIds[0])
  assert.equal(request.body.professionalIds, selection.professionals[0].external_id)
  assert.deepEqual(reports.map(call => call.config.body), [request.body, { ...request.body, professionalIds: externalId }])
  assert.equal(calls.length, 7)
  assert.equal(professionals[1].full_name, 'Profissional de outra unidade')
  assert.equal(duplicates[externalId].other, 1)
  assert.equal(allItems.filter(item => item.professionalId === externalId).length, 4)
  await assert.rejects(() => financialTransferV1(client, { ...selection, professionals: [{ id: 3, external_id: 'c'.repeat(24) }] }),
    { code: 'TRANSFER_V1_PROFESSIONAL_UNAVAILABLE' })
  assert.deepEqual(calls.slice(7).map(call => call.route), ['/v1/professionals'])
  const items = allItems.filter(item => item.professionalId === 2)
  assert.equal(duplicates[2].other, 1)
  assert.equal(items.length, 4)
  assert.equal(items[0].legacy.occurrences, 2)
  assert.equal(items[1].legacy.occurrences, 1)
  assert.equal(items[0].date, '2026-06-15', 'Account period may contain older sessions')
  assert.deepEqual(items.map(item => item.amountCents), [4000, 3156, 2500, -200])
  assert.equal(items[2].issues.length, 2)
  assert.ok(items.every(item => item.legacy.alert['Diferença valor R$'] === -4))
  assert.equal(new Set(items.map(item => item.id)).size, 4)
  const alerts = reviewTransfers(items.map(item => ({ id: item.id, professional_id: 2, snapshot: item })), 'V1', 20)
  const report = {
    name: 'Profissional fictício', label: 'Unidade Hauer', coverage: [{ group: 'other', text: '01/11/2026 a 30/11/2026' }],
    duplicates: duplicates[2], items: items.map(item => ({ ...item, originalCents: item.amountCents, reviewAlerts: alerts.get(item.id) })),
  }
  report.items[0].amountCents = 5500
  const pdf = await run('export', { ...report, format: 'pdf' })
  assert.equal(pdf.toString('ascii', 0, 4), '%PDF')
  const xlsx = await run('export', { ...report, format: 'xlsx' })
  const checked = spawnSync(python, ['-I', '-c', verify], { input: xlsx })
  assert.equal(checked.status, 0, checked.stderr.toString())
  const output = process.env.REALMED_TRANSFER_V1_QA_DIR
  if (output) {
    fs.mkdirSync(output, { recursive: true })
    fs.writeFileSync(path.join(output, 'repasse-v1-ficticio.pdf'), pdf)
    fs.writeFileSync(path.join(output, 'repasse-v1-ficticio.xlsx'), xlsx)
  }
  console.log('PASS V1: demonstrativo por conta, regra original, arredondamento, duplicatas, erros, alertas, PDF e Excel.')
}
main().catch(error => { console.error(error); process.exitCode = 1 })
