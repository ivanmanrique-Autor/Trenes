import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { zipSync, strToU8 } from 'fflate';

const realDate = Date;
let now = realDate.parse('2026-12-05T00:00:00Z');
globalThis.Date = class extends realDate {
  constructor(...args) { super(...(args.length ? args : [now])); }
  static now() { return now; }
};
let reads=0, writes=0, renfe=0;
const db=new Map();
globalThis.mockBlob={
  get: async k => { reads++; return db.has(k) ? {statusCode:200,stream:new Response(db.get(k)).body} : null; },
  put: async (k,v) => {writes++; db.set(k,v);}
};
registerHooks({resolve(spec,ctx,next){if(spec==='@vercel/blob') return {shortCircuit:true,url:'data:text/javascript,export const { get, put } = globalThis.mockBlob;'}; return next(spec,ctx);}});
process.env.BLOB_READ_WRITE_TOKEN='mock';
function gtfs(ymd) {
 const files={
  'routes.txt':'route_id,route_short_name\nr,R4\n',
  'trips.txt':'route_id,service_id,trip_id,trip_short_name\nr,all,t,12345\n',
  'stops.txt':'stop_id,stop_name,stop_lat,stop_lon\n78706,Cerdanyola,41,2\n71801,Sants,41,2\n',
  'calendar.txt':'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nall,1,1,1,1,1,1,1,20261204,20261207\n',
  'stop_times.txt':'trip_id,arrival_time,departure_time,stop_id,stop_sequence\nt,07:22:00,07:23:00,78706,1\nt,07:55:00,07:56:00,71801,2\n'
 };
 return zipSync(Object.fromEntries(Object.entries(files).map(([k,v])=>[k,strToU8(v)])));
}
globalThis.fetch=async (url) => {
 if(String(url).includes('.zip')) {renfe++; return new Response(gtfs());}
 return Response.json({entity:[]});
};
const {loadTodaySchedule}=await import('../api/_shared.js');
const early=await Promise.all(Array.from({length:8},()=>loadTodaySchedule()));
assert.equal(early[0].schedule.date,'2026-12-05');
assert.deepEqual([reads,writes,renfe],[1,1,2], 'one early build, not eight');
now+=4*60e3;
assert.equal((await loadTodaySchedule()).cache,'hit');
assert.deepEqual([reads,writes,renfe],[1,1,2], 'memory prevents Blob reads');
now+=2*60e3;
assert.equal((await loadTodaySchedule()).cache,'hit');
assert.deepEqual([reads,writes,renfe],[2,1,2], 'persistent early snapshot is accepted');
now=realDate.parse('2026-12-05T02:05:00Z');
await loadTodaySchedule({force:true});
assert.deepEqual([reads,writes,renfe],[2,2,4], '03:00 cron refreshes the snapshot');
const schedule=(await loadTodaySchedule()).schedule;
assert.equal(schedule.fetchedAt,'2026-12-05T02:05:00.000Z');
const handler=(await import('../api/departures.js')).default;
const headers={};
const res={setHeader(k,v){headers[k]=v;return this;},status(c){this.code=c;return this;},json(v){this.body=v;return this;}};
await handler({query:{origin:'78706',destination:'71801'}},res);
assert.equal(res.code,200);
assert.equal(headers['Vercel-CDN-Cache-Control'],'public, s-maxage=25');
assert.equal(res.body.serviceDate,'2026-12-05');
assert.equal(res.body.scheduleFetchedAt,schedule.fetchedAt);
now=realDate.parse('2026-12-05T23:00:00Z');
assert.equal((await loadTodaySchedule()).schedule.date,'2026-12-06','does not reuse yesterday');
assert.deepEqual([reads,writes,renfe],[3,3,6]);
console.log('OK: concurrent requests, pre-03:00 reuse, Blob throttling, cron refresh, CDN, change of date');
