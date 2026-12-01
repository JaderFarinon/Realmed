const { randomUUID } = require('node:crypto')
const fs = require('node:fs/promises')
const path = require('node:path')
const { storageRoot, mimeExtensions, hasValidSignature } = require('./guideDocumentFiles')

const maxFiles = 20
const maxFileBytes = 10 * 1024 * 1024 - 64 * 1024
const maxTreatmentBytes = 32 * 1024

function invalid(message, status = 400) {
  return Object.assign(new Error(message), { status })
}

async function parseSubmission(req) {
  if (!req.is('multipart/form-data')) return { data: req.body ?? {}, attachments: [] }

  let form
  let data
  try {
    form = await new Response(req.body, {
      headers: { 'Content-Type': req.get('Content-Type') },
    }).formData()
    const treatments = form.getAll('treatment')
    const [treatment] = treatments
    if (treatments.length !== 1 || typeof treatment !== 'string' ||
        Buffer.byteLength(treatment) > maxTreatmentBytes) throw new Error()
    data = JSON.parse(treatment)
    if (!data || Array.isArray(data) || typeof data !== 'object') throw new Error()
  } catch {
    throw invalid('Não foi possível ler os dados e anexos do tratamento.')
  }

  const files = form.getAll('attachments')
  if (files.length > maxFiles) throw invalid('Selecione até 20 anexos por tratamento.')
  const attachments = []
  let bytes = 0
  for (const file of files) {
    if (typeof file === 'string' || !Object.hasOwn(mimeExtensions, file.type)) {
      throw invalid('Envie os anexos em PDF, JPG ou PNG.')
    }
    bytes += file.size
    if (bytes > maxFileBytes) throw invalid('O tamanho total dos anexos deve ser de até 10 MB.', 413)
    const name = path.posix.basename(file.name.replace(/\\/g, '/')).trim()
    const extension = path.extname(name).toLowerCase()
    if (!name || name.length > 255 || /[\x00-\x1f\x7f]/.test(name) ||
        (extension !== mimeExtensions[file.type] && !(file.type === 'image/jpeg' && extension === '.jpeg'))) {
      throw invalid('O nome e o formato de cada anexo devem corresponder a PDF, JPG ou PNG.')
    }
    const buffer = Buffer.from(await file.arrayBuffer())
    if (!hasValidSignature(buffer, file.type)) throw invalid('Um dos anexos não é um PDF, JPG ou PNG válido.')
    attachments.push({ name, mime: file.type, buffer })
  }
  return { data, attachments }
}

async function insertAttachment(trx, processId, userId, attachment, pendingPaths) {
  await fs.mkdir(storageRoot, { recursive: true })
  const internal = `${randomUUID()}${mimeExtensions[attachment.mime]}`
  const absolute = path.join(storageRoot, internal)
  const file = await fs.open(absolute, 'wx', 0o600)
  pendingPaths.push(absolute)
  try {
    await file.writeFile(attachment.buffer)
  } finally {
    await file.close()
  }
  const [documentId] = await trx('guide_process_documents').insert({
    guide_process_id: processId,
    document_type: 'OTHER',
    file_path: internal,
    original_name: attachment.name,
    mime_type: attachment.mime,
    file_size: attachment.buffer.length,
    source: 'UPLOADED',
    document_role: 'RECEIVED',
    is_usable: true,
    uploaded_by: userId,
  })
  return documentId
}

async function discardUncommitted(paths) {
  await Promise.all(paths.map(async absolute => {
    try {
      await fs.unlink(absolute)
    } catch (error) {
      if (error.code !== 'ENOENT') console.error('[Anexos da recepção] Falha ao remover arquivo após rollback.', error.code)
    }
  }))
}

module.exports = { parseSubmission, insertAttachment, discardUncommitted }
