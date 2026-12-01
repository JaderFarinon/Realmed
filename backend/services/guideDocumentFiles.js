const path = require('node:path')

const storageRoot = path.resolve(__dirname, '../../storage/documents')
const mimeExtensions = { 'application/pdf': '.pdf', 'image/jpeg': '.jpg', 'image/png': '.png' }

function hasValidSignature(buffer, mime) {
  if (mime === 'application/pdf') return buffer.subarray(0, 5).toString() === '%PDF-'
  if (mime === 'image/png') return buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  return mime === 'image/jpeg' && buffer.length >= 4 && buffer[0] === 0xff && buffer[1] === 0xd8 &&
    buffer[buffer.length - 2] === 0xff && buffer[buffer.length - 1] === 0xd9
}

module.exports = { storageRoot, mimeExtensions, hasValidSignature }
