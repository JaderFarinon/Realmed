const { readFile } = require('node:fs/promises')
const { resolve } = require('node:path')

const logoPath = resolve(__dirname, '../../frontend/public/images/logo/realmed-oficial.png')

async function embedRealmedLogo(pdf) {
  return pdf.embedPng(await readFile(logoPath))
}

module.exports = { embedRealmedLogo }
