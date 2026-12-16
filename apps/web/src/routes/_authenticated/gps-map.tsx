import GpsMapPage from '@/components/pages/gps-map';
import { USER_ROLES } from '@/lib/enums';
import { createFileRoute } from '@tanstack/react-router';
import { MapPinned } from 'lucide-react';

interface GpsMapSearch {
  vehicleId?: string;
  from?: string;
  to?: string;
}

const instant = (value: unknown) =>
  typeof value === 'string' && Number.isFinite(Date.parse(value))
    ? value
    : undefined;

export const Route = createFileRoute('/_authenticated/gps-map')({
  validateSearch: (search: Record<string, unknown>): GpsMapSearch => ({
    vehicleId:
      typeof search.vehicleId === 'string' && search.vehicleId
        ? search.vehicleId
        : undefined,
    from: instant(search.from),
    to: instant(search.to)
  }),
  component: GpsMapRoute,
  staticData: {
    title: 'GPS Map',
    icon: MapPinned,
    group: 'Management',
    allowedRoles: [USER_ROLES.admin, USER_ROLES.evp_operations]
  }
});

function GpsMapRoute() {
  const { vehicleId, from, to } = Route.useSearch();
  const linked = vehicleId && from && to ? { vehicleId, from, to } : undefined;
  return (
    <GpsMapPage
      key={linked ? `${vehicleId}:${from}:${to}` : 'live'}
      linked={linked}
    />
  );
}
