const {
  normalize,
  mergeClosedPeriods,
  matrixSchedules,
  addDays,
  localStart,
  observedBlocks,
  matchingSessions,
} = require("../../backend/services/physiotherapyRotation");
const maxCalendarReads = 1200;
const nextStartHorizonDays = 90;
function rotationOptions(input = {}) {
  if (input.kind === "options") return { kind: "options" };
  if (input.kind !== "availability")
    throw Object.assign(new Error("Consulta de rodízio inválida."), {
      status: 422,
    });
  const closedPeriods = mergeClosedPeriods(input.closedPeriods);
  const request = normalize(input.request, closedPeriods);
  const scheduleIds = Array.isArray(input.scheduleIds)
    ? [...new Set(input.scheduleIds)]
    : [];
  if (
    !scheduleIds.length ||
    scheduleIds.length > 40 ||
    scheduleIds.some((id) => !/^[a-f0-9]{24,32}$/i.test(id))
  )
    throw Object.assign(new Error("Selecione até 40 agendas válidas."), {
      status: 422,
    });
  return { kind: "availability", request, scheduleIds, ...(closedPeriods.length ? { closedPeriods } : {}), ...(input.findNextStart === true ? { findNextStart: true } : {}) };
}
async function rotationRead(client, input) {
  const options = rotationOptions(input);
  client.assertAuthenticated();
  const listed = await client.request("/v1/schedules", {
    base: "apiX",
    query: { limit: 0, active: true, type: "elective" },
  });
  if (!Array.isArray(listed?.items) || listed.hasMore)
    throw Object.assign(new Error("Lista de agendas incompleta."), {
      status: 502,
    });
  const schedules = matrixSchedules(listed.items).map((s) => ({
    id: s.id,
    name: s.name,
    place: { id: s.place.id, name: s.place.name },
  }));
  if (options.kind === "options") {
    const professionals = [];
    let offset = 0;
    while (true) {
      const data = await client.request("/v1/professionals", {
        query: { limit: 100, offset, active: true },
      });
      if (!Array.isArray(data?.items))
        throw Object.assign(new Error("Lista de profissionais inválida."), {
          status: 502,
        });
      professionals.push(
        ...data.items
          .map((x) => require("./StenciMapper").professional(x))
          .filter(
            (p) =>
              p?.active &&
              p.councils.some(
                (c) =>
                  c.name?.toUpperCase() === "CREFITO" && c.record && c.state,
              ),
          ),
      );
      if (!data.hasMore) break;
      offset += 100;
      if (offset >= 1000 || !data.items.length)
        throw Object.assign(new Error("Lista de profissionais incompleta."), {
          status: 502,
        });
    }
    return { schedules, professionals };
  }
  const allowed = new Set(schedules.map((s) => s.id));
  if (options.scheduleIds.some((id) => !allowed.has(id)))
    throw Object.assign(
      new Error("Agenda fora da Realmed Matriz, de avaliação ou inativa."),
      { status: 422 },
    );
  const { request, scheduleIds } = options;
  const snapshots = {};
  const tasksFor = sessions => scheduleIds.flatMap(scheduleId => sessions
    .filter(({ date }) => !Object.hasOwn(snapshots, `${scheduleId}:${date}`))
    .map(({ date }) => ({ scheduleId, date })));
  const tasks = tasksFor(request.sessions);
  if (tasks.length > maxCalendarReads)
    throw Object.assign(
      new Error(
        "A consulta excede 1.200 agendas/datas. Reduza o número de agendas participantes.",
      ),
      { status: 422 },
    );
  await readCalendar(client, tasks, snapshots);
  const originalSnapshots = { ...snapshots };
  let nextStartDate = null, checkedThrough = null;
  const blocksFor = observedBlocks(snapshots);
  const fits = (series, readBlocks = blocksFor) => scheduleIds.some(scheduleId => matchingSessions(series, scheduleId, readBlocks));
  if (options.findNextStart && !fits(request)) {
    const first = request.sessions[0].date;
    const { date: today, minute: nowMinute } = localStart(new Date().toISOString());
    const futureBlocks = (scheduleId, date) => {
      const day = blocksFor(scheduleId, date);
      return date === today ? day.filter(block => block.base > nowMinute) : day;
    };
    const lastStart = addDays(first > today ? first : today, nextStartHorizonDays);
    checkedThrough = first;
    let reads = tasks.length;
    let date = addDays(first, 1);
    if (date < today) date = today;
    while (date <= lastStart) {
      const series = normalize({ ...request, startDate: date }, options.closedPeriods);
      const start = series.sessions[0].date;
      if (start > lastStart) break;
      const pending = tasksFor(series.sessions);
      if (reads + pending.length > maxCalendarReads ||
          Date.now() + (Number(client.config?.timeoutMs) || 10000) >= client.deadlineAt) break;
      await readCalendar(client, pending, snapshots);
      reads += pending.length;
      checkedThrough = start;
      if (fits(series, futureBlocks)) {
        nextStartDate = start;
        break;
      }
      date = addDays(start, 1);
    }
  }
  return { snapshots: originalSnapshots, nextStartDate, checkedThrough, fetchedAt: new Date().toISOString() };
}

async function readCalendar(client, tasks, snapshots) {
  for (let i = 0; i < tasks.length; i += 4) {
    const batch = await Promise.allSettled(
      tasks.slice(i, i + 4).map(async (task) => {
        const data = await client.request("/v1/calendar", {
          base: "apiX",
          query: { type: "elective", ...task },
        });
        if (!Array.isArray(data?.items) || data.hasMore)
          throw Object.assign(
            new Error("Agenda incompleta; nenhuma indicação foi confirmada."),
            { status: 502 },
          );
        snapshots[`${task.scheduleId}:${task.date}`] = data.items.map((x) => ({
          startDate: x.startDate,
          status:
            x.status === "available" && !x.patient?.id
              ? "available"
              : "occupied",
        }));
      }),
    );
    const failed = batch.find((x) => x.status === "rejected");
    if (failed) throw failed.reason;
  }
}
module.exports = { rotationOptions, rotationRead };
