import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import {
  authHeader,
  createTestBranch,
  createTestDriver,
  createTestTicket,
  createTestUser,
  createTestVehicle
} from '../../test/factories.js';
import { truncateAll } from '../../test/db.js';
import { isInsideDavaoCity } from './davao-city.js';

process.env.GPS_DEVICE_API_KEY = 'violation-key';
const app = createApp();

const CITY = { latitude: 7.0731, longitude: 125.6128 }; // San Pedro, Davao City
const TAGUM = { latitude: 7.4478, longitude: 125.8078 };

// Scheduled 08:00-17:00 Manila on 17 August 2026 unless a test says otherwise.
const manila = (time: string, day = '2026-08-17') =>
  new Date(`${day}T${time}:00+08:00`);

let vehicleId: string;
let driverId: string;
let branchId: string;

async function report(
  at: Date,
  speed: number | null,
  place: { latitude: number; longitude: number } = CITY
) {
  const res = await request(app)
    .post('/api/gps/ingest')
    .set('x-device-api-key', 'violation-key')
    .send({ vehicleId, ...place, speed, fixTime: at.toISOString() });
  expect(res.status).toBe(201);
}

async function schedule(
  opts: {
    status?: Parameters<typeof createTestTicket>[0]['status'];
    dateStatus?: 'scheduled' | 'in_progress' | 'completed' | 'cancelled';
    start?: Date;
    end?: Date;
  } = {}
) {
  const ticket = await createTestTicket({
    branchId,
    driverId,
    vehicleId,
    status: opts.status ?? 'approved'
  });
  await prisma.tripDate.create({
    data: {
      tripTicketId: ticket.id,
      startTs: opts.start ?? manila('08:00'),
      endTs: opts.end ?? manila('17:00'),
      status: opts.dateStatus ?? 'scheduled'
    }
  });
  return ticket;
}

const violations = () =>
  prisma.gpsViolation.findMany({ orderBy: [{ startedAt: 'asc' }] });

describe('GPS violations', () => {
  beforeEach(async () => {
    await truncateAll();
    branchId = (await createTestBranch()).id;
    vehicleId = (await createTestVehicle(branchId)).id;
    driverId = (await createTestDriver(branchId)).id;
  });
  afterAll(() => prisma.$disconnect());

  it('knows Davao City from its neighbours', () => {
    expect(isInsideDavaoCity(CITY.latitude, CITY.longitude)).toBe(true);
    expect(isInsideDavaoCity(7.1907, 125.4553)).toBe(true); // Calinan
    expect(isInsideDavaoCity(7.0075, 125.4975)).toBe(true); // Toril
    expect(isInsideDavaoCity(TAGUM.latitude, TAGUM.longitude)).toBe(false);
    expect(isInsideDavaoCity(7.3075, 125.6842)).toBe(false); // Panabo
    expect(isInsideDavaoCity(6.7496, 125.3572)).toBe(false); // Digos
    expect(isInsideDavaoCity(14.5995, 120.9842)).toBe(false); // Manila
  });

  it('flags movement with no trip ticket as one event, not one per report', async () => {
    await report(manila('09:00'), 30);
    await report(manila('09:01'), 45);
    await report(manila('09:05'), 20);
    expect(await violations()).toMatchObject([
      {
        type: 'unlogged_movement',
        tripTicketId: null,
        startedAt: manila('09:00'),
        endedAt: manila('09:05'),
        topSpeed: 45,
        insideDavao: true
      }
    ]);
  });

  it('opens a new event after a stop longer than five minutes', async () => {
    await report(manila('09:00'), 30);
    await report(manila('09:06'), 30);
    expect(await violations()).toHaveLength(2);
  });

  it('ignores a parked tracker that drifts, and reports with no speed', async () => {
    await report(manila('09:00'), 0);
    await report(manila('09:01'), 9.9);
    await report(manila('09:02'), null);
    expect(await violations()).toHaveLength(0);
  });

  it('allows the scheduled time of the trip ticket plus one hour either side', async () => {
    const day = '2025-12-07';
    const ticket = await schedule({
      start: manila('13:00', day),
      end: manila('17:00', day)
    });
    for (const time of ['12:00', '13:00', '15:00', '17:00', '18:00'])
      await report(manila(time, day), 40);
    expect(await violations()).toHaveLength(0);

    for (const time of ['09:00', '11:59', '18:01', '21:00'])
      await report(manila(time, day), 40);
    expect(await violations()).toMatchObject(
      ['09:00', '11:59', '18:01', '21:00'].map((time) => ({
        type: 'outside_schedule',
        tripTicketId: ticket.id,
        startedAt: manila(time, day)
      }))
    );

    // The day after, this ticket says nothing about the vehicle.
    await report(manila('15:00', '2025-12-08'), 40);
    expect((await violations()).at(-1)).toMatchObject({
      type: 'unlogged_movement',
      tripTicketId: null
    });
  });

  it('applies the one hour across midnight', async () => {
    await schedule({
      start: manila('00:30', '2026-08-18'),
      end: manila('23:30', '2026-08-18')
    });
    await report(manila('23:30', '2026-08-17'), 40);
    await report(manila('00:30', '2026-08-19'), 40);
    expect(await violations()).toHaveLength(0);

    // Beyond the hour, on a day the ticket does not cover.
    await report(manila('23:29', '2026-08-17'), 40);
    await report(manila('00:31', '2026-08-19'), 40);
    expect(await violations()).toMatchObject([
      { type: 'unlogged_movement', tripTicketId: null },
      { type: 'unlogged_movement', tripTicketId: null }
    ]);
  });

  it('treats a return after midnight as late for its trip while it is still out', async () => {
    const ticket = await schedule({
      status: 'in_progress',
      dateStatus: 'in_progress'
    });
    await report(manila('00:30', '2026-08-18'), 40);
    expect(await violations()).toMatchObject([
      { type: 'outside_schedule', tripTicketId: ticket.id }
    ]);
  });

  it.each([
    ['pending_admin_approval', 'scheduled'],
    ['pending_fuel_allocation_approval', 'scheduled'],
    ['disapproved', 'scheduled'],
    ['cancelled', 'cancelled'],
    ['approved', 'cancelled']
  ] as const)(
    'counts a %s ticket with a %s date as no ticket',
    async (status, dateStatus) => {
      await schedule({ status, dateStatus });
      await report(manila('09:00'), 40);
      expect(await violations()).toMatchObject([{ type: 'unlogged_movement' }]);
    }
  );

  it('does not let another vehicle’s trip excuse this one', async () => {
    const other = await createTestVehicle(branchId, {
      vin: 'OTHER',
      licensePlate: 'OTH-1'
    });
    const ticket = await schedule();
    await prisma.tripTicket.update({
      where: { id: ticket.id },
      data: { vehicleId: other.id }
    });
    await report(manila('09:00'), 40);
    expect(await violations()).toMatchObject([{ type: 'unlogged_movement' }]);
  });

  it('applies 60 km/h in Davao City and 80 km/h outside it', async () => {
    const ticket = await schedule();
    await report(manila('09:00'), 60);
    await report(manila('10:00'), 61);
    await report(manila('11:00'), 80, TAGUM);
    await report(manila('12:00'), 81, TAGUM);
    expect(await violations()).toMatchObject([
      {
        type: 'speeding',
        speedLimit: 60,
        insideDavao: true,
        topSpeed: 61,
        startedAt: manila('10:00'),
        tripTicketId: ticket.id
      },
      {
        type: 'speeding',
        speedLimit: 80,
        insideDavao: false,
        topSpeed: 81,
        startedAt: manila('12:00')
      }
    ]);
  });

  it('records speeding and a missing ticket as two separate violations', async () => {
    await report(manila('09:00'), 95);
    expect((await violations()).map((v) => v.type).sort()).toEqual([
      'speeding',
      'unlogged_movement'
    ]);
  });

  it('widens an event backwards when a delayed report arrives late', async () => {
    await report(manila('09:04'), 30);
    await report(manila('09:01'), 50, { latitude: 7.08, longitude: 125.61 });
    expect(await violations()).toMatchObject([
      {
        startedAt: manila('09:01'),
        endedAt: manila('09:04'),
        topSpeed: 50,
        latitude: 7.08
      }
    ]);
  });

  it('opens one event when reports arrive at the same time', async () => {
    await Promise.all(
      [0, 1, 2, 3].map((minute) => report(manila(`09:0${minute}`), 30))
    );
    expect(await violations()).toMatchObject([
      { startedAt: manila('09:00'), endedAt: manila('09:03') }
    ]);
  });

  it('tells every admin once when a violation starts, not on each report', async () => {
    const { user: admin } = await createTestUser({ email: 'a1@test.local' });
    const { user: other } = await createTestUser({ email: 'a2@test.local' });
    await createTestUser({ role: 'evp_operations', email: 'evp@test.local' });
    const ticket = await schedule({
      start: manila('13:00'),
      end: manila('17:00')
    });
    const { licensePlate: plate } = await prisma.vehicle.findUniqueOrThrow({
      where: { id: vehicleId }
    });
    const trip = `TT-${ticket.ticketNo}`;

    await report(manila('09:00'), 30);
    await report(manila('09:02'), 45);
    await report(manila('15:00'), 95, TAGUM);
    await report(manila('15:01'), 110, TAGUM);
    await report(manila('09:00', '2026-08-18'), 30);

    const sent = await prisma.notification.findMany({
      orderBy: [{ createdAt: 'asc' }, { title: 'asc' }]
    });
    expect(new Set(sent.map((row) => row.userId))).toEqual(
      new Set([admin.id, other.id])
    );
    const link = (type: string) =>
      `/gps-map?view=violations&search=${encodeURIComponent(plate)}&type=${type}`;
    expect(
      sent
        .filter((row) => row.userId === admin.id)
        .map(({ type, title, body, linkTo }) => ({ type, title, body, linkTo }))
    ).toEqual([
      {
        type: 'gps_violation',
        title: `${plate} moved outside the schedule of ${trip}`,
        body: 'Started Aug 17, 9:00 AM, in Davao City.',
        linkTo: link('outside_schedule')
      },
      {
        type: 'gps_violation',
        title: `${plate} went over the speed limit`,
        body: `95 km/h where the limit is 80 km/h, outside Davao City, on ${trip}. Started Aug 17, 3:00 PM.`,
        linkTo: link('speeding')
      },
      {
        type: 'gps_violation',
        title: `${plate} moved without a trip ticket`,
        body: 'Started Aug 18, 9:00 AM, in Davao City.',
        linkTo: link('unlogged_movement')
      }
    ]);
  });

  it('keeps the position when the violation check fails', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const original = prisma.$transaction;
    let calls = 0;
    prisma.$transaction = ((...args: Parameters<typeof original>) => {
      calls += 1;
      if (calls === 2) throw new Error('Injected violation failure');
      return original.apply(prisma, args);
    }) as typeof original;
    try {
      await report(manila('09:00'), 40);
    } finally {
      prisma.$transaction = original;
    }
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
    expect(await prisma.gpsData.count()).toBe(1);
    expect(await violations()).toHaveLength(0);
  });

  it('lists violations for the admin only, newest first, searchable and filterable', async () => {
    const ticket = await schedule();
    await report(manila('06:00'), 40);
    await report(manila('09:00'), 70);

    for (const role of [
      'evp_operations',
      'driver',
      'security_guard'
    ] as const) {
      const { user } = await createTestUser({ email: `${role}@t.local`, role });
      const denied = await request(app)
        .get('/api/gps/violations')
        .set('Authorization', authHeader(user.id, user.email, role));
      expect(denied.status).toBe(403);
    }
    expect((await request(app).get('/api/gps/violations')).status).toBe(401);

    const { user } = await createTestUser();
    const list = async (query = {}) => {
      const res = await request(app)
        .get('/api/gps/violations')
        .query(query)
        .set('Authorization', authHeader(user.id, user.email, 'admin'));
      expect(res.status).toBe(200);
      return res.body as {
        data: { type: string; tripTicket: object; vehicle: object }[];
        count: number;
      };
    };
    const all = await list();
    expect(all.count).toBe(2);
    expect(all.data.map((v) => v.type)).toEqual([
      'speeding',
      'outside_schedule'
    ]);
    expect(all.data[0]).toMatchObject({
      vehicle: { licensePlate: 'GRD-0001' },
      tripTicket: {
        ticketNo: ticket.ticketNo,
        driver: { fullName: 'Guard Driver' }
      }
    });
    expect((await list({ type: 'speeding' })).count).toBe(1);
    expect((await list({ search: 'speed limit' })).count).toBe(1);
    expect((await list({ search: `TT-${ticket.ticketNo}` })).count).toBe(2);
    expect((await list({ search: 'guard driver' })).count).toBe(2);
    expect((await list({ search: 'nothing-here' })).count).toBe(0);
    const paged = await list({
      page: 2,
      limit: 1,
      sortBy: 'topSpeed',
      sortOrder: 'asc'
    });
    expect(paged).toMatchObject({ count: 2, data: [{ type: 'speeding' }] });
  });
});
