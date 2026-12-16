import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { authHeader, createTestUser } from '../../test/factories.js';
import { truncateAll } from '../../test/db.js';

const app = createApp();
let header: string;

const createTool = async (fields: Record<string, string> = {}) => {
  const req = request(app).post('/api/tools').set('Authorization', header);
  for (const [k, v] of Object.entries({ name: 'Jack', ...fields }))
    req.field(k, v);
  return req;
};

const patch = async (id: string, fields: Record<string, string>) => {
  const req = request(app)
    .patch(`/api/tools/${id}`)
    .set('Authorization', header);
  for (const [k, v] of Object.entries(fields)) req.field(k, v);
  return req;
};

const borrowsFor = (toolId: string) =>
  prisma.toolBorrow.findMany({
    where: { toolId },
    orderBy: { createdAt: 'asc' }
  });

const createDriver = () =>
  prisma.driver.create({
    data: { email: 'w@test.local', fullName: 'Wheel Man', status: 'active' }
  });

describe('students borrowing tools', () => {
  beforeEach(async () => {
    await truncateAll();
    const { user } = await createTestUser();
    header = authHeader(user.id, user.email, 'admin');
  });
  afterAll(() => prisma.$disconnect());

  it('signs a tool out to a typed student name and keeps it in the history after return', async () => {
    const id = (await createTool()).body.id as string;
    const out = await patch(id, {
      status: 'borrowed',
      borrowedByStudent: '  Ana   Cruz ',
      borrowedDate: '2026-12-01',
      estimatedReturnDate: '2026-12-05'
    });
    expect(out.status).toBe(200);
    expect(out.body).toMatchObject({
      borrowedById: null,
      borrowedByStudent: 'Ana Cruz'
    });

    const back = await patch(id, {
      status: 'available',
      borrowedById: '',
      borrowedByStudent: ''
    });
    expect(back.body).toMatchObject({
      borrowedById: null,
      borrowedByStudent: null,
      borrowedDate: null
    });
    const [borrow, ...rest] = await borrowsFor(id);
    expect(rest).toHaveLength(0);
    expect(borrow).toMatchObject({ borrowerId: null, studentName: 'Ana Cruz' });
    expect(borrow!.returnedAt).not.toBeNull();
  });

  it('opens the history when a tool is created already out with a student', async () => {
    const id = (await createTool({ borrowedByStudent: 'Ana Cruz' })).body.id;
    expect(await borrowsFor(id)).toMatchObject([
      { studentName: 'Ana Cruz', returnedAt: null }
    ]);
  });

  it('hands a tool from a driver to a student and back, one open borrow at a time', async () => {
    const driver = await createDriver();
    const id = (await createTool({ borrowedById: driver.id })).body.id;

    const toStudent = await patch(id, { borrowedByStudent: 'Ana Cruz' });
    expect(toStudent.body).toMatchObject({
      borrowedById: null,
      borrowedByStudent: 'Ana Cruz'
    });
    const toDriver = await patch(id, { borrowedById: driver.id });
    expect(toDriver.body).toMatchObject({
      borrowedById: driver.id,
      borrowedByStudent: null
    });

    const borrows = await borrowsFor(id);
    expect(borrows.map((b) => b.studentName ?? b.borrowerId)).toEqual([
      driver.id,
      'Ana Cruz',
      driver.id
    ]);
    expect(borrows.map((b) => b.returnedAt === null)).toEqual([
      false,
      false,
      true
    ]);
  });

  it('treats a change of letter case as a correction, another name as a handoff', async () => {
    const id = (await createTool({ borrowedByStudent: 'ana cruz' })).body.id;
    await patch(id, { borrowedByStudent: 'Ana Cruz' });
    expect(await borrowsFor(id)).toMatchObject([{ studentName: 'Ana Cruz' }]);

    await patch(id, { borrowedByStudent: 'Ben Reyes' });
    expect((await borrowsFor(id)).map((b) => b.studentName)).toEqual([
      'Ana Cruz',
      'Ben Reyes'
    ]);
  });

  it('leaves the loan open when an unrelated field is edited', async () => {
    const id = (await createTool({ borrowedByStudent: 'Ana Cruz' })).body.id;
    const res = await patch(id, { name: 'Trolley jack' });
    expect(res.body.borrowedByStudent).toBe('Ana Cruz');
    expect(await borrowsFor(id)).toMatchObject([{ returnedAt: null }]);
  });

  it('refuses a driver and a student at once', async () => {
    const driver = await createDriver();
    const both = { borrowedById: driver.id, borrowedByStudent: 'Ana Cruz' };
    expect((await createTool(both)).status).toBe(400);
    const id = (await createTool()).body.id;
    const res = await patch(id, both);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('MULTIPLE_BORROWERS');
    expect(await borrowsFor(id)).toHaveLength(0);
  });

  it('counts student loans in the stats and finds and sorts by student name', async () => {
    const driver = await createDriver();
    await createTool({ name: 'Wrench', borrowedByStudent: 'Ana Cruz' });
    await createTool({ name: 'Jack', borrowedById: driver.id });
    await createTool({ name: 'Pump' });

    const get = (path: string, query = {}) =>
      request(app).get(path).query(query).set('Authorization', header);
    expect((await get('/api/tools/stats')).body.toolsOut).toBe(2);
    const found = await get('/api/tools', { search: 'cruz' });
    expect(found.body.data.map((t: { name: string }) => t.name)).toEqual([
      'Wrench'
    ]);
    const sorted = await get('/api/tools', {
      sortBy: 'borrowedBy',
      sortOrder: 'asc'
    });
    expect(sorted.body.data.map((t: { name: string }) => t.name)).toEqual([
      'Jack',
      'Wrench',
      'Pump'
    ]);
  });
});
