import { expect, test, type Locator, type Page } from '@playwright/test';
import { login } from './helpers';

// HTTP response fixtures only: no positions or violations are written anywhere.
const vehicleId = '33333333-3333-4333-8333-333333333333';
const at = (time: string) => `2026-11-10T${time}.000Z`;
const violations = [
  {
    id: 'speeding',
    type: 'speeding',
    startedAt: at('02:00:00'),
    endedAt: at('02:02:00'),
    latitude: 7.07,
    longitude: 125.6,
    insideDavao: true,
    topSpeed: 72.4,
    speedLimit: 60,
    vehicle: {
      id: vehicleId,
      make: 'Toyota',
      model: 'Hiace',
      licensePlate: 'VIO-001'
    },
    tripTicket: {
      id: '44444444-4444-4444-8444-444444444444',
      ticketNo: 2050,
      destination: 'Toril',
      driver: { fullName: 'Fixture Driver' }
    }
  },
  {
    id: 'unlogged',
    type: 'unlogged_movement',
    startedAt: at('01:00:00'),
    endedAt: at('01:00:00'),
    latitude: 7.45,
    longitude: 125.8,
    insideDavao: false,
    topSpeed: 31,
    speedLimit: null,
    vehicle: {
      id: vehicleId,
      make: 'Toyota',
      model: 'Hiace',
      licensePlate: 'VIO-001'
    },
    tripTicket: null
  }
];

// Two minutes of reports, a ten-minute silence, then one more minute.
const route = [
  ['01:58:00', 7.07, 40],
  ['01:59:00', 7.08, 55],
  ['02:00:00', 7.09, 72],
  ['02:10:00', 7.2, 20],
  ['02:11:00', 7.21, 25]
].map(([time, latitude, speed], index) => ({
  id: `00000000-0000-4000-8000-00000000001${index}`,
  vehicleId,
  tripId: null,
  latitude,
  longitude: 125.6,
  speed,
  heading: 0,
  engineStatus: null,
  createdAt: at(time as string),
  fixTime: at(time as string)
}));

async function serve(page: Page) {
  const requests: URL[] = [];
  await page.route('**/api/gps/violations?**', (r) => {
    const url = new URL(r.request().url());
    const type = url.searchParams.get('type');
    const data = violations.filter((v) => !type || v.type === type);
    return r.fulfill({ json: { data, count: data.length } });
  });
  // The linked vehicle has no tracker any more; another vehicle is live.
  await page.route('**/api/gps/latest', (r) =>
    r.fulfill({
      json: {
        data: [
          {
            ...route[0],
            id: 'other-live',
            vehicleId: 'other-vehicle',
            make: 'Isuzu',
            model: 'Crosswind',
            licensePlate: 'AAA-LIVE',
            status: 'available',
            mileage: 1,
            fuelType: 'diesel'
          }
        ],
        count: 1
      }
    })
  );
  await page.route('**/api/tracker-devices?**', (r) =>
    r.fulfill({ json: { data: [], count: 0 } })
  );
  await page.route('**/api/vehicles', (r) =>
    r.fulfill({
      json: {
        data: [
          {
            id: vehicleId,
            make: 'Toyota',
            model: 'Hiace',
            year: 2024,
            vin: 'VIO',
            licensePlate: 'VIO-001',
            capacity: 12,
            fuelType: 'diesel',
            mileage: 1,
            status: 'available',
            images: [],
            branchId: null,
            maintenanceStandardId: null,
            insuranceExpiry: at('00:00:00'),
            registrationExpiry: at('00:00:00'),
            createdAt: at('00:00:00'),
            updatedAt: at('00:00:00')
          }
        ],
        count: 1
      }
    })
  );
  await page.route('**/api/gps/history?**', (r) => {
    requests.push(new URL(r.request().url()));
    return r.fulfill({
      json: {
        data: [...route].reverse(),
        count: route.length,
        nextCursor: null
      }
    });
  });
  return requests;
}

const shownTime = (page: Page, time: string) =>
  page.evaluate((value) => new Date(value).toLocaleString(), at(time));

const seek = (slider: Locator, seconds: number) =>
  slider.fill(String(seconds * 1000));

test('the admin sees each violation, filters them, and opens the route behind one', async ({
  page
}) => {
  const historyRequests = await serve(page);
  await login(page, 'admin');
  // The list is a tab on GPS Map, not a page of its own.
  await expect(page.getByRole('link', { name: 'GPS Violations' })).toHaveCount(
    0
  );
  await page
    .locator('[data-sidebar="menu-button"]')
    .getByText('GPS Map', { exact: true })
    .click();
  await page.getByRole('tab', { name: 'Violations' }).click();
  await expect(page).toHaveURL(/\/gps-map\?view=violations$/);

  const speeding = page
    .getByRole('row')
    .filter({ hasText: 'Over speed limit' });
  await expect(speeding).toContainText('VIO-001');
  await expect(speeding).toContainText('TT-2050');
  await expect(speeding).toContainText('Fixture Driver');
  await expect(speeding).toContainText('72 km/h');
  await expect(speeding).toContainText('Limit 60');
  await expect(speeding).toContainText('Davao City');
  await expect(speeding).toContainText('2 min');
  const unlogged = page.getByRole('row').filter({ hasText: 'No trip ticket' });
  await expect(unlogged).toContainText('Outside Davao City');
  await expect(unlogged).toContainText('One report');

  // Older links to the separate page still land on the list.
  await page.goto('/gps-violations?type=speeding');
  await expect(page).toHaveURL(/\/gps-map\?.*view=violations/);
  expect(new URL(page.url()).searchParams.get('type')).toBe('speeding');
  await expect(speeding).toBeVisible();
  await expect(unlogged).toHaveCount(0);

  await speeding.getByRole('link', { name: /View route/ }).click();
  await expect(page).toHaveURL(/\/gps-map\?/);
  await expect(
    page.getByRole('region', { name: 'Vehicle telemetry' })
  ).toContainText('VIO-001');
  await expect(page.getByText('5 recorded positions')).toBeVisible();
  expect(
    historyRequests.map((url) => url.searchParams.get('vehicleId'))
  ).toEqual(historyRequests.map(() => vehicleId));
  expect(historyRequests[0].searchParams.get('from')).toBe(at('01:55:00'));
  expect(historyRequests[0].searchParams.get('to')).toBe(at('02:07:00'));
});

test('route playback moves along the recorded positions and skips the silence', async ({
  page
}) => {
  await serve(page);
  await login(page, 'admin');
  await page.goto(
    `/gps-map?vehicleId=${vehicleId}&from=${at('01:55:00')}&to=${at('02:15:00')}`
  );
  const playback = page.getByRole('group', { name: 'Route playback' });
  const slider = playback.getByRole('slider', { name: 'Playback position' });
  const time = playback.getByTestId('playback-time');
  const marker = page.locator('.gps-playback-marker');

  await expect(time).toHaveText(await shownTime(page, '01:58:00'));
  await expect(marker).toHaveCount(0);

  // Halfway between two reports: the position moves, the speed is the last one sent.
  await seek(slider, 90);
  await expect(time).toHaveText(await shownTime(page, '01:59:30'));
  await expect(playback).toContainText('55 km/h');
  await expect(marker).toHaveCount(1);
  const before = await marker.getAttribute('d');

  // Three recorded minutes in all. The ten silent ones take no playback time.
  await expect(slider).toHaveAttribute('max', '180000');
  await seek(slider, 150);
  await expect(time).toHaveText(await shownTime(page, '02:10:30'));
  expect(await marker.getAttribute('d')).not.toBe(before);

  await playback.getByRole('button', { name: '120×' }).click();
  await playback.getByRole('button', { name: 'Play' }).click();
  await expect(playback.getByRole('button', { name: 'Play' })).toBeVisible();
  await expect(time).toHaveText(await shownTime(page, '02:11:00'));

  // Playing again from the end starts over.
  await playback.getByRole('button', { name: '5×', exact: true }).click();
  await playback.getByRole('button', { name: 'Play' }).click();
  await playback.getByRole('button', { name: 'Pause' }).click();
  expect(Number(await slider.inputValue())).toBeLessThan(60_000);
});

test('the admin is notified of a violation and lands on that vehicle’s list', async ({
  page
}) => {
  await serve(page);
  const read: unknown[] = [];
  await page.route(
    (url) => url.pathname === '/api/notifications',
    (r) =>
      r.fulfill({
        json: {
          data: [
            {
              id: '55555555-5555-4555-8555-555555555555',
              type: 'gps_violation',
              title: 'VIO-001 went over the speed limit',
              body: '72 km/h where the limit is 60 km/h, in Davao City, on TT-2050. Started Nov 10, 10:00 AM.',
              linkTo: '/gps-map?view=violations&search=VIO-001&type=speeding',
              readAt: null,
              createdAt: new Date().toISOString(),
              currentStatus: null
            }
          ],
          unread: 1
        }
      })
  );
  await page.route('**/api/notifications/mark-read', (r) => {
    read.push(r.request().postDataJSON());
    return r.fulfill({ json: { count: 1, unread: 0 } });
  });
  await login(page, 'admin');
  await page.getByRole('button', { name: 'Notifications, 1 unread' }).click();
  await page.getByText('VIO-001 went over the speed limit').click();

  await expect(page).toHaveURL(/\/gps-map\?/);
  const search = new URL(page.url()).searchParams;
  expect(Object.fromEntries(search)).toEqual({
    view: 'violations',
    search: 'VIO-001',
    type: 'speeding'
  });
  await expect(page.getByRole('tab', { name: 'Violations' })).toHaveAttribute(
    'aria-selected',
    'true'
  );
  await expect(page.getByLabel('Search GPS violations')).toHaveValue('VIO-001');
  await expect(
    page.getByRole('row').filter({ hasText: 'Over speed limit' })
  ).toBeVisible();
  await expect(
    page.getByRole('row').filter({ hasText: 'No trip ticket' })
  ).toHaveCount(0);
  expect(read).toEqual([{ ids: ['55555555-5555-4555-8555-555555555555'] }]);
});

test('nobody but the admin sees the violations list', async ({ page }) => {
  const listed: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/api/gps/violations'))
      listed.push(request.url());
  });
  await serve(page);
  await login(page, 'evp');
  await page.goto('/gps-violations');
  await expect(page).toHaveURL(/\/gps-map/);
  await expect(
    page.getByRole('heading', { name: 'Registered Trackers' })
  ).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Violations' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'GPS Violations' })).toHaveCount(
    0
  );
  expect(listed).toEqual([]);
});
