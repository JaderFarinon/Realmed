// Evidence only. Never replays HAR requests, reads credentials or prints patient fields.
const fs = require('node:fs'), crypto = require('node:crypto'), assert = require('node:assert/strict')
const file = process.argv[2]
if (!file) throw Error('Informe o caminho do HAR de replicação.')
const bytes = fs.readFileSync(file), entries = JSON.parse(bytes).log.entries
const parse = value => { try { return JSON.parse(value) } catch { return null } }
const posts = entries.filter(e => e.request.method === 'POST' && new URL(e.request.url).pathname === '/v1/multiple-appointments')
assert.equal(posts.length, 3)
const bundleId = parse(posts[0].response.content.text).bundleId
for (const entry of posts) {
 const body = parse(entry.request.postData.text), response = parse(entry.response.content.text)
 assert.equal(entry.response.status, 200); assert.equal(response.status, 'OK'); assert.equal(response.bundleId, bundleId)
 assert.equal(body.appointmentId, bundleId); assert.equal(body.addCurrentAppointment, true); assert.equal(body.defaultExpense, null)
 assert.equal(body.items.length, 1); assert.equal(body.items[0].slot, false)
 assert.deepEqual(Object.keys(body.items[0]).sort(), ['startDate','endDate','scheduleId','professionalId','specialty','slot'].sort())
}
const snapshots = entries.filter(e => new URL(e.request.url).pathname === '/v1/calendar').map(e => parse(e.response.content?.text)).filter(x => Array.isArray(x?.items)).map(x => x.items.filter(row => row.bundleId === bundleId)).filter(x => x.length)
const before = snapshots[0], after = snapshots.at(-1)
assert.equal(before.length, 10); assert.equal(after.length, 13)
assert.ok([...before, ...after].every(row => Array.isArray(row.expenses) && row.expenses.length === 0))
assert.ok(after.every(row => row.bundle.total === 13))
assert.deepEqual(after.map(row => row.bundle.current).sort((a,b)=>a-b), Array.from({length:13},(_,i)=>i+1))
assert.ok(before.every(row => after.some(item => item.id === row.id && item.startDate === row.startDate)))
assert.equal(after.filter(row => ['missed','patient_canceled','rescheduled'].includes(row.status)).length, 3)
assert.equal(after.filter(row => ['scheduled','confirmed','finished'].includes(row.status)).length, 10)
console.log(JSON.stringify({sha256:crypto.createHash('sha256').update(bytes).digest('hex'),nativeReplicationRequests:3,initialTotal:10,finalTotal:13,nonPerformed:3,performedOrPlanned:10,originalsPreserved:true,replicationWithExpensesCovered:false}))
