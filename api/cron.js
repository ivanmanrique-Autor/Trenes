import { timingSafeEqual } from 'node:crypto';
import { loadTodaySchedule, datePath, madridEpoch } from './_shared.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).json({ error: 'Método no permitido' });
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    console.error('Cron GTFS: falta CRON_SECRET');
    return res.status(500).json({ error: 'Cron no configurado' });
  }
  const actual = Buffer.from(req.headers.authorization || '');
  const expected = Buffer.from(`Bearer ${secret}`);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected))
    return res.status(401).json({ error: 'No autorizado' });
  if (Date.now() < madridEpoch(datePath().replaceAll('-', ''), '03:00:00') * 1000)
    return res.status(409).json({ error: 'Espera hasta las 03:00 de Barcelona.' });
  try {
    const { schedule, cache } = await loadTodaySchedule({ force: true });
    console.log('Cron GTFS completado', { date: schedule.date, fetchedAt: schedule.fetchedAt, trips: schedule.trips.length, cache });
    return res.status(200).json({ ok: true, date: schedule.date, fetchedAt: schedule.fetchedAt, trips: schedule.trips.length });
  } catch (error) {
    console.error('Cron GTFS fallido', error);
    return res.status(500).json({ ok: false, error: 'No se pudo actualizar el GTFS; consulta los registros de Vercel.' });
  }
}
