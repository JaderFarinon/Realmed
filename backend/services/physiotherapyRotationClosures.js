const { TYPES } = require('./whatsappHolidayAudience');
const { parseJson } = require('./whatsappAutomation');
const { mergeClosedPeriods } = require('./physiotherapyRotation');

async function loadClosures(db, branchId, agendas, startDate, lock = false) {
  if (!branchId) return [];
  const places = [...new Set(agendas.map(agenda => String(agenda.place_id)))];
  if (!places.length) return [];
  const query = db('whatsapp_events').where({ branch_id: branchId, active: 1, status: 'ACTIVE' })
    .whereNull('deleted_at').whereIn('type', [...TYPES]).where('end_date', '>=', startDate)
    .select('place_ids', db.raw("DATE_FORMAT(start_date,'%Y-%m-%d') AS startDate"),
      db.raw("DATE_FORMAT(end_date,'%Y-%m-%d') AS endDate"));
  if (lock) query.forShare();
  const events = await query;
  return mergeClosedPeriods(events.filter(event => {
    const affected = parseJson(event.place_ids);
    return Array.isArray(affected) && places.every(place => affected.includes(place));
  }));
}

module.exports = { loadClosures };
