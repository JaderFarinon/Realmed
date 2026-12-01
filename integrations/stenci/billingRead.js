// Contracts observed in the agenda/invoice HAR. Never forward clinical text or raw payloads.
function billingOptions(input = {}) {
  const kind = String(input.kind || "");
  if (!["schedules", "calendar", "invoices", "account"].includes(kind))
    throw Object.assign(new Error("Consulta de faturamento inválida."), {
      status: 400,
    });
  const options = { kind };
  if (kind === "calendar") {
    const date = String(input.date || ""),
      scheduleId = String(input.scheduleId || "");
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date ||
      !/^[a-f0-9]{24,32}$/i.test(scheduleId)
    )
      throw Object.assign(new Error("Informe uma data e agenda válidas."), {
        status: 400,
      });
    Object.assign(options, { date, scheduleId });
  }
  if (kind === "invoices") {
    const offset = Number(input.offset || 0);
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100000)
      throw Object.assign(new Error("Página inválida."), { status: 400 });
    options.offset = offset;
  }
  if (kind === "account") {
    const id = String(input.id || "");
    if (!/^[a-f0-9]{24,32}$/i.test(id))
      throw Object.assign(new Error("Conta inválida."), { status: 400 });
    options.id = id;
  }
  return options;
}
function appointmentAuditOptions(input = {}) {
  const appointmentId = String(input.appointmentId || "");
  if (!/^[a-f0-9]{24,32}$/i.test(appointmentId))
    throw Object.assign(new Error("Agendamento inválido."), { status: 400 });
  return { appointmentId };
}
function patientAppointmentHistoryOptions(input = {}) {
  const patientId = String(input.patientId || "");
  if (!/^[a-f0-9]{24,32}$/i.test(patientId))
    throw Object.assign(new Error("Paciente inválido."), { status: 400 });
  return { patientId };
}
const historyDate = value => typeof value === "string" && Number.isFinite(Date.parse(value))
  ? new Date(value).toISOString()
  : null;
async function patientAppointmentHistoryRead(client, input) {
  const options = patientAppointmentHistoryOptions(input);
  client.assertAuthenticated();
  const data = await client.request("/v1/appointments", {
    base: "api",
    query: { patientId: options.patientId, startDateTime: "2020-01-01", limit: 0, offset: 0 },
  });
  if (!Array.isArray(data?.items) || data.items.length > 5000 ||
      (Number.isFinite(Number(data.total)) && Number(data.total) !== data.items.length))
    throw Object.assign(new Error("Histórico de agendamentos Stenci incompleto."), { status: 502 });
  const items = data.items.map(row => ({
    appointmentId: typeof row?.id === "string" ? row.id : null,
    patientId: typeof row?.patient?.id === "string" ? row.patient.id : null,
    scheduleId: typeof row?.schedule?.id === "string" ? row.schedule.id : typeof row?.scheduleId === "string" ? row.scheduleId : null,
    scheduleName: typeof row?.schedule?.name === "string" ? row.schedule.name.trim().slice(0, 180) : null,
    professionalId: typeof row?.professional?.id === "string" ? row.professional.id : null,
    professionalName: typeof row?.professional?.name === "string" ? row.professional.name.trim().slice(0, 180) : null,
    startDate: historyDate(row?.startDate),
    endDate: historyDate(row?.endDate),
    createdAt: historyDate(row?.createdAt),
    updatedAt: historyDate(row?.updatedAt),
    status: typeof row?.status === "string" ? row.status.slice(0, 80) : null,
    services: Array.isArray(row?.expenses) ? row.expenses.map(item => ({
      code: item?.expense?.code == null ? null : String(item.expense.code).replace(/\D/g, "").slice(0, 40),
      type: typeof item?.expense?.type === "string" ? item.expense.type.slice(0, 40) : null,
    })).filter(item => item.code || item.type) : [],
  })).filter(row => /^[a-f0-9]{24,32}$/i.test(row.appointmentId || "") && row.patientId === options.patientId && row.startDate && row.status);
  return { patientId: options.patientId, items, fetchedAt: new Date().toISOString() };
}
async function appointmentAuditRead(client, input) {
  const options = appointmentAuditOptions(input);
  client.assertAuthenticated();
  const data = await client.request(`/v1/appointments/${options.appointmentId}`, { base: "apiX", query: {} });
  if (!data || String(data.id || "") !== options.appointmentId || !Array.isArray(data.events))
    throw Object.assign(new Error("Auditoria do agendamento Stenci inválida."), { status: 502 });
  const events = data.events.map(event => ({
    type: typeof event?.type === "string" ? event.type.slice(0, 80) : "",
    value: typeof event?.value === "string" ? event.value.slice(0, 80) : "",
    at: typeof event?.at === "string" && Number.isFinite(Date.parse(event.at)) ? new Date(event.at).toISOString() : null,
    by: event?.by && typeof event.by.name === "string" ? {
      id: typeof event.by.id === "string" ? event.by.id.slice(0, 100) : null,
      name: event.by.name.trim().slice(0, 160),
    } : null,
  })).filter(event => event.type && event.value && event.at && event.by?.name);
  return { appointmentId: options.appointmentId, events, fetchedAt: new Date().toISOString() };
}
async function billingRead(client, input) {
  const options = billingOptions(input);
  client.assertAuthenticated();
  const statuses = "open,in_billing,closed,in_appeal,finished,canceled";
  let path, query;
  if (options.kind === "schedules") {
    path = "/v1/schedules";
    query = { limit: 0, active: true, type: "elective" };
  }
  if (options.kind === "calendar") {
    path = "/v1/calendar";
    query = {
      type: "elective",
      date: options.date,
      scheduleId: options.scheduleId,
    };
  }
  if (options.kind === "invoices") {
    path = "/v1/billing-invoices";
    query = { limit: 30, offset: options.offset, statuses, hasQuantity: true };
  }
  if (options.kind === "account") {
    path = `/v1/legacy/billing-accounts/${options.id}`;
    query = {};
  }
  const data = await client.request(path, {
    query,
    ...(options.kind !== "invoices" ? { base: "apiX" } : {}),
  });
  let attendance = null;
  if (options.kind === "calendar") {
    attendance = await client.request("/v1/calendar/attendances", {
      base: "apiX",
      query: { date: options.date, scheduleId: options.scheduleId },
    });
    if (!Array.isArray(attendance?.items) || attendance.hasMore)
      throw Object.assign(new Error("Lista de atendimentos Stenci incompleta."), { status: 502 });
  }
  if (options.kind === "account") {
    if (!data || typeof data.id !== "string")
      throw Object.assign(new Error("Conta Stenci inválida."), { status: 502 });
    return {
      id: data.id,
      appointmentId: data.appointmentId,
      invoice: data.invoice
        ? { id: data.invoice.id, code: data.invoice.code }
        : null,
      status: data.status,
      total: data.total,
    };
  }
  if (!Array.isArray(data?.items))
    throw Object.assign(new Error("Lista Stenci inválida."), { status: 502 });
  let items;
  if (options.kind === "schedules")
    items = data.items.map((x) => ({
      id: x.id,
      name: x.name,
      place: x.place ? { id: x.place.id, name: x.place.name } : null,
    }));
  if (options.kind === "calendar") {
    const normalizeAppointment = (x) => ({
        id: x.id,
        patient_id: x.patient.id,
        patient_name: x.patient.name,
        ...(Object.keys(require('../../backend/services/patientDemographics').demographics(x.patient)).length ? {patient_demographics: require('../../backend/services/patientDemographics').demographics(x.patient)} : {}),
        insurance_name: x.insurance?.name,
        insurance_id: x.insurance?.id,
        startDate: x.startDate,
        status: x.status,
        is_fit_in: x.isSlot === true && x.isTemp === true,
        place_id:
          typeof x.placeId === "string" ? x.placeId : x.placeId?.id || null,
        is_physiotherapy:
          /CREFITO/i.test(x.professional?.council?.name || "") ||
          (x.expenses || []).some(
            (e) =>
              /fisioterap/i.test(
                String(e.expense?.name || "")
                  .normalize("NFD")
                  .replace(/[\u0300-\u036f]/g, ""),
              ) && e.expense?.type !== "consultation",
          ),
        // Temporary operational policy explicitly requested on 19/10/2026.
        // This is not the result of querying the clinical record.
        evolution_status:
          x.status === "finished" ? "PENDING_POLICY" : "NOT_APPLICABLE",
        bundle: x.bundle
          ? { current: x.bundle.current, total: x.bundle.total }
          : null,
        expenses: (x.expenses || []).map((e) => ({
          id: e.id,
          name: e.expense?.name,
          code: e.expense?.code,
          quantity: e.quantity,
          type: e.expense?.type,
          accountId: e.billing?.accountId || e.accountId || null,
          billingStatus: e.billing?.status || null,
        })),
      });
    const merged = new Map();
    for (const row of [...data.items, ...attendance.items]) {
      if (!row?.id || !row.patient?.id || typeof row.startDate !== "string" || typeof row.status !== "string") continue;
      const normalized = normalizeAppointment(row), previous = merged.get(String(row.id));
      if (!previous) merged.set(String(row.id), normalized);
      else {
        previous.is_fit_in ||= normalized.is_fit_in;
        if (!previous.bundle && normalized.bundle) previous.bundle = normalized.bundle;
        if (!previous.expenses.length && normalized.expenses.length) previous.expenses = normalized.expenses;
      }
    }
    items = [...merged.values()].sort((a, b) => String(a.startDate).localeCompare(String(b.startDate)) || String(a.id).localeCompare(String(b.id)));
  }
  if (options.kind === "invoices")
    items = data.items.map((x) => ({
      id: x.id,
      code: x.code,
      status: x.status,
      insurance_name: x.insurance?.name,
      quantity: x.quantity,
      total: x.value?.total,
      appealed: x.value?.appealed,
      recovered: x.value?.recovered,
      deliveryDate: x.deliveryDate,
      paymentDate: x.paymentDate,
    }));
  return {
    items,
    hasMore: Boolean(data.hasMore),
    ...(options.kind === "calendar" ? {
      slots: [...new Set(data.items.map(item => typeof item?.startDate === "string" ? item.startDate : null).filter(Boolean))].sort(),
    } : {}),
    fetchedAt: new Date().toISOString(),
    ...options,
  };
}
module.exports = {
  billingOptions,
  billingRead,
  appointmentAuditOptions,
  appointmentAuditRead,
  patientAppointmentHistoryOptions,
  patientAppointmentHistoryRead,
};
