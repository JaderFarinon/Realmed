const { spawn } = require('node:child_process')
const path = require('node:path')
const { fail } = require('./whatsappAutomation')

const script = path.resolve(__dirname, '../scripts/financial_transfer_v1.py')
const runtime = () => process.env.REALMED_TRANSFER_V1_PYTHON || (process.platform === 'win32' ? 'python' : 'python3')

function run(operation, payload, { timeout = 45000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(runtime(), ['-I', script, operation], {
      stdio: ['pipe', 'pipe', 'ignore'],
      windowsHide: true,
      env: Object.fromEntries(['PATH', 'Path', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'TMPDIR', 'LANG']
        .filter(key => process.env[key] !== undefined).map(key => [key, process.env[key]])),
    })
    const chunks = []
    let total = 0
    const error = () => operation === 'check'
      ? fail('O leitor de demonstrativos da V1 ainda não está instalado no servidor.', 503, 'TRANSFER_V1_RUNTIME_UNAVAILABLE')
      : fail('Não foi possível processar o demonstrativo de repasse V1.', 502, 'TRANSFER_V1_REPORT_FAILED')
    const timer = setTimeout(() => {
      child.kill()
      reject(error())
    }, timeout)
    child.stdout.on('data', chunk => {
      total += chunk.length
      if (total > 40 * 1024 * 1024) {
        child.kill()
        reject(error())
      } else chunks.push(chunk)
    })
    child.stdin.on('error', () => {})
    child.once('error', () => { clearTimeout(timer); reject(error()) })
    child.once('close', code => {
      clearTimeout(timer)
      if (code !== 0) return reject(error())
      const data = Buffer.concat(chunks)
      if (['export', 'check'].includes(operation)) return resolve(data)
      try { resolve(JSON.parse(data.toString('utf8'))) } catch { reject(error()) }
    })
    child.stdin.end(payload === undefined ? undefined : JSON.stringify(payload))
  })
}

module.exports = { run }
