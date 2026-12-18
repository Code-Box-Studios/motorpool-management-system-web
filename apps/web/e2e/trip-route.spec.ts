import { randomUUID } from 'node:crypto';
import {
  expect,
  test,
  type APIRequestContext,
  type Page
} from '@playwright/test';
import {
  apiGet,
  apiLogin,
  CREDENTIALS,
  listData,
  login,
  type Role
} from './helpers';

// HTTP response fixtures only: no ticket, gate scan or position is written.
const HOUR = 3600_000;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

const tripDate = (overrides: Record<string, unknown>) => ({
  id: randomUUID(),
  status: 'completed',
  startMileage: null,
  endMileage: null,
  preTripGuardId: null,
  preTripCheckedById: null,
  preTripCheckedAt: null,
  postTripGuardId: null,
  postTripCheckedById: null,
  postTripCheckedAt: null,
  cancellationReason: null,
  ...overrides
});

async function openTicket(
  page: Page,
  request: APIRequestContext,
  role: Role,
  overrides: Record<string, unknown>
) {
  const admin = await apiLogin(request, CREDENTIALS.admin);
  const viewer = await apiLogin(request, CREDENTIALS[role]);
  const [original] = listData(
    await apiGet(request, '/api/trip-tickets', admin.token)
  );
  const ticket = {
    ...original,
    id: randomUUID(),
    requestedById: viewer.user.id,
    ...overrides
  };
  await page.route(`**/api/trip-tickets/${ticket.id}`, (route) =>
    route.fulfill({ json: ticket })
  );
  await login(page, role);
  await page.goto(`/trip-tickets/${ticket.id}`);
  await expect(
    page.getByRole('columnheader', { name: 'Odometer Out', exact: true })
  ).toBeVisible();
  return ticket as unknown as { id: string; vehicleId: string };
}

const routeLinks = (page: Page) =>
  page.getByRole('link', { name: /^View route/ });

const period = async (page: Page, index: number) => {
  const href = await routeLinks(page).nth(index).getAttribute('href');
  const search = new URL(href!, 'http://localhost').searchParams;
  return { from: search.get('from')!, to: search.get('to')! };
};

test('each outing that went out opens its own recorded route', async ({
  page,
  request
}) => {
  // Left early and came back late: the gate times win over the schedule.
  const scanned = tripDate({
    startTs: ago(5 * DAY),
    endTs: ago(5 * DAY - 4 * HOUR),
    preTripCheckedAt: ago(5 * DAY + HOUR / 2),
    postTripCheckedAt: ago(5 * DAY - 5 * HOUR)
  });
  const unscanned = tripDate({
    status: 'scheduled',
    startTs: ago(3 * DAY),
    endTs: ago(3 * DAY - 4 * HOUR)
  });
  const out = tripDate({
    status: 'in_progress',
    startTs: ago(3 * HOUR),
    endTs: ago(HOUR),
    preTripCheckedAt: ago(2 * HOUR)
  });
  const requests: URL[] = [];
  await page.route('**/api/gps/history?**', (route) => {
    requests.push(new URL(route.request().url()));
    return route.fulfill({ json: { data: [], count: 0, nextCursor: null } });
  });
  const ticket = await openTicket(page, request, 'admin', {
    status: 'in_progress',
    dates: [
      scanned,
      unscanned,
      out,
      tripDate({
        status: 'cancelled',
        startTs: ago(2 * DAY),
        endTs: ago(2 * DAY - HOUR)
      }),
      tripDate({
        status: 'scheduled',
        startTs: ago(-2 * DAY),
        endTs: ago(-2 * DAY - HOUR)
      })
    ]
  });

  // Nothing to replay for a cancelled date or one that has not come yet.
  await expect(routeLinks(page)).toHaveCount(3);
  expect(await period(page, 1)).toEqual({
    from: unscanned.startTs,
    to: unscanned.endTs
  });
  // Still out, past its scheduled end: up to now.
  const current = await period(page, 2);
  expect(current.from).toBe(out.preTripCheckedAt);
  expect(Math.abs(Date.parse(current.to) - Date.now())).toBeLessThan(60_000);

  await routeLinks(page).first().click();
  await expect(page).toHaveURL(/\/gps-map\?/);
  await expect(page.getByText('No GPS reports in this period')).toBeVisible();
  expect(Object.fromEntries(requests[0].searchParams)).toMatchObject({
    vehicleId: ticket.vehicleId,
    from: scanned.preTripCheckedAt,
    to: scanned.postTripCheckedAt
  });
});

test('a trip longer than a day opens on its first 24 hours', async ({
  page,
  request
}) => {
  const long = tripDate({ startTs: ago(6 * DAY), endTs: ago(3 * DAY) });
  await openTicket(page, request, 'evp', {
    status: 'completed',
    dates: [long]
  });
  const { from, to } = await period(page, 0);
  expect(from).toBe(long.startTs);
  expect(Date.parse(to) - Date.parse(from)).toBe(DAY);
});

test('a ticket that was never approved offers no route', async ({
  page,
  request
}) => {
  await openTicket(page, request, 'admin', {
    status: 'pending_admin_approval',
    dates: [
      tripDate({
        status: 'scheduled',
        startTs: ago(DAY),
        endTs: ago(DAY - HOUR)
      })
    ]
  });
  await expect(routeLinks(page)).toHaveCount(0);
});

test('a requester, who cannot open GPS Map, is not offered the route', async ({
  page,
  request
}) => {
  await openTicket(page, request, 'requester', {
    status: 'completed',
    dates: [tripDate({ startTs: ago(DAY), endTs: ago(DAY - HOUR) })]
  });
  await expect(routeLinks(page)).toHaveCount(0);
});
