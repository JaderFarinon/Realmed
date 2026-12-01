const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { chromium } = require(process.env.REALMED_PLAYWRIGHT_ROOT || 'C:/Users/jader/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const { prepare } = require('./verify-screen-pattern.cjs');
const origin = process.env.REALMED_UI_TEST_URL || 'http://127.0.0.1:5198';
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.REALMED_BROWSER_EXECUTABLE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
  const output = path.resolve(__dirname, '../../.deployment/evaluation-booking-qa'); fs.mkdirSync(output, { recursive: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }), errors = [], calls = [];
    page.on('pageerror', error => errors.push(error.message));
    let existing = true, failedAvailability = false, configured = true;
    const config = { enabled: true, confirmationEnabled: false, minDate: '2026-11-13', maxDate: '2026-12-12', serverNow: '2026-11-13T09:00:00Z', address: 'Endereço fictício da clínica', contact: 'Contato fictício da recepção', confirmationMessage: 'A confirmação online ainda não está disponível. Nenhum agendamento foi realizado. Entre em contato com a recepção.' };
    const units=[{placeId:'6aa1a18511ac148252e35947',name:'Realmed Matriz',address:'Endereço Matriz'},{placeId:'6aa1a197569dc4933af222f0',name:'Realmed Hauer',address:'Endereço Hauer'},{placeId:'6aa1a18f8f88e01de312c96f',name:'Realmed Tatuquara',address:'Endereço Tatuquara'}];
    const plans = [{ key: 'insurance:plan', insuranceName: 'Convênio Teste', planName: 'Plano Teste', cardRequired: true, expiryRequired: true }];
    await page.route('**/api/public/evaluation-booking/**', async route => {
      const request = route.request(), url = new URL(request.url()), endpoint = url.pathname.split('/').at(-1); calls.push(endpoint);
      assert.ok(!request.headers().authorization); assert.equal(url.search, '');
      let json, status = 200;
      if (endpoint === 'config') json = { ...config, enabled: configured };
      else if (endpoint === 'identify') json = { context: 'a'.repeat(43), needsBirthDate: existing, expiresInSeconds: 1800 };
      else if (endpoint === 'birth-date') { if (request.postDataJSON().birthDate !== '1980-01-01') { status = 422; json = { error: 'A data de nascimento não confere.' }; } else json = { verified: true }; }
      else if (endpoint === 'catalogs') json = { insurances: plans, locations:units, existing, patient: existing ? { name: 'Pessoa Sintética', birthDate: '1980-01-01', phone: '41999991234', insuranceKey: 'insurance:plan', cardNumber: 'TEST', cardExpiry: '2027-01-01' } : null };
      else if (endpoint === 'details') {assert.ok(units.some(x=>x.placeId===request.postDataJSON().placeId));json = { prepared: true };}
      else if (endpoint === 'quote') {
        assert.deepEqual(request.postDataJSON(), { date: '2026-11-13', time: '12:00' });
        json = { token: 'quote-for-test', expiresAt: '2026-11-13T09:03:00Z', startDate: '2026-11-13T12:00', unit: units[1].name, address: units[1].address };
      } else if (endpoint === 'confirm') {
        assert.deepEqual(request.postDataJSON(), { token: 'quote-for-test', confirmed: true });
        json = { status: 'review' };
      } else if (endpoint === 'result') json = { status: 'confirmed', protocol: '12345' };
      else if (endpoint === 'availability') {
        if (failedAvailability) { status = 502; json = { error: 'Não foi possível consultar o Stenci. Tente novamente.' }; }
        else json = { date: request.postDataJSON().date, serverNow: config.serverNow, slots: Array.from({ length: 36 }, (_, i) => ({ time: `${String(8 + Math.floor(i / 3)).padStart(2, '0')}:${String((i % 3) * 20).padStart(2, '0')}`, available: i === 12 || i === 35, label: i === 12 || i === 35 ? 'Disponível' : 'Ocupado' })) };
      } else if (endpoint === 'context') return route.fulfill({ status: 204 });
      else throw new Error('Unexpected public booking endpoint ' + endpoint);
      return route.fulfill({ status, json });
    });
    await page.goto(origin + '/agendar-avaliacao'); await page.getByLabel('CPF', { exact: true }).fill('529.982.247-25'); await page.getByRole('button', { name: 'Continuar', exact: false }).click();
    assert.equal(await page.getByLabel('Nome completo').count(), 0);
    await page.getByLabel('Data de nascimento', { exact: true }).fill('1981-01-01'); await page.getByRole('button', { name: 'Conferir cadastro' }).click(); await page.locator('.booking-error').getByText('A data de nascimento não confere.').waitFor();
    await page.getByLabel('Data de nascimento', { exact: true }).fill('1980-01-01'); await page.getByRole('button', { name: 'Conferir cadastro' }).click(); await page.getByLabel('Nome completo').waitFor(); assert.equal(await page.getByLabel('Nome completo').getAttribute('readonly'), '');
    await page.getByLabel('Unidade',{exact:true}).selectOption(units[1].placeId); await page.getByRole('button', { name: 'Escolher data e horário' }).click(); await page.locator('.booking-slots button').last().waitFor(); assert.equal(await page.locator('.booking-slots button').count(), 36); assert.equal(await page.locator('.booking-slots button:disabled').count(), 34); assert.match(await page.locator('.booking-slots button').last().innerText(), /19:40/);
    for (const viewport of [{ width: 390, height: 844 }, { width: 360, height: 640 }, { width: 1280, height: 800 }]) { await page.setViewportSize(viewport); await page.evaluate(() => document.fonts.ready); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2)); await page.screenshot({ path: path.join(output, 'availability-' + viewport.width + '.png'), fullPage: true }); }
    await page.getByRole('button', { name: '12:00 Disponível', exact: true }).click(); await page.getByRole('button', { name: 'Revisar agendamento' }).click(); await page.getByRole('heading', { name: 'Confira antes de confirmar' }).waitFor(); assert.equal(await page.getByRole('button', { name: 'Confirmar agendamento', exact: true }).isDisabled(), true);
    await page.setViewportSize({ width: 390, height: 844 }); await page.screenshot({ path: path.join(output, 'review-mobile.png'), fullPage: true });
    failedAvailability = true; await page.getByRole('button', { name: 'Alterar data ou horário' }).click(); await page.locator('.booking-state .booking-error').waitFor(); assert.equal(await page.locator('.booking-slots button').count(), 0); failedAvailability = false; await page.getByRole('button', { name: 'Tentar novamente', exact: true }).click(); await page.locator('.booking-slots button').last().waitFor();
    await page.getByRole('button', { name: 'Alterar meus dados' }).click(); assert.equal(await page.getByLabel('Nome completo').inputValue(), 'Pessoa Sintética');
    assert.ok(!JSON.stringify(await page.evaluate(() => [Object.entries(localStorage), Object.entries(sessionStorage)])).includes('Pessoa Sintética')); assert.equal(calls.includes('confirm'), false);
    existing = false; await page.reload(); await page.getByLabel('CPF', { exact: true }).fill('11144477735'); await page.getByRole('button', { name: 'Continuar', exact: false }).click(); await page.getByLabel('Nome completo').fill('Nova Pessoa Sintética'); await page.locator('#booking-birth').fill('1990-01-01'); await page.getByLabel('Celular com DDD').fill('41999991234'); await page.locator('#booking-insurance').selectOption('Convênio Teste'); await page.locator('#booking-card').fill('TEST'); await page.locator('#booking-expiry').fill('2027-01-01'); await page.getByLabel('Unidade',{exact:true}).selectOption(units[1].placeId); await page.getByRole('button', { name: 'Escolher data e horário' }).click(); await page.locator('.booking-slots button').last().waitFor();
    config.confirmationEnabled = true;
    await page.reload();
    await page.getByLabel('CPF', { exact: true }).fill('11144477735');
    await page.getByRole('button', { name: 'Continuar', exact: false }).click();
    await page.getByLabel('Nome completo').fill('Nova Pessoa Sintética');
    await page.locator('#booking-birth').fill('1990-01-01');
    await page.locator('#booking-gender').selectOption('female');
    await page.getByLabel('Celular com DDD').fill('41999991234');
    await page.getByLabel('Unidade',{exact:true}).selectOption(units[1].placeId);
    await page.locator('#booking-insurance').selectOption('Convênio Teste');
    await page.locator('#booking-card').fill('TEST');
    await page.locator('#booking-expiry').fill('2027-01-01');
    await page.getByRole('button', { name: 'Escolher data e horário' }).click();
    await page.getByRole('button', { name: '12:00 Disponível', exact: true }).click();
    await page.getByRole('button', { name: 'Revisar agendamento' }).click();
    await page.getByRole('button', { name: 'Confirmar agendamento', exact: true }).click();
    await page.getByRole('heading', { name: 'Confirmação em conferência' }).waitFor();
    await page.getByRole('button', { name: 'Conferir resultado' }).click();
    await page.getByRole('heading', { name: 'Avaliação agendada' }).waitFor();
    await page.getByText(/Protocolo 12345/).waitFor();
    assert.equal(calls.filter(endpoint => endpoint === 'confirm').length, 1);
    configured = false; await page.reload(); await page.getByRole('heading', { name: 'Estamos preparando sua agenda' }).waitFor(); assert.equal(await page.getByLabel('CPF', { exact: true }).count(), 0);
    assert.deepEqual(errors, []); await page.close();
    const admin = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' }); await prepare(admin, { id: 1, role: 'admin', name: 'Admin Teste', permissionsEnabled: true, permissions: [] });
    let settings = { enabled: false, useInstitutionalConnection: false, horizonDays: 30, scheduleIds: [], serviceId: '', insuranceKeys: [], cardRequiredKeys: [], expiryRequiredKeys: [], address: '', contact: '', revision: 0 };
    await admin.route('**/api/evaluation-booking/**', async route => { const request = route.request(); if (request.url().endsWith('/availability')) { assert.deepEqual(request.postDataJSON(), { date: '2026-11-16', insuranceKey: 'insurance:plan', placeId:units[0].placeId }); return route.fulfill({ json: { date: '2026-11-16', slots: [{ time: '08:00', available: true, label: 'Disponível' }, { time: '08:20', available: false, label: 'Ocupado' }] } }); } if (request.url().endsWith('/options')) return route.fulfill({ json: { schedules: units.map((u,i)=>({id:i?'eval-'+i:'eval',name:'Avaliação '+u.name.replace('Realmed ',''),placeId:u.placeId,placeName:u.name})), services: [{ id: 'consult', name: 'Consulta de avaliação', scheduleIds: ['eval','eval-1','eval-2'], insuranceIds: ['insurance'] }], insurances: [{ ...plans[0], insuranceId: 'insurance', scheduleIds: ['eval','eval-1','eval-2'] }] } }); if (request.method() === 'PUT') settings = { ...request.postDataJSON(), revision: 1 }; return route.fulfill({ json: { settings, confirmationEnabled: false } }); });
    await admin.goto(origin + '/configuracoes/agendamento-online'); await admin.getByRole('button', { name: 'Consultar agendas, serviços e convênios do Stenci' }).click(); await admin.getByLabel('Avaliação Matriz · Realmed Matriz', { exact: true }).check(); await admin.getByLabel('Serviço de avaliação', { exact: true }).selectOption('consult'); await admin.locator('.settings-plan input').first().check(); await admin.getByLabel('Contato da recepção', { exact: true }).fill('Contato sintético'); await admin.getByLabel('Endereço · Realmed Matriz').fill('Endereço sintético'); await admin.getByRole('button', { name: 'Salvar configuração' }).click(); await admin.getByText('Configuração salva.', { exact: false }).waitFor(); assert.deepEqual(settings.scheduleIds, ['eval']);
    await admin.getByText('Conferir horários da configuração salva', { exact: true }).click(); await admin.getByLabel('Data da consulta', { exact: true }).fill('2026-11-16'); await admin.getByLabel('Unidade da consulta',{exact:true}).selectOption(units[0].placeId); await admin.getByLabel('Convênio e plano da consulta',{exact:true}).selectOption('insurance:plan'); await admin.getByRole('button', { name: 'Conferir horários', exact: true }).click(); await admin.locator('.settings-slots .available').waitFor(); assert.match(await admin.locator('.settings-slots').innerText(), /08:20/);
    for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) { await admin.setViewportSize(viewport); await admin.evaluate(() => document.fonts.ready); await admin.screenshot({ path: path.join(output, 'settings-' + viewport.width + '.png'), fullPage: true }); assert.ok(await admin.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2), 'settings overflow at ' + viewport.width); }
    console.log('PASS public booking UI: no login/JWT, CPF/DOB flow, existing/new patient, read-only identity, catalogs/cards, 36 slots, unavailable slots disabled, retry preserves data, review/confirmation blocked, no browser persistence, mobile/desktop and private configuration.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
