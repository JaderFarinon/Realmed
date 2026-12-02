const { PDFDocument, StandardFonts, rgb } = require('pdf-lib')
const { embedRealmedLogo } = require('./realmedBrand')

const A4 = [595.28, 841.89]
const margin = 42
const contentWidth = A4[0] - margin * 2

const text = value => String(value ?? '').trim()
const number = value => Number.isFinite(Number(value)) ? Number(value) : 0
const dateTime = value => {
  const parsed = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(parsed.getTime())) return '-'
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(parsed)
}

function wrap(value, font, size, width) {
  const paragraphs = text(value).split(/\r?\n/)
  const lines = []
  for (const paragraph of paragraphs) {
    const words = paragraph.split(/\s+/).filter(Boolean)
    if (!words.length) { lines.push(''); continue }
    let line = ''
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word
      if (font.widthOfTextAtSize(candidate, size) <= width) { line = candidate; continue }
      if (line) lines.push(line)
      if (font.widthOfTextAtSize(word, size) <= width) { line = word; continue }
      let chunk = ''
      for (const character of word) {
        if (font.widthOfTextAtSize(chunk + character, size) > width && chunk) {
          lines.push(chunk)
          chunk = character
        } else chunk += character
      }
      line = chunk
    }
    if (line) lines.push(line)
  }
  return lines.length ? lines : ['']
}

async function generatePurchaseOrderPdf({ order, items, generatedAt = new Date() }) {
  if (!order || !Number.isSafeInteger(Number(order.id))) throw new Error('Pedido de compra inválido.')
  if (!Array.isArray(items) || !items.length) throw new Error('Pedido de compra sem itens.')

  const pdf = await PDFDocument.create()
  const logo = await embedRealmedLogo(pdf)
  const regular = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const dark = rgb(0.12, 0.18, 0.27)
  const muted = rgb(0.36, 0.43, 0.53)
  const line = rgb(0.82, 0.86, 0.9)
  const accent = rgb(0.02, 0.45, 0.48)
  const soft = rgb(0.93, 0.98, 0.98)
  const columns = [
    { key: 'code', label: 'Código', x: margin, width: 66, align: 'left' },
    { key: 'product_name', label: 'Produto', x: margin + 72, width: 228, align: 'left' },
    { key: 'quantity', label: 'Qtd.', x: margin + 306, width: 44, align: 'right' },
    { key: 'balance_snapshot', label: 'Saldo', x: margin + 356, width: 54, align: 'right' },
    { key: 'minimum_snapshot', label: 'Mínimo', x: margin + 416, width: 54, align: 'right' },
  ]
  let page
  let y

  const draw = (value, x, baseline, options = {}) => {
    const font = options.font || regular
    const size = options.size || 9
    const valueText = text(value) || '-'
    const targetX = options.align === 'right'
      ? x + options.width - font.widthOfTextAtSize(valueText, size)
      : x
    page.drawText(valueText, { x: targetX, y: baseline, size, font, color: options.color || dark })
  }
  const newPage = continuation => {
    page = pdf.addPage(A4)
    page.drawRectangle({ x: 0, y: A4[1] - 11, width: A4[0], height: 11, color: accent })
    page.drawImage(logo, { x: margin - 5, y: A4[1] - 49, ...logo.scaleToFit(110, 33) })
    page.drawText(`PEDIDO DE COMPRA #${order.id}`, { x: margin, y: A4[1] - 70, size: 18, font: bold, color: dark })
    if (continuation) page.drawText('Continuação', { x: A4[0] - margin - 70, y: A4[1] - 68, size: 8, font: regular, color: muted })
    y = A4[1] - 96
  }
  const tableHeader = () => {
    page.drawRectangle({ x: margin, y: y - 20, width: contentWidth, height: 24, color: accent })
    for (const column of columns) draw(column.label, column.x + (column.align === 'right' ? 0 : 5), y - 12, {
      font: bold,
      size: 8,
      color: rgb(1, 1, 1),
      align: column.align,
      width: column.width - (column.align === 'right' ? 5 : 10),
    })
    y -= 24
  }

  newPage(false)
  const metadata = [
    ['Setor', order.sector_name || '-'],
    ['Solicitante', order.requester_name || '-'],
    ['Registrado em', dateTime(order.created_at)],
    ['Origem', order.source === 'MINIMUM' ? 'Automático - estoque mínimo' : 'Manual'],
    ['Situação', order.status === 'DRAFT' ? 'Rascunho para revisão' : order.status || '-'],
  ]
  const half = (contentWidth - 16) / 2
  metadata.forEach(([label, value], index) => {
    const column = index % 2
    if (column === 0 && index > 0) y -= 37
    const x = margin + column * (half + 16)
    draw(label.toUpperCase(), x, y, { font: bold, size: 7, color: muted })
    draw(value, x, y - 15, { size: 10 })
  })
  y -= metadata.length % 2 ? 53 : 37

  if (text(order.notes)) {
    draw('OBSERVAÇÕES', margin, y, { font: bold, size: 7, color: muted })
    y -= 15
    const noteLines = wrap(order.notes, regular, 9, contentWidth)
    for (const noteLine of noteLines.slice(0, 8)) {
      draw(noteLine, margin, y, { size: 9 })
      y -= 12
    }
    y -= 8
  }
  tableHeader()

  let alternating = false
  for (const item of items) {
    const productLines = wrap(item.product_name, regular, 8.5, columns[1].width - 10)
    const rowHeight = Math.max(25, productLines.length * 11 + 10)
    if (y - rowHeight < 58) { newPage(true); tableHeader() }
    if (alternating) page.drawRectangle({ x: margin, y: y - rowHeight, width: contentWidth, height: rowHeight, color: soft })
    page.drawLine({ start: { x: margin, y: y - rowHeight }, end: { x: A4[0] - margin, y: y - rowHeight }, thickness: 0.5, color: line })
    draw(item.code, columns[0].x + 5, y - 16, { size: 8.5 })
    productLines.forEach((productLine, index) => draw(productLine, columns[1].x + 5, y - 16 - index * 11, { size: 8.5 }))
    for (const column of columns.slice(2)) {
      const raw = item[column.key]
      draw(raw == null ? '-' : String(raw), column.x, y - 16, { size: 8.5, align: 'right', width: column.width - 5 })
    }
    y -= rowHeight
    alternating = !alternating
  }

  if (y < 96) newPage(true)
  const totalQuantity = items.reduce((sum, item) => sum + number(item.quantity), 0)
  y -= 20
  page.drawLine({ start: { x: margin + 280, y }, end: { x: A4[0] - margin, y }, thickness: 1, color: accent })
  draw(`Itens: ${items.length}`, margin + 300, y - 18, { font: bold, size: 9 })
  draw(`Unidades: ${totalQuantity}`, margin + 390, y - 18, { font: bold, size: 9, align: 'right', width: 121 })

  const pages = pdf.getPages()
  pages.forEach((sheet, index) => {
    page = sheet
    sheet.drawLine({ start: { x: margin, y: 39 }, end: { x: A4[0] - margin, y: 39 }, thickness: 0.5, color: line })
    draw(`Gerado em ${dateTime(generatedAt)}`, margin, 24, { size: 7, color: muted })
    draw(`Página ${index + 1} de ${pages.length}`, A4[0] - margin - 80, 24, { size: 7, color: muted, align: 'right', width: 80 })
  })
  return Buffer.from(await pdf.save())
}

module.exports = { generatePurchaseOrderPdf }
