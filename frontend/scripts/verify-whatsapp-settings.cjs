const assert = require('node:assert/strict')
const { chromium } = require(process.env.REALMED_PLAYWRIGHT_ROOT || 'C:/Users/jader/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const { prepare } = require('./verify-screen-pattern.cjs')
;(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' })
  try {
    const page = await browser.newPage({ viewport: { width: 1024, height: 768 } }), errors = []
    page.on('pageerror', e => errors.push(e.message))
    await prepare(page, { id: 1, role: 'admin', name: 'Administrador de teste', permissionsEnabled: true, permissions: [] })
    let settings = { conversionEnabled: false, conversionWaitingDays: 7, conversionLookbackDays: 90,absenceMinimumMisses:3,absenceResponseWaitingHours:48, revision: 0 }, writes = 0
    const locations = [{ placeId: 'a'.repeat(24), name: 'Realmed Matriz', address: null, revision: 1 }]
    const agendas=[{scheduleId:'agenda-test',scheduleName:'Agenda de teste',placeName:'Realmed Matriz',modality:null,active:false,revision:0}]
    let agendaWrites=0, failAgenda=true
    let hook={enabled:false,url:'',secretConfigured:false,revision:0},hookWrites=0
    await page.route('**/api/whatsapp/notification-settings',async route=>{
      if(route.request().method()==='GET')return route.fulfill({json:hook})
      const input=route.request().postDataJSON();assert.equal(input.revision,hook.revision);assert.ok(input.secret?.length>=24)
      hook={enabled:input.enabled,url:input.url,secretConfigured:true,revision:hook.revision+1};hookWrites++
      return route.fulfill({json:hook})
    })
    await page.route('**/api/whatsapp/settings/agendas',async route=>{
      if(route.request().method()==='GET')return route.fulfill({json:{items:agendas}})
      if(failAgenda){failAgenda=false;return route.fulfill({status:409,json:{error:'A agenda mudou. A seleção foi mantida.'}})}
      const item=route.request().postDataJSON().items[0];assert.equal(item.revision,agendas[0].revision)
      Object.assign(agendas[0],item,{revision:agendas[0].revision+1});agendaWrites++
      return route.fulfill({json:{items:agendas}})
    })
    await page.route('**/api/whatsapp/settings', async route => {
      if (route.request().method() === 'GET') return route.fulfill({ json: settings })
      const input = route.request().postDataJSON(); assert.equal(input.revision, settings.revision)
      settings = { ...input, revision: settings.revision + 1 }; writes++
      return route.fulfill({ json: settings })
    })
    await page.route('**/api/whatsapp/locations', async route => {
      if (route.request().method() === 'GET') return route.fulfill({ json: { items: locations } })
      Object.assign(locations[0], route.request().postDataJSON(), { revision: locations[0].revision + 1 })
      return route.fulfill({ json: locations[0] })
    })
    await page.goto((process.env.REALMED_UI_TEST_URL || 'http://127.0.0.1:5198') + '/configuracoes')
    await page.locator('a[href="/configuracoes/whatsapp"]').click()
    await page.getByLabel('Contatar quem avaliou e ainda não começou').check()
    await page.getByLabel('Enviar a partir de quantos dias após a avaliação?').fill('5')
    await page.getByLabel('Quantidade de faltas consecutivas para contato').fill('4')
    await page.getByLabel('Prazo sem resposta ao contato de faltas (horas)').fill('72')
    await page.getByRole('button', { name: 'Salvar configuração', exact: true }).click()
    await page.getByRole('status').filter({ hasText: 'Configuração do WhatsApp atualizada.' }).waitFor()
    assert.equal(settings.conversionWaitingDays, 5); assert.equal(writes, 1)
    assert.equal(settings.absenceMinimumMisses,4);assert.equal(settings.absenceResponseWaitingHours,72)
    await page.reload()
    await page.locator('input[type="number"]:not(:disabled)').first().waitFor()
    assert.equal(await page.getByLabel('Quantidade de faltas consecutivas para contato').inputValue(),'4')
    assert.equal(await page.getByLabel('Prazo sem resposta ao contato de faltas (horas)').inputValue(),'72')
    await page.getByLabel('Realmed Matriz', { exact: true }).fill('Rua de teste, 123')
    await page.getByRole('button', { name: 'Salvar endereço', exact: true }).click()
    await page.getByRole('status').filter({ hasText: 'Endereço atualizado.' }).waitFor()
    assert.equal(locations[0].address, 'Rua de teste, 123')
    await page.getByLabel('Tipo da agenda Agenda de teste',{exact:true}).selectOption('PHYSIOTHERAPY')
    await page.getByLabel('Salvar tipo da agenda Agenda de teste',{exact:true}).click()
    await page.getByRole('alert').filter({hasText:'A agenda mudou.'}).waitFor()
    assert.equal(await page.getByLabel('Tipo da agenda Agenda de teste',{exact:true}).inputValue(),'PHYSIOTHERAPY')
    await page.getByLabel('Ativar envio pelo webhook da Omnvye').check()
    await page.getByLabel('Endereço HTTPS do webhook').fill('https://partner.example/notifications')
    await page.getByLabel('Chave de assinatura',{exact:true}).fill('test-partner-secret-at-least-24-characters')
    await page.getByRole('button',{name:'Salvar webhook',exact:true}).click()
    await page.getByRole('status').filter({hasText:'Webhook atualizado.'}).waitFor()
    assert.equal(hookWrites,1);assert.equal(await page.getByLabel('Chave de assinatura',{exact:true}).inputValue(),'')
    await page.getByLabel('Salvar tipo da agenda Agenda de teste',{exact:true}).click()
    await page.getByRole('status').filter({hasText:'Tipo da agenda atualizado.'}).waitFor()
    assert.equal(agendaWrites,1);assert.equal(agendas[0].modality,'PHYSIOTHERAPY')
    await page.reload()
    await page.getByLabel('Tipo da agenda Agenda de teste',{exact:true}).waitFor()
    assert.equal(await page.getByLabel('Tipo da agenda Agenda de teste',{exact:true}).inputValue(),'PHYSIOTHERAPY')
    for (const width of [1366, 1024, 768, 390]) {
      await page.setViewportSize({ width, height: 768 })
      await page.waitForTimeout(300)
      const layout = await page.evaluate(() => ({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth, widest: [...document.querySelectorAll('*')].map(x => ({ tag: x.tagName, className: String(x.className), right: x.getBoundingClientRect().right })).sort((a, b) => b.right - a.right).slice(0, 3) }))
      assert.ok(layout.scrollWidth <= layout.width + 2, JSON.stringify(layout))
    }
    await page.getByLabel('Enviar a partir de quantos dias após a avaliação?').fill('6')
    await page.evaluate(() => history.back())
    await page.getByRole('dialog').filter({ hasText: 'Alterações não salvas' }).waitFor()
    await page.getByRole('button', { name: 'Continuar editando' }).click()
    assert.equal(await page.getByLabel('Enviar a partir de quantos dias após a avaliação?').inputValue(), '6')
    assert.deepEqual(errors, [])
    console.log('PASS WhatsApp settings: revisioned parameters, address save, draft preserved, responsive layout.')
  } finally { await browser.close() }
})().catch(e => { console.error(e); process.exitCode = 1 })
