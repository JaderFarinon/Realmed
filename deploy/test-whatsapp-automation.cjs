// Disposable local MySQL database. No production rows, accounts or external calls.
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto"),
  http = require("node:http"),
  assert = require("node:assert/strict");
const root = path.resolve(__dirname, ".."),
  dep = (name) => require(path.join(root, "backend/node_modules", name));
(async () => {
  const env = dep("dotenv").parse(
    fs.readFileSync(path.join(root, "backend/.env")),
  );
  const connection = {
    host: env.DB_HOST,
    port: Number(env.DB_PORT),
    user: env.DB_USER,
    password: env.DB_PASS,
  };
  assert.ok(["localhost", "127.0.0.1", "::1"].includes(connection.host));
  const database =
    "realmed_whatsapp_verify_" +
    Date.now() +
    "_" +
    crypto.randomBytes(3).toString("hex");
  const admin = await dep("mysql2/promise").createConnection(connection);
  let db,
    created = false,
    webhookServer,
    apiServer;
  try {
    await admin.query("CREATE DATABASE ??", [database]);
    created = true;
    Object.assign(process.env, {
      DB_HOST: connection.host,
      DB_PORT: String(connection.port),
      DB_USER: connection.user,
      DB_PASS: connection.password,
      DB_NAME: database,
    });
    db = dep("knex")({
      client: "mysql2",
      connection: { ...connection, database },
    });
    await db.schema.createTable("users", (t) => {
      t.increments("id");
      t.string("role");
      t.string("status");
      t.string('account_type').defaultTo('STAFF');
      t.string('auth_provider').defaultTo('LOCAL');
      t.string('password_hash');
    });
    await db.schema.createTable("professionals", (t) => {
      t.increments("id");
      t.string("external_id");
      t.boolean("active");
      t.string("full_name");
    });
    await db.schema.createTable("physiotherapy_rotation_agendas", (t) => {
      t.string("schedule_id").primary();
      t.string("schedule_name");
      t.integer("professional_id");
    });
    await db.schema.createTable("patients", (t) => {
      t.increments("id");
      t.string("external_source");
      t.string("external_id");
      t.string("phone");
      t.date("birth_date");
      t.string("gender");
    });
    await db.schema.createTable("billing_collection_days", (t) => {
      t.string("branch_id");
      t.date("service_date");
      t.string("status");
      t.dateTime("last_success_at");
      t.dateTime('requested_at');
      t.dateTime('retry_at');
      t.unique(['branch_id','service_date']);
    });
    await db.schema.createTable("billing_stenci_appointments", (t) => {
      t.string("branch_id");
      t.string("external_id");
      t.date("service_date");
      t.string("schedule_id");
      t.string("schedule_name");
      t.string("patient_external_id");
      t.string("patient_name");
      t.string("start_at");
      t.dateTime("collected_at");
      t.string("status");
      t.boolean("is_session");
      t.boolean("is_evaluation");
      t.boolean("is_physiotherapy");
      t.json("schedule_memberships");
      t.json("expenses");
      t.json("patient_demographics");
    });
    await require(
      path.join(root, "backend/migrations/20261117000001_whatsapp_automation"),
    ).up(db);
    await require(
      path.join(
        root,
        "backend/migrations/20261124000001_whatsapp_service_mappings",
      ),
    ).up(db);
    await require(
      path.join(
        root,
        "backend/migrations/20261124000002_whatsapp_schedule_block_plans",
      ),
    ).up(db);
    await require(path.join(root, "backend/migrations/20261126000001_whatsapp_integration_handoff")).up(db);
    await require(path.join(root, 'backend/migrations/20261126000002_api_user_permissions')).up(db);
    await require(path.join(root, 'backend/migrations/20261126000003_whatsapp_holiday_audiences')).up(db);
    await require(path.join(root, 'backend/migrations/20261126000004_whatsapp_absence_settings')).up(db);
    const branch = "branch-test",
      days = ["2026-11-15", "2026-11-16", "2026-11-17"],
      coverageDays = [...days, "2026-11-18"];
    await db("billing_collection_days").insert(
      coverageDays.map((service_date) => ({
        branch_id: branch,
        service_date,
        status: "COMPLETE",
        last_success_at: "2026-11-17 12:00:00",
      })),
    );
    await db("patients").insert([
      {
        external_source: "STENCI",
        external_id: "patient-absence",
        phone: "41999990001",
      },
      {
        external_source: "STENCI",
        external_id: "patient-survey",
        phone: "41999990002",
      },
      {external_source:'STENCI',external_id:'patient-survey-complete',phone:'41999990006'},
    ]);
    const membership = JSON.stringify([
      { id: "schedule-1", name: "Fisioterapia", place_name: "Matriz" },
    ]);
    await db("billing_stenci_appointments").insert([
      ...days.map((service_date, index) => ({
        branch_id: branch,
        external_id: "miss-" + index,
        service_date,
        schedule_id: "schedule-1",
        schedule_name: "Fisioterapia",
        patient_external_id: "patient-absence",
        patient_name: "Paciente Faltas",
        start_at: service_date + "T09:00:00",
        status: "missed",
        is_session: true,
        is_evaluation: false,
        is_physiotherapy: true,
        schedule_memberships: membership,
        expenses: "[]",
      })),
      {
        branch_id: branch,
        external_id: "finished-10",
        service_date: "2026-11-17",
        schedule_id: "schedule-1",
        schedule_name: "Fisioterapia",
        patient_external_id: "patient-survey-complete",
        patient_name: "Paciente Pesquisa",
        start_at: "2026-11-17T10:00:00",
        status: "finished",
        is_session: true,
        is_evaluation: false,
        is_physiotherapy: true,
        schedule_memberships: membership,
        expenses: "[]",
        bundle_current: 10,
        bundle_total: 10,
      },
      {
        branch_id: branch,
        external_id: "confirmed-1",
        service_date: "2026-11-17",
        schedule_id: "schedule-1",
        schedule_name: "Fisioterapia",
        patient_external_id: "patient-survey",
        patient_name: "Paciente Pesquisa",
        start_at: "2026-11-17T14:00:00",
        status: "confirmed",
        is_session: true,
        is_evaluation: false,
        is_physiotherapy: true,
        schedule_memberships: membership,
        expenses: "[]",
      },
      {
        branch_id: branch,
        external_id: "scheduled-1",
        service_date: "2026-11-18",
        schedule_id: "schedule-1",
        schedule_name: "Fisioterapia",
        patient_external_id: "patient-survey",
        patient_name: "Paciente Pesquisa",
        start_at: "2026-11-18T14:00:00",
        status: "scheduled",
        is_session: true,
        is_evaluation: false,
        is_physiotherapy: true,
        schedule_memberships: membership,
        expenses: "[]",
      },
    ]);
    const service = require(
      path.join(root, "backend/services/whatsappAutomation"),
    );
    const absence = await service.createAbsenceBatch(db, branch, {
      date: "2026-11-17",
    });
    assert.equal(absence.contactable_total, 1);
    const [absenceCase] = await service.listAbsenceCases(
      db,
      absence.id,
      branch,
    );
    assert.equal(absenceCase.totalMisses, 3);
    await assert.rejects(
      () => service.listAbsenceCases(db, absence.id, "another-branch"),
      (error) => error.code === "ABSENCE_BATCH_NOT_FOUND",
    );
    await assert.rejects(
      () =>
        service.recordAbsenceResponse(
          db,
          absenceCase.caseToken,
          { choice: "STOP_TREATMENT", externalEventId: "wrong-branch-event" },
          "another-branch",
        ),
      (error) => error.code === "ABSENCE_CASE_NOT_FOUND",
    );
    const first = await service.recordAbsenceResponse(
      db,
      absenceCase.caseToken,
      {
        choice: "STOP_TREATMENT",
        externalEventId: "meta-response-1",
        text: "Deseja encerrar",
      },
      branch,
    );
    assert.equal(first.billingStatus, "PENDING");
    const repeated = await service.recordAbsenceResponse(
      db,
      absenceCase.caseToken,
      {
        choice: "STOP_TREATMENT",
        externalEventId: "meta-response-1",
        text: "Repetição técnica",
      },
      branch,
    );
    assert.equal(repeated.repeated, true);
    assert.equal(
      Number(
        (await db("whatsapp_absence_responses").count({ n: "*" }).first()).n,
      ),
      1,
    );
    await service.recordAbsenceResponse(
      db,
      absenceCase.caseToken,
      {
        choice: "CONTINUE_TREATMENT",
        externalEventId: "meta-response-2",
        text: "Vai retomar",
      },
      branch,
    );
    const resumption = await service.getResumptionContext(
      db,
      absenceCase.caseToken,
      branch,
    );
    assert.equal(resumption.missingCount, 3);
    assert.equal(resumption.futureAppointments.length, 0);
    assert.ok(resumption.usualDays.length >= 0);
    await assert.rejects(
      () =>
        service.getResumptionContext(
          db,
          absenceCase.caseToken,
          "another-branch",
        ),
      (error) => error.code === "ABSENCE_CASE_NOT_FOUND",
    );
    const fakeStenci = {
      history:async patientId=>({items:(await db('billing_stenci_appointments').where({branch_id:branch,patient_external_id:patientId})).map(r=>({appointmentId:r.external_id,patientId,startDate:r.start_at,status:r.status,scheduleId:r.schedule_id}))}),
      rescheduleAvailability: async (source, dates) => ({ source, durationMinutes: 20, items: [{date:dates[0],scheduleId:source.scheduleId,professionalId:'professional-1',startDate:dates[0]+'T09:00',endDate:dates[0]+'T09:20'}], reserved:false,sameSchedule:true,sameProfessional:true }),
      patient: async () => ({ planId: "plan-1" }),
      availability: async (dates, schedules) => [
        {
          date: dates[0],
          scheduleId: schedules[0],
          items: [
            {
              status: "available",
              occupied: false,
              isSlot: false,
              startDate: dates[0] + "T09:00:00",
              endDate: dates[0] + "T09:01:00",
              planIds: ["plan-1"],
              professionals: [{ id: "professional-1", name: "Fisio de teste" }],
            },
          ],
        },
      ],
      inspectSchedulePeriod: async (target) => ({
        target,
        appointments: [],
        blocked: [],
        checkedAt: new Date().toISOString(),
      }),
      setStatus: async (source, status) => ({
        appointmentId: source.appointmentId,
        status,
      }),
      rescheduleAppointment: async (source, target) => ({
        appointmentId: source.appointmentId,
        scheduleId: target.scheduleId,
        startDate: target.startDate,
        status: "scheduled",
      }),
      copyAppointment: async (source, target) => ({
        appointmentId: "copy-" + source.appointmentId,
        scheduleId: target.scheduleId,
        startDate: target.startDate,
        status: "scheduled",
      }),
      replicateAppointment: async (source, target) => ({ appointmentId: 'replicated-' + source.appointmentId, scheduleId: target.scheduleId, startDate: target.startDate, bundleId: 'series-test', previousTotal: 10, total: 11, reconciled: true }),
      block: async (target) => ({
        appointmentId: "block-test",
        scheduleId: target.scheduleId,
        startDate: target.startDate,
        status: "blocked",
      }),
      releaseBlock: async (source) => ({
        appointmentId: source.appointmentId,
        scheduleId: source.scheduleId,
        status: "released",
        released: true,
      }),
    };
    const available = await service.resumptionAvailability(
      db,
      fakeStenci,
      absenceCase.caseToken,
      {
        weekdays: ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY"],
        preferredTime: "09:00",
        horizonDays: 14,
      },
      branch,
    );
    assert.ok(available.exactMatches.length);
    assert.equal(available.bookingEnabled, true);
    const completion = await service.createCompletionBatch(db, branch, {
      date: "2026-11-17",
    },new Date(),fakeStenci);
    assert.equal(completion.contactable_total, 1);
    const [surveyCase] = await service.listCompletionCases(
      db,
      completion.id,
      branch,
      fakeStenci,
    );
    assert.equal(surveyCase.current, 10);
    assert.equal(surveyCase.total, 10);
    await assert.rejects(
      () => service.listCompletionCases(db, completion.id, "another-branch"),
      (error) => error.code === "COMPLETION_BATCH_NOT_FOUND",
    );
    await assert.rejects(
      () =>
        service.recordSurveyResponse(
          db,
          surveyCase.caseToken,
          {
            structureRating: 5,
            serviceRating: 4,
            professionalsRating: 5,
            overallRating: 5,
            wouldRecommend: 9,
            externalEventId: "wrong-branch-survey",
          },
          "another-branch",
        ),
      (error) => error.code === "COMPLETION_CASE_NOT_FOUND",
    );
    await service.recordSurveyResponse(
      db,
      surveyCase.caseToken,
      {
        structureRating: 5,
        serviceRating: 4,
        professionalsRating: 5,
        overallRating: 5,
        wouldRecommend: 9,
        comment: "Teste",
        externalEventId: "meta-survey-1",
      },
      branch,
    );
    assert.equal(
      (
        await db("whatsapp_completion_cases")
          .where({ case_token: surveyCase.caseToken })
          .first()
      ).response_status,
      "COMPLETED",
    );
    await db("whatsapp_service_mappings").insert({
      branch_id: branch,
      schedule_id: "schedule-1",
      schedule_name: "Fisioterapia",
      modality: "PILATES",
      active: true,
      revision: 1,
    });
    const scheduled = await service.listAppointmentsByStatus(
        db,
        branch,
        "scheduled",
        { from: "2026-11-17", days: 2 },
      ),
      confirmed = await service.listAppointmentsByStatus(
        db,
        branch,
        "confirmed",
        { from: "2026-11-17", days: 2 },
      );
    assert.equal(scheduled.items.length, 1);
    assert.equal(scheduled.items[0].modality, "PILATES");
    assert.equal(scheduled.items[0].modalityConfigured, true);
    assert.equal(confirmed.items.length, 1);
    assert.equal(scheduled.coverage.complete, true);
    const observedSchedule = "a".repeat(24);
    await db("billing_stenci_appointments").insert({
      branch_id: branch,
      external_id: "mapping-option",
      service_date: "2026-11-18",
      schedule_id: observedSchedule,
      schedule_name: "Pilates Teste",
      patient_external_id: "patient-survey",
      patient_name: "Paciente Pesquisa",
      start_at: "2026-11-18T15:00:00",
      status: "finished",
      is_session: false,
      is_evaluation: false,
      is_physiotherapy: false,
      schedule_memberships: "[]",
      expenses: "[]",
    });
    const mappingOptions = await service.serviceMappingOptions(db, branch);
    const observed = mappingOptions.items.find(
      (item) => item.scheduleId === observedSchedule,
    );
    assert.equal(observed.configured, false);
    const mapped = await service.saveServiceMappings(db, branch, {
      items: [
        {
          scheduleId: observedSchedule,
          scheduleName: "Pilates Teste",
          modality: "PILATES",
          revision: 0,
        },
      ],
    });
    assert.equal(mapped.items[0].modality, "PILATES");
    await assert.rejects(
      () =>
        service.saveServiceMappings(db, branch, {
          items: [
            {
              scheduleId: observedSchedule,
              scheduleName: "Pilates Teste",
              modality: "OTHER",
              revision: 0,
            },
          ],
        }),
      (error) => error.code === "WHATSAPP_SERVICE_MAPPING_CONFLICT",
    );
    const event = service.normalizeEvent({
      type: "HOLIDAY",
      name: "Feriado de teste",
      placeIds:['a'.repeat(24)],advanceDays:10,
      startDate: "2026-12-25",
      endDate: "2026-12-25",
      status: "ACTIVE",
    });
    const [eventId] = await db("whatsapp_events").insert({
      ...event,
      branch_id: branch,
    });
    assert.ok(eventId);
    const campaign = service.normalizeEvent({
      type: "CAMPAIGN",
      name: "Campanha de teste",
      startDate: "2026-11-15",
      endDate: "2026-11-17",
      message: "Mensagem",
      sendAt: "2026-11-17T08:00",
      sendDeadlineAt: "2026-11-17T18:00",
      audience: { patientStatus: "ABSENT", gender: "ALL" },
    });
    const [campaignId] = await db("whatsapp_events").insert({
      ...campaign,
      branch_id: branch,
    });
    const preview = await service.campaignPreview(db, {
      id: campaignId,
      revision: 1,
      branch_id: branch,
      ...campaign,
    });
    assert.equal(preview.total, 1);
    const approved = await service.approveCampaign(
      db,
      campaignId,
      1,
      null,
      branch,
    );
    assert.equal(approved.recipients, 1);
    assert.equal(approved.deliveryMode, 'API_PULL');
    const feed = require(path.join(root,'backend/services/whatsappHandoff')).campaigns;
    assert.equal((await feed(db,branch,{},new Date('2026-11-17T12:00:00-03:00'))).items.length,1);
    assert.equal((await feed(db,branch,{},new Date('2026-11-17T07:00:00-03:00'))).items.length,0);
    assert.equal((await feed(db,'another-branch',{},new Date('2026-11-17T12:00:00-03:00'))).items.length,0);
    const frozenBefore=await service.getCampaignRecipients(db,campaignId,1,branch);
    const reapproved=await service.approveCampaign(db,campaignId,1,null,branch);
    assert.equal(reapproved.repeated,true);
    assert.deepEqual(await service.getCampaignRecipients(db,campaignId,1,branch),frozenBefore);
    const [unapprovedId]=await db('whatsapp_events').insert({...campaign,branch_id:branch,status:'ACTIVE'});
    await assert.rejects(()=>service.getCampaignRecipients(db,unapprovedId,1,branch),e=>e.code==='CAMPAIGN_REVISION_NOT_APPROVED');
    assert.equal((await feed(db,branch,{},new Date('2026-11-17T12:00:00-03:00'))).items.length,1);
    assert.equal(
      (await service.getCampaignRecipients(db, campaignId, 1, branch)).items
        .length,
      1,
    );
    await assert.rejects(
      () => service.getCampaignRecipients(db, campaignId, 1, "another-branch"),
      (error) => error.code === "CAMPAIGN_NOT_FOUND",
    );
    await require(path.join(root,"backend/migrations/20261113000001_evaluation_booking")).up(db);
    const evaluationConfig = { ...require(path.join(root,"backend/services/evaluationBooking")).DEFAULT_CONFIG, enabled:true, address:"Rua Sintetica, 123", scheduleIds:["evaluation-test"], serviceId:"evaluation-service", insuranceKeys:["insurance-test:plan-test"] };
    await db("evaluation_booking_config").where({id:1}).update({settings:JSON.stringify(evaluationConfig),revision:1});
    const evaluationOptions = { schedules:[{id:"evaluation-test"}], services:[{id:"evaluation-service",name:"Avaliação",scheduleIds:["evaluation-test"],insuranceIds:["insurance-test"]}], insurances:[{key:"insurance-test:plan-test",insuranceId:"insurance-test",planId:"plan-test",scheduleIds:["evaluation-test"]}] };
    let evaluationWrites = 0;
    const fakeEvaluation = { ready:()=>true, options:async()=>evaluationOptions, lookup:async()=>null,
      quote:async()=>({target:{scheduleId:"evaluation-test",startDate:"2026-11-27T09:00",endDate:"2026-11-27T09:20"},price:{totalInsurance:0,totalParticular:0}}),
      book:async(_config,_context,quote,validate)=>{await validate();evaluationWrites++;return {appointmentId:"evaluation-created",patientId:"new-patient",...quote.target,reconciled:true,status:"scheduled"};} };
    const apiJwtSecret = crypto.randomBytes(32).toString('hex');
    const apiPasswordHash = await dep('bcryptjs').hash('Disposable password API 2026!', 4);
    const [apiUserId] = await db('users').insert({role:'user',status:'active',account_type:'API',auth_provider:'LOCAL',password_hash:apiPasswordHash});
    const { catalog } = require(path.join(root, 'backend/services/apiEndpointCatalog'));
    await db('api_user_endpoint_permissions').insert(catalog.map(e=>({user_id:apiUserId,endpoint_key:e.key})));
    const apiToken = dep('jsonwebtoken').sign({id:apiUserId,role:'user',accountType:'API',credentialVersion:require(path.join(root,'backend/middleware/apiUserAuth')).credentialVersion(apiPasswordHash)},apiJwtSecret,{audience:'realmed-api-user',expiresIn:'2h'});
    const api = dep("express")();
    api.use(dep("express").json());
    api.use(
      "/api/integrations/whatsapp/v1",
      require(path.join(root, "backend/routes/whatsapp")).createWhatsAppRouters(
        {
          db,
          apiJwtSecret,
          branchId: branch,
          stenciConnector: fakeStenci,
          evaluationConnector: fakeEvaluation,
          evaluationNow: ()=>Date.parse("2026-11-26T06:00:00-03:00"),
          holidayNow: ()=>new Date('2030-12-10T12:00:00Z'),
          holidayConfigured: ()=>true,
          absenceNow:()=>new Date('2026-11-17T15:00:00Z'),
          completionNow:()=>new Date('2026-11-18T15:00:00Z'),
        },
      ).integrationRouter,
    );
    apiServer = http.createServer(api);
    await new Promise((resolve) => apiServer.listen(0, "127.0.0.1", resolve));
    const apiBase = `http://127.0.0.1:${apiServer.address().port}/api/integrations/whatsapp/v1`,
      headers = {
        Authorization: `Bearer ${apiToken}`,
        "Content-Type": "application/json",
      },
      json = async (response, status = 200) => {
        const payload = await response.json();
        assert.equal(response.status, status, JSON.stringify(payload));
        return payload;
      };
    assert.equal((await fetch(apiBase + "/health")).status, 401);
    const health = await json(await fetch(apiBase + "/health", { headers }));
    assert.equal(health.timeZone, "America/Sao_Paulo");
    const capabilities = await json(
      await fetch(apiBase + "/capabilities", { headers }),
    );
    assert.equal(capabilities.explicitServiceModalities, true);
    assert.equal(capabilities.scheduleBlockPatientChoices, true);
    assert.equal(capabilities.scheduleBlockRelease, true);
    assert.equal(capabilities.evaluationBooking,true);
    assert.equal(capabilities.stenciAtomicSlotReservation,false);
    assert.equal(capabilities.campaignDeliveryMode,'API_PULL');
    assert.equal(capabilities.seriesReplication,true);
    assert.equal(capabilities.confirmedDefaultDays,1);
    assert.equal(capabilities.scheduledDefaultDays,2);
    const defaultConfirmed = await service.listAppointmentsByStatus(db,branch,'confirmed',{from:'2026-11-17'});
    assert.equal(defaultConfirmed.from,defaultConfirmed.to);
    const replacementBody = {sourceDate:'2026-11-17',sourceScheduleId:'schedule-1',targetScheduleId:'schedule-1',professionalId:'professional-1',startDate:'2035-01-01T09:00',endDate:'2035-01-01T09:01',confirmed:true};
    const replaceCall = (body,key='http-series-replacement-001')=>fetch(apiBase+'/appointments/http-missed-test/replacements',{method:'POST',headers:{...headers,'Idempotency-Key':key},body:JSON.stringify(body)});
    assert.equal((await replaceCall({...replacementBody,confirmed:false})).status,422);
    assert.equal((await replaceCall({...replacementBody,sourceStatus:'finished'})).status,422);
    const replacementHttp = await json(await replaceCall(replacementBody));
    assert.equal(replacementHttp.result.bundleId,'series-test');assert.equal(replacementHttp.result.total,11);assert.equal(replacementHttp.result.reconciled,true);
    assert.equal((await json(await replaceCall(replacementBody))).repeated,true);
    assert.equal((await json(await replaceCall(replacementBody,'http-series-replacement-other-key'),409)).code,'STENCI_REPLACEMENT_ALREADY_CLAIMED');
    await db('api_user_endpoint_permissions').where({user_id:apiUserId,endpoint_key:'POST /appointments/{appointmentId}/replacements'}).delete();
    assert.equal((await replaceCall(replacementBody)).status,403);
    await db('api_user_endpoint_permissions').insert({user_id:apiUserId,endpoint_key:'POST /appointments/{appointmentId}/replacements'});
    const rescheduleSlots = await json(await fetch(apiBase+'/appointments/scheduled-1/availability',{method:'POST',headers,body:JSON.stringify({date:'2026-11-18',scheduleId:'schedule-1',dates:['2026-12-01']})}));
    assert.equal(rescheduleSlots.reserved,false);assert.equal(rescheduleSlots.sameProfessional,true);assert.equal(rescheduleSlots.items.length,1);
    const evaluationCall = (endpoint,body,context,key)=>fetch(apiBase+"/evaluations/"+endpoint,{method:"POST",headers:{...headers,...(context?{"X-Booking-Context":context}:{}),...(key?{"Idempotency-Key":key}:{})},body:JSON.stringify(body)});
    const identity = await json(await evaluationCall("identify",{cpf:"52998224725"}));
    assert.equal(identity.needsBirthDate,false);
    await json(await evaluationCall("details",{name:"Pessoa Sintetica",birthDate:"1990-01-01",phone:"41999991234",gender:"female",insuranceKey:"insurance-test:plan-test"},identity.context));
    const quote = await json(await evaluationCall("quote",{date:"2026-11-27",time:"09:00"},identity.context));
    assert.equal(quote.reserved,false);
    assert.equal((await evaluationCall("book",{quoteToken:quote.quoteToken,confirmed:false},identity.context,"evaluation-http-001")).status,422);
    const booking = await json(await evaluationCall("book",{quoteToken:quote.quoteToken,confirmed:true},identity.context,"evaluation-http-001"),201);
    assert.equal(booking.status,"SUCCEEDED");
    assert.equal((await json(await evaluationCall("book",{quoteToken:quote.quoteToken,confirmed:true},identity.context,"evaluation-http-001"),201)).repeated,true);
    assert.equal(evaluationWrites,1);
    assert.equal((await evaluationCall("book",{quoteToken:quote.quoteToken,confirmed:true},identity.context,"evaluation-http-002")).status,409);
    const savedEvaluation = await db("whatsapp_stenci_operations").where({operation_key:"evaluation-http-001",branch_id:branch}).first();
    assert.ok(!JSON.stringify(savedEvaluation.request_snapshot).includes("52998224725"));
    assert.ok(!JSON.stringify(savedEvaluation.request_snapshot).includes("Pessoa Sintetica"));
    await db("evaluation_booking_config").where({id:1}).update({settings:JSON.stringify({...evaluationConfig,address:""}),revision:2});
    const withoutAddress = await json(await evaluationCall("identify",{cpf:"52998224725"}));
    await json(await evaluationCall("details",{name:"Pessoa Sintetica",birthDate:"1990-01-01",phone:"41999991234",gender:"female",insuranceKey:"insurance-test:plan-test"},withoutAddress.context));
    assert.equal((await json(await evaluationCall("quote",{date:"2026-11-27",time:"09:00"},withoutAddress.context),503)).code,"BOOKING_LOCATION_PENDING");
    assert.equal(evaluationWrites,1);
    const apiScheduled = await json(
      await fetch(apiBase + "/appointments/scheduled?from=2026-11-17&days=2", {
        headers,
      }),
    );
    assert.equal(apiScheduled.items[0].modality, "PILATES");
    const apiConfirmed = await json(
      await fetch(apiBase + "/appointments/confirmed?from=2026-11-17&days=2", {
        headers,
      }),
    );
    assert.equal(apiConfirmed.items.length, 1);
    const apiAbsence = await json(
      await fetch(apiBase + "/absence-batches", {
        method: "POST",
        headers,
        body: JSON.stringify({
          date: "2026-11-17",
        }),
      }),
      201,
    );
    assert.equal(apiAbsence.id, absence.id);
    assert.equal(
      (
        await json(
          await fetch(apiBase + `/absence-batches/${absence.id}/items`, {
            headers,
          }),
        )
      ).items.length,
      1,
    );
    const apiAvailability = await json(
      await fetch(
        apiBase + `/absence-cases/${absenceCase.caseToken}/availability`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({
            weekdays: ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY"],
            preferredTime: "09:00",
            horizonDays: 14,
          }),
        },
      ),
    );
    assert.equal(apiAvailability.bookingEnabled, true);
    const apiCompletion = await json(
      await fetch(apiBase + "/completion-batches", {
        method: "POST",
        headers,
        body: JSON.stringify({ date: "2026-11-17" }),
      }),
      201,
    );
    assert.equal(apiCompletion.id, completion.id);
    assert.equal(
      (
        await json(
          await fetch(apiBase + `/completion-batches/${completion.id}/items`, {
            headers,
          }),
        )
      ).items.length,
      1,
    );
    const recipients = await json(
      await fetch(apiBase + `/campaigns/${campaignId}/recipients?revision=1`, {
        headers,
      }),
    );
    assert.equal(recipients.items.length, 1);
    const statusOp = await json(
      await fetch(apiBase + "/appointments/scheduled-1/status", {
        method: "POST",
        headers: { ...headers, "Idempotency-Key": "contract-status-1" },
        body: JSON.stringify({
          date: "2026-11-18",
          scheduleId: "schedule-1",
          status: "confirmed",
        }),
      }),
    );
    assert.equal(statusOp.status, "SUCCEEDED");
    const rescheduleOp = await json(
      await fetch(apiBase + "/appointments/scheduled-1/reschedule", {
        method: "POST",
        headers: { ...headers, "Idempotency-Key": "contract-reschedule-1" },
        body: JSON.stringify({
          date: "2026-11-18",
          sourceScheduleId: "schedule-1",
          targetScheduleId: "schedule-1",
          professionalId: "professional-1",
          startDate: "2026-11-19T09:00",
          endDate: "2026-11-19T09:01",
        }),
      }),
    );
    assert.equal(rescheduleOp.status, "SUCCEEDED");
    const blockOp = await json(
      await fetch(apiBase + "/schedule-blocks", {
        method: "POST",
        headers: { ...headers, "Idempotency-Key": "contract-block-1" },
        body: JSON.stringify({
          scheduleId: "schedule-1",
          professionalId: "professional-1",
          startDate: "2026-11-20T09:00",
          endDate: "2026-11-20T09:01",
          notes: "Teste descartável",
        }),
      }),
      201,
    );
    assert.equal(blockOp.status, "SUCCEEDED");
    const releaseOp = await json(
      await fetch(apiBase + "/schedule-blocks/block-test", {
        method: "DELETE",
        headers: { ...headers, "Idempotency-Key": "contract-release-1" },
        body: JSON.stringify({ date: "2026-11-20", scheduleId: "schedule-1" }),
      }),
    );
    assert.equal(releaseOp.status, "SUCCEEDED");
    assert.equal(releaseOp.result.released, true);
    assert.equal(
      (
        await json(
          await fetch(apiBase + "/operations/contract-block-1", { headers }),
        )
      ).operationKey,
      "contract-block-1",
    );
    const campaignWorker = require(path.join(root,'backend/services/whatsappCampaignWorker'));
    await assert.rejects(()=>campaignWorker.notifyCampaign(db,campaignId),e=>e.code==='CAMPAIGN_API_PULL_ONLY');
    assert.equal(campaignWorker.startWorker(db),null);
    assert.equal((await campaignWorker.runDueCampaigns(db)).attempted,0);
    assert.equal((await db('whatsapp_events').where({id:campaignId}).first()).webhook_status,'API_READY');
    const writes = require(
      path.join(root, "backend/services/whatsappAppointmentWrites"),
    );
    let executions = 0;
    const writeArgs = {
      db,
      branchId: branch,
      operationKey: "write-test-001",
      kind: "SCHEDULE_BLOCK",
      input: {
        destination: {
          scheduleId: "schedule-1",
          startDate: "2026-11-18T09:00",
        },
      },
      targetKey: `${branch}:schedule-1:2026-11-18T09:00`,
      executor: async () => {
        executions++;
        return { appointmentId: "blocked-test", status: "blocked" };
      },
    };
    const writeFirst = await writes.execute(writeArgs),
      writeRepeated = await writes.execute(writeArgs);
    assert.equal(writeFirst.status, "SUCCEEDED");
    assert.equal(writeRepeated.repeated, true);
    const otherBranchWrite = await writes.execute({
      ...writeArgs,
      branchId: "another-branch",
      input: {
        destination: {
          scheduleId: "schedule-2",
          startDate: "2026-11-18T10:00",
        },
      },
      targetKey: "another-branch:schedule-2:2026-11-18T10:00",
    });
    assert.equal(otherBranchWrite.status, "SUCCEEDED");
    assert.equal(executions, 2);
    const replacementArgs = { ...writeArgs, kind:'SERIES_REPLACEMENT', sourceAppointmentId:'missed-series-test', oncePerSource:true, operationKey:'series-replacement-first', targetKey:`${branch}:series-test:2035-01-01T09:00` };
    assert.equal((await writes.execute(replacementArgs)).status,'SUCCEEDED');
    assert.equal((await writes.execute(replacementArgs)).repeated,true);
    await assert.rejects(()=>writes.execute({...replacementArgs,operationKey:'series-replacement-another-key',targetKey:`${branch}:series-test:2035-01-03T09:00`}),{code:'STENCI_REPLACEMENT_ALREADY_CLAIMED'});
    await writes.execute({...replacementArgs,sourceAppointmentId:'legacy-replaced-source',kind:'RESUMPTION_COPY',oncePerSource:false,operationKey:'legacy-copy-receipt',targetKey:`${branch}:series-legacy:2035-01-01T09:00`});
    await assert.rejects(()=>writes.execute({...replacementArgs,sourceAppointmentId:'legacy-replaced-source',operationKey:'native-after-legacy-copy',targetKey:`${branch}:series-legacy:2035-01-03T09:00`}),{code:'STENCI_REPLACEMENT_ALREADY_CLAIMED'});
    assert.equal(
      Number(
        (await db("whatsapp_stenci_slot_locks").count({ n: "*" }).first()).n,
      ),
      0,
    );
    const ambiguousKey = "ambiguous-evaluation-001", ambiguousTarget = `${branch}:schedule-ambiguous:2026-11-28T09:00`;
    const waitingArgs = {...replacementArgs,sourceAppointmentId:'uncertain-miss-series-test',operationKey:'series-replacement-uncertain',targetKey:`${branch}:series-test:2035-01-04T09:00`,executor:async()=>{throw Object.assign(new Error('Timeout'),{code:'STENCI_WRITE_AMBIGUOUS'})}};
    await assert.rejects(()=>writes.execute(waitingArgs),{code:'STENCI_WRITE_AMBIGUOUS'});
    await assert.rejects(()=>writes.execute({...waitingArgs,operationKey:'series-replacement-uncertain-new-key',targetKey:`${branch}:series-test:2035-01-05T09:00`}),e=>['STENCI_OPERATION_PENDING','STENCI_SLOT_BUSY'].includes(e.code));
    await assert.rejects(() => writes.execute({ ...writeArgs, operationKey: ambiguousKey, targetKey: ambiguousTarget, executor: async () => { throw Object.assign(new Error("Uncertain commit"), { code: "STENCI_WRITE_AMBIGUOUS" }); } }), { code: "STENCI_WRITE_AMBIGUOUS" });
    assert.equal((await writes.getOperation(db, branch, ambiguousKey)).status, "AMBIGUOUS");
    await db("whatsapp_stenci_slot_locks").where({ target_key: ambiguousTarget }).update({ expires_at: new Date("2000-01-01T00:00:00Z") });
    await assert.rejects(() => writes.execute({ ...writeArgs, operationKey: "new-key-must-not-retry", targetKey: ambiguousTarget }), { code: "STENCI_OPERATION_PENDING" });
    await assert.rejects(() => writes.getOperation(db, "another-branch", ambiguousKey), { code: "STENCI_OPERATION_NOT_FOUND" });
    let transactions = 0;
    const failingDb = new Proxy(db,{ get(target,key){ if(key === "transaction") return async fn=>{ if(++transactions===2) throw new Error("Simulated persistence failure after vendor success"); return target.transaction(fn); }; return Reflect.get(target,key); } });
    await assert.rejects(()=>writes.execute({...writeArgs,db:failingDb,operationKey:"vendor-succeeded-db-failed",targetKey:`${branch}:reconcile-persistence:2026-11-28T10:00`}),{code:"STENCI_WRITE_AMBIGUOUS"});
    assert.equal((await writes.getOperation(db,branch,"vendor-succeeded-db-failed")).status,"AMBIGUOUS");
    const [originProfessional] = await db("professionals").insert({
      external_id: "professional-plan-1",
      active: true,
      full_name: "Fisio origem",
    });
    const [targetProfessional] = await db("professionals").insert({
      external_id: "professional-plan-2",
      active: true,
      full_name: "Fisio substituto",
    });
    await db("physiotherapy_rotation_agendas").insert([
      {
        schedule_id: "schedule-plan-1",
        schedule_name: "Agenda origem",
        professional_id: originProfessional,
      },
      {
        schedule_id: "schedule-plan-2",
        schedule_name: "Agenda substituta",
        professional_id: targetProfessional,
      },
    ]);
    const blockPlans = require(
      path.join(root, "backend/services/whatsappScheduleBlocks"),
    );
    let impacted = true;
    let newlyOccupied = [], blockCalls = 0;
    const planConnector = {
      scheduleCatalog:async()=>[{scheduleId:'schedule-plan-1',placeId:'a'.repeat(24)},{scheduleId:'schedule-plan-2',placeId:'a'.repeat(24)}],
      replicateAppointment:async(source,target)=>{impacted=false;return {appointmentId:'new-replication',bundleId:'same-series',total:11,reconciled:true,...target}},
      inspectSchedulePeriod: async (target) => ({
        target,
        blocked: [],
        appointments: newlyOccupied.length ? newlyOccupied : impacted
          ? [
              {
                appointmentId: "appointment-plan-1",
                patientId: "patient-plan-1",
                patientName: "Paciente do bloqueio",
                phone: "41999990003",
                scheduleId: "schedule-plan-1",
                professionalId: "professional-plan-1",
                startDate: "2026-11-25T09:00",
                endDate: "2026-11-25T09:01",
                status: "scheduled",
              },
            ]
          : [],
      }),
      patient: async () => ({ planId: "plan-1" }),
      availability: async (dates, schedules) =>
        dates.flatMap((date) =>
          schedules.map((scheduleId) => ({
            date,
            scheduleId,
            items: [
              {
                status: "available",
                occupied: false,
                isSlot: false,
                startDate: date + "T09:00",
                endDate: date + "T09:01",
                planIds: ["plan-1"],
                professionals: [
                  {
                    id:
                      scheduleId === "schedule-plan-2"
                        ? "professional-plan-2"
                        : "professional-plan-1",
                    name: "Fisio",
                  },
                ],
              },
            ],
          })),
        ),
      rescheduleAppointment: async (source, target) => {
        impacted = false;
        return {
          appointmentId: source.appointmentId,
          scheduleId: target.scheduleId,
          startDate: target.startDate,
          status: "scheduled",
        };
      },
      history: async patientId => ({ items: newlyOccupied.filter(item => item.patientId === patientId).map(item => ({ ...item, status: 'rescheduled' })) }),
      block: async (target) => (blockCalls++, {
        appointmentId: "block-plan-1",
        scheduleId: target.scheduleId,
        startDate: target.startDate,
        status: "blocked",
      }),
      releaseBlock: async (source) => ({
        appointmentId: source.appointmentId,
        status: "released",
        released: true,
      }),
    };
    const plan = await blockPlans.createPlan(
      db,
      planConnector,
      branch,
      {
        scheduleId: "schedule-plan-1",
        professionalId: "professional-plan-1",
        startDate: "2026-11-25T09:00",
        endDate: "2026-11-25T10:00",
        notes: "Ausência do fisioterapeuta",
      },
      null,
      { scheduleName: "Agenda teste", professionalName: "Fisio teste" },
    );
    assert.equal(plan.status, "AWAITING_PATIENTS");
    const [planCase] = await blockPlans.listCases(db, plan.id, branch);
    await blockPlans.recordResponse(db, plan.id, planCase.caseToken, branch, {
      choice: "SUBSTITUTE",
      externalEventId: "block-response-1",
    });
    const planOptions = await blockPlans.patientOptions(
      db,
      planConnector,
      plan.id,
      planCase.caseToken,
      branch,
      {
        mode: "SUBSTITUTE",
        dates: ["2026-11-25"],
        scheduleIds: ["schedule-plan-2"],
      },
    );
    assert.equal(planOptions.items.length, 1);
    assert.equal(planOptions.items[0].professional.id, "professional-plan-2");
    await assert.rejects(()=>blockPlans.rescheduleCase(db,planConnector,writes,plan.id,planCase.caseToken,branch,'blocked-transfer-contract',{targetScheduleId:'schedule-plan-2',professionalId:'professional-plan-2',startDate:'2026-11-25T09:00',endDate:'2026-11-25T09:01'}),e=>e.code==='SCHEDULE_BLOCK_TRANSFER_CONTRACT_REQUIRED');
    await blockPlans.recordResponse(db,plan.id,planCase.caseToken,branch,{choice:'SAME_PROFESSIONAL',externalEventId:'block-response-same-professional'});
    await blockPlans.rescheduleCase(
      db,
      planConnector,
      writes,
      plan.id,
      planCase.caseToken,
      branch,
      "block-reschedule-1",
      {
        targetScheduleId: "schedule-plan-1",
        professionalId: "professional-plan-1",
        startDate: "2026-12-02T09:00",
        endDate: "2026-12-02T09:01",
      },
    );
    assert.equal(
      (await blockPlans.getPlan(db, plan.id, branch)).status,
      "READY_TO_BLOCK",
    );
    newlyOccupied = [
      { ...planCase.source, appointmentId: 'appointment-plan-new', patientId: 'patient-plan-new', patientName: 'Novo paciente teste' },
      planCase.source,
    ];
    await assert.rejects(() => blockPlans.finalizePlan(db, planConnector, writes, plan.id, branch, 'block-finalize-refresh'), e => e.code === 'SCHEDULE_BLOCK_PATIENTS_REMAIN');
    const refreshedCases = await blockPlans.listCases(db, plan.id, branch);
    assert.equal(refreshedCases.length, 2);
    assert.equal(refreshedCases.find(item => item.appointmentId === planCase.appointmentId).executionStatus, 'NEEDS_HUMAN');
    assert.equal(refreshedCases.find(item => item.appointmentId === 'appointment-plan-new').executionStatus, 'PENDING');
    assert.equal((await blockPlans.getPlan(db, plan.id, branch)).status, 'AWAITING_PATIENTS');
    assert.equal(blockCalls, 0);
    await assert.rejects(() => blockPlans.finalizePlan(db, planConnector, writes, plan.id, branch, 'block-finalize-refresh'), e => e.code === 'SCHEDULE_BLOCK_PATIENTS_PENDING');
    assert.equal((await blockPlans.listCases(db, plan.id, branch)).length, 2);
    for (const item of refreshedCases) await blockPlans.resolveCase(db, planConnector, plan.id, item.caseToken, branch, { resolution: 'REMOVED' });
    newlyOccupied = [];
    const finalized = await blockPlans.finalizePlan(
      db,
      planConnector,
      writes,
      plan.id,
      branch,
      "block-finalize-1",
    );
    assert.equal(finalized.status, "BLOCKED");
    assert.equal(blockCalls, 1);
    const released = await blockPlans.releasePlan(
      db,
      planConnector,
      writes,
      plan.id,
      branch,
      "block-release-1",
    );
    assert.equal(released.status, "RELEASED");
    const handoff = require(path.join(root, 'backend/services/whatsappHandoff'));
    const location = await handoff.saveLocation(db, branch, { placeId: 'a'.repeat(24), name: 'Matriz teste', address: 'Endereço de teste', revision: 0 });
    assert.equal(location.revision, 1);
    assert.equal((await handoff.locations(db, 'another-branch')).items.length, 0);
    assert.equal(handoff.appointmentLocation({ schedule_memberships: JSON.stringify([{ place_id: location.placeId }]) }, [location]).location.address, 'Endereço de teste');
    await assert.rejects(() => handoff.saveLocation(db, branch, { placeId: location.placeId, name: 'Outro', address: 'Outro', revision: 0 }), e => e.code === 'LOCATION_REVISION_CONFLICT');
    const [pendingCaseId] = await db('whatsapp_absence_cases').insert({ batch_id: absence.id, case_token: 'followup-test-case', patient_external_id: 'patient-followup', patient_name: 'Paciente pendente', phone: '41999990004', absence_snapshot: '{}' });
    const contactNow = new Date('2026-11-26T15:00:00Z');
    await handoff.recordContact(db, branch, 'followup-test-case', { externalEventId: 'sent-1', sentAt: '2026-11-24T15:00:00Z' }, contactNow);
    assert.equal((await handoff.recordContact(db, branch, 'followup-test-case', { externalEventId: 'sent-1', sentAt: '2026-11-24T15:00:00Z' }, contactNow)).repeated, true);
    assert.equal((await handoff.followups(db, branch, {}, contactNow)).items.length, 1);
    assert.equal((await handoff.followups(db, 'another-branch', {}, contactNow)).items.length, 0);
    await db('whatsapp_absence_cases').where({ id: pendingCaseId }).update({ choice: 'CONTINUE_TREATMENT' });
    assert.equal((await handoff.followups(db, branch, {}, contactNow)).items.length, 0);
    await db('whatsapp_absence_cases').where({ id: pendingCaseId }).update({ choice: 'STOP_TREATMENT' });
    const futureDate = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    let canceled = 0;
    const cancelConnector = { history: async () => ({ fetchedAt: new Date().toISOString(), items: canceled ? [] : [{ appointmentId: 'future-id', patientId: 'patient-followup', startDate: futureDate + 'T10:00', scheduleId: 'schedule-future', status: 'scheduled' }] }), setStatus: async (locator, status, patientId, guard) => { assert.equal(patientId, 'patient-followup'); assert.equal(guard.futureOnly, true); assert.equal(status, 'patient_canceled'); canceled++; return { appointmentId: locator.appointmentId, status }; } };
    const cancelInput = { confirmed: true, appointments: [{ appointmentId: 'future-id', date: futureDate, scheduleId: 'schedule-future' }] };
    const canceledResult = await handoff.cancelFuture(db, cancelConnector, writes, branch, 'followup-test-case', 'future-cancel-test', cancelInput);
    assert.equal(canceledResult.status, 'SUCCEEDED');
    assert.equal((await handoff.cancelFuture(db, cancelConnector, writes, branch, 'followup-test-case', 'future-cancel-test', cancelInput)).results[0].repeated, true);
    assert.equal(canceled, 1);
    await assert.rejects(() => handoff.cancelFuture(db, cancelConnector, writes, branch, 'followup-test-case', 'other-cancel-test', { ...cancelInput, confirmed: false }), e => e.code === 'ABSENCE_STOP_CONFIRMATION_REQUIRED');
    await db('whatsapp_events').insert({ branch_id: branch, type: 'HOLIDAY', name: 'Feriado integração', start_date: '2026-12-05', end_date: '2026-12-05', status: 'ACTIVE' });
    assert.equal((await handoff.holidays(db, branch, { from: '2026-11-26', advanceDays: 10 })).items.length, 1);
    assert.equal((await handoff.holidays(db, 'another-branch', { from: '2026-11-26', advanceDays: 10 })).items.length, 0);
    assert.equal((await handoff.conversionCandidates(db, branch)).enabled, false);
    await handoff.saveSettings(db, branch, { conversionEnabled: true, conversionWaitingDays: 3, conversionLookbackDays: 4, revision: 0 });
    await assert.rejects(() => handoff.saveSettings(db, branch, { conversionEnabled: false, conversionWaitingDays: 3, conversionLookbackDays: 4, revision: 0 }), e => e.code === 'WHATSAPP_SETTINGS_CONFLICT');
    await assert.rejects(() => handoff.conversionCandidates(db, branch, { date: '2026-11-17' }), e => e.code === 'CONVERSION_COVERAGE_INCOMPLETE');
    await handoff.saveSettings(db, branch, { conversionEnabled: true, conversionWaitingDays: 1, conversionLookbackDays: 2, revision: 1 });
    const conversion = await handoff.conversionCandidates(db, branch, { date: '2026-11-17' });
    assert.equal(conversion.coverage.complete, true);
    const cohortRow = (id, patient, service_date, extra = {}) => ({ branch_id: branch, external_id: id, patient_external_id: patient, patient_name: patient, service_date, start_at: service_date + 'T09:00:00', schedule_id: 'conversion-schedule', schedule_name: 'Avaliação', status: 'finished', is_evaluation: true, is_session: false, is_physiotherapy: false, schedule_memberships: '[]', expenses: '[]', ...extra });
    await db('billing_stenci_appointments').insert([
      cohortRow('eval-eligible', 'conv-eligible', '2026-11-15'),
      cohortRow('eval-booked', 'conv-booked', '2026-11-15'),
      cohortRow('session-booked', 'conv-booked', '2026-12-01', { status: 'scheduled', is_evaluation: false, is_session: true }),
      cohortRow('eval-started', 'conv-started', '2026-11-15'),
      cohortRow('session-started', 'conv-started', '2026-11-16', { is_evaluation: false, is_session: true }),
      cohortRow('eval-old', 'conv-reassessed', '2026-11-15'),
      cohortRow('eval-new', 'conv-reassessed', '2026-11-17'),
    ]);
    const candidates = await handoff.conversionCandidates(db, branch, { date: '2026-11-17' });
    assert.deepEqual(candidates.items.filter(x => x.patientId.startsWith('conv-')).map(x => x.patientId), ['conv-eligible']);
    await assert.rejects(() => handoff.conversionCandidates(db, branch, { date: '2026-11-17', waitingDays: 90 }), e => e.code === 'CONVERSION_SETTINGS_ONLY');
    assert.equal((await json(await fetch(apiBase + '/locations', { headers }))).items.length, 1);
    assert.equal((await json(await fetch(apiBase + '/holidays?from=2026-11-26&advanceDays=10', { headers }))).items.length, 1);
    await require('./test-whatsapp-survey-cases.cjs')({db,branch,apiBase,headers,json});
    await require('./test-whatsapp-absence-settings.cjs')({db,branch,apiBase,headers,json});
    await require('./test-whatsapp-holiday-cases.cjs')({db,branch,apiBase,headers,json,apiUserId});
    assert.ok(
      Number(
        (await db("whatsapp_automation_audit").count({ n: "*" }).first()).n,
      ) >= 13,
    );
    console.log(
      "PASS WhatsApp automation/MySQL: migrations, Omnvye HTTP contract, explicit Pilates mapping, daily pull lists, patient-by-patient schedule blocking, reconciled unblock, branch isolation, absence/resumption, idempotent Stenci operations, survey, campaign API pull, immutable approval and no outgoing transport. Disposable data only.",
    );
  } finally {
    if (apiServer) await new Promise((resolve) => apiServer.close(resolve));
    if (webhookServer)
      await new Promise((resolve) => webhookServer.close(resolve));
    if (db) await db.destroy();
    if (created) await admin.query("DROP DATABASE ??", [database]);
    await admin.end();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
