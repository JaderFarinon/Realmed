// A session can have several notes. Select only one confirmed binding for reporting.
function joinAppointmentEvolution(db, query) {
  return query.leftJoin('physio_evolutions as e', function () {
    this.on('e.id', '=', db.raw(`(
      SELECT candidate.id FROM physio_evolutions AS candidate
      WHERE candidate.branch_id = a.branch_id AND candidate.appointment_external_id = a.appointment_id
        AND candidate.patient_external_id = a.patient_id AND candidate.service_date = a.service_date
        AND candidate.schedule_external_id = JSON_UNQUOTE(JSON_EXTRACT(a.snapshot, '$.scheduleId'))
      ORDER BY (candidate.state = 'FINISHED' AND candidate.stenci_record_id IS NOT NULL) DESC, candidate.id
      LIMIT 1)`))
  })
}

module.exports = { joinAppointmentEvolution }
