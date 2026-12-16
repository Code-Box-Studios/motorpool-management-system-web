import type { GpsHistoryQuery, IngestGpsBody } from '@mms/shared';
import * as repo from './repository.js';
import { recordViolations } from './violations.js';

export async function ingest(body: IngestGpsBody) {
  const point = await repo.ingest(body);
  try {
    await recordViolations(point);
  } catch (error) {
    // The position is already saved. A fault here must not make the gateway
    // treat it as undelivered and send it again.
    console.error('[gps] failed to check a position for violations', error);
  }
  return { success: true, gpsId: point.id, vehicleId: point.vehicleId };
}

export async function latest() {
  const rows = await repo.latestPerVehicle();
  return { data: rows, count: rows.length };
}

export async function history(query: GpsHistoryQuery) {
  return repo.history(query);
}
