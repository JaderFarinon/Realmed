const { PDFDocument, StandardFonts, rgb, breakTextIntoLines } = require('pdf-lib')
const { embedRealmedLogo } = require('./realmedBrand')

const pageSize = [595.28, 841.89]
const margin = 36
const right = pageSize[0] - margin
const width = right - margin
const ink = rgb(.12, .18, .28)
const muted = rgb(.27, .33, .42)
const blue = rgb(.09, .24, .42)
const border = rgb(.85, .88, .92)
const shade = rgb(.96, .97, .99)
const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const currency = cents => money.format(cents / 100)
const date = value => value.split('-').reverse().join('/')

async function generateMonthlyTransferPdf(report) {
  const pdf = await PDFDocument.create()
  const regular = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const logo = await embedRealmedLogo(pdf)
  const supported = new Set(regular.getCharacterSet())
  const safe = value => [...String(value ?? '-').replace(/\s+/g, ' ').normalize('NFC')].map(char => {
    if (supported.has(char.codePointAt(0))) return char
    return [...char.normalize('NFKD')].filter(part => supported.has(part.codePointAt(0))).join('') || '?'
  }).join('')
  const title = `Relatório de repasse ${report.version} · ${date(report.referenceMonth)}`
  pdf.setTitle(title)
  pdf.setAuthor('Realmed')
  const byProfessional = new Map()
  for (const item of report.items) {
    if (!byProfessional.has(item.professionalId)) byProfessional.set(item.professionalId, [])
    byProfessional.get(item.professionalId).push(item)
  }

  const columns = [
    { label: 'Atendimento', x: margin + 8, width: 58 },
    { label: 'Paciente', x: margin + 72, width: 170 },
    { label: 'Convênio', x: margin + 254, width: 162 },
    { label: 'Repasse', x: right - 8, width: 90, right: true },
  ]
  let page, y
  const draw = (value, x, yy, { font = regular, size = 9, color = ink, alignRight = false } = {}) => {
    const text = safe(value)
    page.drawText(text, { x: alignRight ? x - font.widthOfTextAtSize(text, size) : x, y: yy, size, color, font })
  }
  const wrap = (value, available, font = regular, size = 9) => {
    const measure = text => font.widthOfTextAtSize(text, size)
    return breakTextIntoLines(safe(value), [' ', '-'], available, measure).flatMap(line => {
      if (measure(line) <= available) return [line]
      const fragments = ['']
      for (const character of line) {
        const last = fragments.length - 1
        if (measure(fragments[last] + character) > available) fragments.push(character)
        else fragments[last] += character
      }
      return fragments
    })
  }
  function newPage() {
    page = pdf.addPage(pageSize)
    page.drawImage(logo, { x: margin - 5, y: 777, ...logo.scaleToFit(109, 39) })
    draw(title, margin, 754, { size: 17, font: bold, color: blue })
    y = 730
    wrap(report.label || (report.id ? `Repasse #${report.id}` : ''), width, bold, 10).forEach(line => {
      draw(line, margin, y, { font: bold, size: 10 })
      y -= 14
    })
  }
  function ensureSpace(height) { if (y - height < 51) newPage() }
  function professionalTitle(nameLines, professional, continuation) {
    nameLines.forEach((name, index) => draw(name, margin, y - index * 13, { font: bold, size: 11, color: blue }))
    draw(currency(professional.totalCents), right, y, { alignRight: true, font: bold, size: 11 })
    y -= nameLines.length * 13
    if (continuation) { draw('Continuação', margin, y, { color: muted, size: 8 }); y -= 12 }
  }
  function tableHeader() {
    page.drawRectangle({ x: margin, y: y - 17, width, height: 19, color: blue })
    for (const column of columns) draw(column.label, column.x, y - 11,
      { font: bold, size: 8, color: rgb(1, 1, 1), alignRight: column.right })
    y -= 17
  }

  newPage()
  const total = report.professionals.reduce((sum, professional) => sum + professional.totalCents, 0)
  const pending = report.professionals.reduce((sum, professional) => sum + professional.pending, 0)
  const recordCount = `${report.items.length} ${report.items.length === 1 ? 'registro' : 'registros'}`
  const pendingCount = pending ? `  ·  ${pending} ${pending === 1 ? 'pendente' : 'pendentes'}` : ''
  draw(`Total a repassar ${currency(total)}  ·  ${recordCount}${pendingCount}`,
    margin, y, { font: bold, size: 10 })
  y -= 26
  if (report.coverage.length) {
    draw('Períodos e cobertura na geração', margin, y, { size: 11, font: bold, color: blue })
    y -= 15
    for (const window of report.coverage) {
      const coverage = window.days === undefined ? '' : `  ·  ${window.collected ?? 0} de ${window.days} dias coletados`
      const lines = wrap(`${window.name}  ·  ${date(window.from)} a ${date(window.to)}${coverage}`, width)
      ensureSpace(lines.length * 12)
      for (const line of lines) { draw(line, margin, y, { color: muted }); y -= 12 }
    }
    y -= 17
  }

  for (const professional of report.professionals) {
    const items = byProfessional.get(professional.id) || []
    const name = wrap(professional.name, width - 110, bold, 11)
    const itemRows = items.map(item => {
      const adjusted = item.originalCents !== item.amountCents
      const amount = item.amountCents === null ? 'Pendente' : currency(item.amountCents) + (adjusted ? ' *' : '')
      const cells = [date(item.date), item.patient, item.insurance, amount].map((value, index) => wrap(value, columns[index].width))
      return { cells, height: Math.max(...cells.map(cell => cell.length)) * 11 + 8 }
    })
    const titleHeight = name.length * 13
    ensureSpace(titleHeight + 19 + (itemRows[0]?.height || 12))
    professionalTitle(name, professional, false)
    if (!itemRows.length) {
      draw('Sem atendimentos neste repasse.', margin, y - 2, { color: muted })
      y -= 31
      continue
    }
    tableHeader()
    for (const [index, row] of itemRows.entries()) {
      if (y - row.height < 51) {
        newPage()
        professionalTitle(name, professional, true)
        tableHeader()
      }
      if (index % 2) page.drawRectangle({ x: margin, y: y - row.height, width, height: row.height, color: shade })
      row.cells.forEach((cell, column) => cell.forEach((value, index) => draw(value, columns[column].x, y - 12 - index * 11,
        { alignRight: columns[column].right })))
      y -= row.height
      page.drawLine({ start: { x: margin, y }, end: { x: right, y }, thickness: .5, color: border })
    }
    y -= 24
  }
  const hasAdjustedAmounts = report.items.some(item => item.amountCents !== item.originalCents)
  pdf.getPages().forEach((sheet, index, pages) => {
    page = sheet
    page.drawLine({ start: { x: margin, y: 37 }, end: { x: right, y: 37 }, color: border, thickness: .6 })
    if (hasAdjustedAmounts) draw('* Valor ajustado no Realmed', margin, 24, { color: muted, size: 8 })
    draw(`Página ${index + 1} de ${pages.length}`, right, 24, { color: muted, size: 8, alignRight: true })
  })
  return Buffer.from(await pdf.save())
}

module.exports = { generateMonthlyTransferPdf }
