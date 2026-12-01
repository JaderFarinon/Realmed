// Read only the supplied Stenci captures. Output contracts/shapes, never auth or patient values.
const fs = require('node:fs'), path = require('node:path')
const desktop = 'C:/Users/jader/Desktop'
const directories = process.argv.filter(x => x.startsWith('--directory=')).map(x => x.slice('--directory='.length))
if (!directories.length) directories.push(desktop, path.join(desktop, 'Arquivos'), path.join(desktop, 'Arquivos/Repasse_Automação'))
function shape(value, depth = 0) {
  if (value == null) return 'null'
  if (depth > 5) return Array.isArray(value) ? 'array' : typeof value
  if (Array.isArray(value)) return value.length ? [shape(value[0], depth + 1)] : []
  if (typeof value === 'object') return Object.fromEntries(Object.entries(value).filter(([k]) => !/token|password|credential|secret|cookie/i.test(k)).map(([k, v]) => [k, shape(v, depth + 1)]))
  return typeof value
}
const report = []
for (const dir of directories) {
  if (!fs.existsSync(dir)) continue
  for (const file of fs.readdirSync(dir).filter(x => x.endsWith('.har'))) {
    const filename = path.join(dir, file)
    let har
    try { har = JSON.parse(fs.readFileSync(filename, 'utf8')) } catch { continue }
    const interesting = []
    for (const [index, entry] of har.log.entries.entries()) {
      const url = new URL(entry.request.url)
      if (!/(^|\.)stenci\.pro$/.test(url.hostname)) continue
      const isWrite = ['POST', 'PUT'].includes(entry.request.method) && /^\/v1\/(patients|appointments)(\/|$)/.test(url.pathname)
      const isPricing = /\/v1\/(appointments\/info|schedule-expenses|schedule-insurance-plans|expense-prices|expenses|expense-tables|insurance-plans)(\/|$)/.test(url.pathname) || /^\/v1\/professionals\/[^/]+\/expense-prices$/.test(url.pathname)
      const isAppointmentRead = entry.request.method === 'GET' && /^\/v1\/appointments(\/|$)/.test(url.pathname)
      if (!isWrite && !isPricing && !isAppointmentRead) continue
      let request, response
      try { request = JSON.parse(entry.request.postData?.text || 'null') } catch {}
      try { response = JSON.parse(entry.response.content?.encoding === 'base64' ? Buffer.from(entry.response.content.text, 'base64').toString('utf8') : entry.response.content?.text || 'null') } catch {}
      interesting.push({ index, method: entry.request.method, path: url.pathname, queryKeys: [...url.searchParams.keys()], status: entry.response.status, ...(isWrite || url.pathname.endsWith('/info') ? { request: shape(request), response: shape(response) } : { responseFields: response && typeof response === 'object' ? Object.keys(response) : null, firstItemFields: response?.items?.[0] ? Object.keys(response.items[0]) : null }) })
    }
    if (interesting.length) report.push({ file: filename, entries: interesting })
  }
}
const summary = report.map(file => ({ file: file.file, entries: file.entries.filter(x => ['POST', 'PUT'].includes(x.method) || x.path.endsWith('/info')) }))
console.log(JSON.stringify(process.argv.includes('--summary') ? summary.filter(x => x.entries.length) : report, null, 2))
