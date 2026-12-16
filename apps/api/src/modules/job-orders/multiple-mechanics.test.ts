import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import {
  authHeader,
  createTestBranch,
  createTestUser,
  createTestVehicle
} from '../../test/factories.js';
import { truncateAll } from '../../test/db.js';

const app = createApp();

async function mechanicWithLogin(
  branchId: string,
  fullName: string,
  email: string
) {
  const { user } = await createTestUser({ email, role: 'driver' });
  const driver = await prisma.driver.create({
    data: { email, fullName, status: 'active', branchId, userId: user.id }
  });
  return {
    driver,
    user,
    header: authHeader(user.id, user.email, 'driver')
  };
}

async function scaffold() {
  const branch = await createTestBranch();
  const vehicle = await createTestVehicle(branch.id);
  const { user: admin } = await createTestUser();
  const first = await mechanicWithLogin(branch.id, 'Zeny Uno', 'm1@test.local');
  const second = await mechanicWithLogin(branch.id, 'Abe Dos', 'm2@test.local');
  const outsider = await mechanicWithLogin(
    branch.id,
    'Otto Tres',
    'm3@test.local'
  );
  const order = await prisma.jobOrder.create({
    data: { vehicleId: vehicle.id, branchId: branch.id, status: 'pending' }
  });
  return {
    first,
    second,
    outsider,
    order,
    adminHeader: authHeader(admin.id, admin.email, 'admin')
  };
}

type Scaffold = Awaited<ReturnType<typeof scaffold>>;

const note = (s: Scaffold, body: object) =>
  request(app)
    .post(`/api/job-orders/${s.order.id}/note`)
    .set('Authorization', s.adminHeader)
    .send(body);

const names = (body: { mechanics: { driver: { fullName: string } }[] }) =>
  body.mechanics.map((m) => m.driver.fullName);

describe('several mechanics on one job order', () => {
  beforeEach(truncateAll);
  afterAll(() => prisma.$disconnect());

  it('stores every mechanic in the picked order and collapses duplicates', async () => {
    const s = await scaffold();
    const res = await note(s, {
      assignedMechanicIds: [
        s.first.driver.id,
        s.second.driver.id,
        s.first.driver.id
      ]
    });
    expect(res.status).toBe(200);
    expect(names(res.body)).toEqual(['Zeny Uno', 'Abe Dos']);
    expect(res.body.assignedMechanicId).toBe(s.first.driver.id);
  });

  it('refuses a note with no mechanic and leaves the order pending', async () => {
    const s = await scaffold();
    for (const body of [{}, { assignedMechanicIds: [] }]) {
      expect((await note(s, body)).status).toBe(400);
    }
    expect(
      await prisma.jobOrder.findUniqueOrThrow({ where: { id: s.order.id } })
    ).toMatchObject({ status: 'pending', assignedMechanicId: null });
  });

  it('still accepts the single-mechanic body an older page sends', async () => {
    const s = await scaffold();
    const res = await note(s, { assignedMechanicId: s.second.driver.id });
    expect(res.status).toBe(200);
    expect(names(res.body)).toEqual(['Abe Dos']);
  });

  it('shows the order to each assigned mechanic and to nobody else', async () => {
    const s = await scaffold();
    await note(s, {
      assignedMechanicIds: [s.first.driver.id, s.second.driver.id]
    });
    for (const [person, status, count] of [
      [s.first, 200, 1],
      [s.second, 200, 1],
      [s.outsider, 404, 0]
    ] as const) {
      const one = await request(app)
        .get(`/api/job-orders/${s.order.id}`)
        .set('Authorization', person.header);
      expect(one.status).toBe(status);
      const list = await request(app)
        .get('/api/job-orders')
        .set('Authorization', person.header);
      expect(list.body.count).toBe(count);
    }
  });

  it('notifies every mechanic at assignment, approval and completion', async () => {
    const s = await scaffold();
    await note(s, {
      assignedMechanicIds: [s.first.driver.id, s.second.driver.id]
    });
    await request(app)
      .post(`/api/job-orders/${s.order.id}/approve`)
      .set('Authorization', s.adminHeader)
      .expect(200);
    await request(app)
      .post(`/api/job-orders/${s.order.id}/complete-repair`)
      .set('Authorization', s.adminHeader)
      .send({ repairDone: 'simple', completedMileage: 1200 })
      .expect(200);

    for (const person of [s.first, s.second]) {
      const types = await prisma.notification.findMany({
        where: { userId: person.user.id },
        orderBy: { createdAt: 'asc' },
        select: { type: true }
      });
      expect(types.map((n) => n.type)).toEqual([
        'job_order_awaiting_action',
        'job_order_approved',
        'job_order_completed'
      ]);
    }
    expect(
      await prisma.notification.count({ where: { userId: s.outsider.user.id } })
    ).toBe(0);
  });

  it('finds the order by its second mechanic and lists both in the report', async () => {
    const s = await scaffold();
    await note(s, {
      assignedMechanicIds: [s.first.driver.id, s.second.driver.id]
    });
    const search = await request(app)
      .get('/api/job-orders')
      .query({ search: 'Abe Dos' })
      .set('Authorization', s.adminHeader);
    expect(search.body.count).toBe(1);

    const report = await request(app)
      .get('/api/reports')
      .query({ type: 'job_orders' })
      .set('Authorization', s.adminHeader);
    expect(report.status).toBe(200);
    expect(report.body.rows[0].mechanic).toBe('Zeny Uno, Abe Dos');
  });
});
