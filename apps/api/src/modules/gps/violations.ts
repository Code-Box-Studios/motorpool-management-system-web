import type {
  GpsData,
  GpsViolation,
  GpsViolationType,
  Prisma
} from '@prisma/client';
import {
  SPEED_LIMITS,
  TRIP_ALLOWANCE_MINUTES,
  manilaDateString,
  type GpsViolationsListQuery
} from '@mms/shared';
import { gpsViolationSearch } from '../../lib/list-search.js';
import { toSkipTake } from '../../lib/pagination.js';
import { prisma } from '../../lib/prisma.js';
import { lockVehicles } from '../../lib/resource-locks.js';
import { toOrderBy } from '../../lib/sorting.js';
import { gpsViolationStarted } from '../notifications/events.js';
import { isInsideDavaoCity } from './davao-city.js';

const MINUTE = 60_000;
const TRIP_ALLOWANCE_MS = TRIP_ALLOWANCE_MINUTES * MINUTE;

// A parked tracker's position wanders and reports a few km/h. Below this the
// vehicle is treated as standing still.
export const MOVING_SPEED_KMH = 10;
// Reports of the same breach this close together are one event, so a stop at a
// traffic light does not split it. The web breaks a route line at the same gap.
export const SAME_EVENT_GAP_MS = 5 * MINUTE;

// A ticket still waiting for approval, declined or cancelled authorises nothing.
const AUTHORISED_TRIPS = ['approved', 'in_progress', 'completed'] as const;

interface TripAt {
  onSchedule: boolean;
  /** The trip date nearest to the moment, when the vehicle had one. */
  tripTicketId: string | null;
}

/**
 * The vehicle's trip at a moment. With the allowance, a 1pm to 5pm trip covers
 * movement from noon to 6pm. Outside that, the movement is put against a trip
 * scheduled for the same Manila day or one still out, so a vehicle that returns
 * after midnight is late for its trip, not moving without one.
 */
async function tripAt(
  tx: Prisma.TransactionClient,
  vehicleId: string,
  at: Date
): Promise<TripAt> {
  const day = manilaDateString(at);
  const dayStart = Date.parse(`${day}T00:00:00+08:00`);
  const dates = await tx.tripDate.findMany({
    where: {
      status: { not: 'cancelled' },
      tripTicket: { vehicleId, status: { in: [...AUTHORISED_TRIPS] } },
      OR: [
        {
          startTs: { lt: new Date(dayStart + 24 * 60 * MINUTE) },
          endTs: { gte: new Date(dayStart) }
        },
        // The allowance can reach across midnight into the day before or after.
        {
          startTs: { lte: new Date(at.getTime() + TRIP_ALLOWANCE_MS) },
          endTs: { gte: new Date(at.getTime() - TRIP_ALLOWANCE_MS) }
        },
        { status: 'in_progress', startTs: { lte: at } }
      ]
    },
    select: { tripTicketId: true, startTs: true, endTs: true }
  });

  let nearest: { tripTicketId: string; distance: number } | null = null;
  for (const date of dates) {
    const distance = Math.max(
      date.startTs.getTime() - at.getTime(),
      at.getTime() - date.endTs.getTime(),
      0
    );
    if (!nearest || distance < nearest.distance)
      nearest = { tripTicketId: date.tripTicketId, distance };
  }
  return {
    onSchedule: nearest !== null && nearest.distance <= TRIP_ALLOWANCE_MS,
    tripTicketId: nearest?.tripTicketId ?? null
  };
}

interface Breach {
  type: GpsViolationType;
  tripTicketId: string | null;
  speedLimit: number | null;
}

/**
 * Check one saved position. Safe to repeat for the same position: an event only
 * ever widens to include it, so a retried delivery changes nothing.
 */
export async function recordViolations(point: GpsData): Promise<void> {
  const { vehicleId, latitude, longitude, speed } = point;
  if (
    vehicleId === null ||
    latitude === null ||
    longitude === null ||
    speed === null ||
    speed < MOVING_SPEED_KMH
  )
    return;

  // Judged by when it was measured. Delayed reports arrive long after.
  const at = point.fixTime ?? point.createdAt;
  const insideDavao = isInsideDavaoCity(latitude, longitude);
  const speedLimit = insideDavao
    ? SPEED_LIMITS.insideDavao
    : SPEED_LIMITS.outsideDavao;

  const started: GpsViolation[] = [];
  await prisma.$transaction(async (tx) => {
    const { onSchedule, tripTicketId } = await tripAt(tx, vehicleId, at);
    const breaches: Breach[] = [];
    if (!onSchedule)
      breaches.push({
        type: tripTicketId ? 'outside_schedule' : 'unlogged_movement',
        tripTicketId,
        speedLimit: null
      });
    if (speed > speedLimit)
      breaches.push({ type: 'speeding', tripTicketId, speedLimit });
    if (breaches.length === 0) return;

    // Two reports processed together must not each open the same event.
    await lockVehicles(tx, [vehicleId]);
    for (const breach of breaches) {
      const open = await tx.gpsViolation.findFirst({
        where: {
          vehicleId,
          ...breach,
          startedAt: { lte: new Date(at.getTime() + SAME_EVENT_GAP_MS) },
          endedAt: { gte: new Date(at.getTime() - SAME_EVENT_GAP_MS) }
        },
        orderBy: { startedAt: 'desc' }
      });
      if (!open) {
        const violation = await tx.gpsViolation.create({
          data: {
            vehicleId,
            ...breach,
            startedAt: at,
            endedAt: at,
            latitude,
            longitude,
            insideDavao,
            topSpeed: speed
          }
        });
        started.push(violation);
        continue;
      }
      await tx.gpsViolation.update({
        where: { id: open.id },
        data: {
          ...(at < open.startedAt
            ? { startedAt: at, latitude, longitude, insideDavao }
            : {}),
          ...(at > open.endedAt ? { endedAt: at } : {}),
          topSpeed: Math.max(open.topSpeed, speed)
        }
      });
    }
  });
  // Only once committed, so an event that was rolled back is never announced.
  for (const violation of started) await gpsViolationStarted(violation);
}

export async function listViolations(query: GpsViolationsListQuery) {
  const filters: Prisma.GpsViolationWhereInput = query.type
    ? { type: query.type }
    : {};
  // Ticket numbers are matched as displayed text, so only a search containing a
  // digit needs them.
  const references =
    query.search && /\d/.test(query.search)
      ? await prisma.tripTicket.findMany({
          where: { gpsViolations: { some: filters } },
          select: { ticketNo: true }
        })
      : [];
  const where: Prisma.GpsViolationWhereInput = {
    AND: [
      filters,
      gpsViolationSearch(
        query.search,
        references.map((row) => row.ticketNo)
      )
    ]
  };
  const orderBy = toOrderBy<Prisma.GpsViolationOrderByWithRelationInput>(
    query.sortBy,
    query.sortOrder,
    {
      startedAt: (order) => ({ startedAt: order }),
      vehicle: (order) => ({ vehicle: { licensePlate: order } }),
      type: (order) => ({ type: order }),
      topSpeed: (order) => ({ topSpeed: order })
    },
    { startedAt: 'desc' }
  );
  const [data, count] = await Promise.all([
    prisma.gpsViolation.findMany({
      where,
      orderBy: [orderBy, { id: 'asc' }],
      ...toSkipTake(query),
      select: {
        id: true,
        type: true,
        startedAt: true,
        endedAt: true,
        latitude: true,
        longitude: true,
        insideDavao: true,
        topSpeed: true,
        speedLimit: true,
        vehicle: {
          select: { id: true, make: true, model: true, licensePlate: true }
        },
        tripTicket: {
          select: {
            id: true,
            ticketNo: true,
            destination: true,
            driver: { select: { fullName: true } }
          }
        }
      }
    }),
    prisma.gpsViolation.count({ where })
  ]);
  return { data, count };
}
