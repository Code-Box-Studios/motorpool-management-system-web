import GpsMapPage from '@/components/pages/gps-map';
import GpsViewTabs from '@/components/pages/gps-map/view-tabs';
import GpsViolationsPage from '@/components/pages/gps-violations';
import { useUserRole } from '@/hooks/use-user-role';
import { USER_ROLES } from '@/lib/enums';
import { createFileRoute } from '@tanstack/react-router';
import { MapPinned } from 'lucide-react';

interface GpsMapSearch {
  vehicleId?: string;
  from?: string;
  to?: string;
  /** The admin's violations list instead of the map. */
  view?: 'violations';
}

const instant = (value: unknown) =>
  typeof value === 'string' && Number.isFinite(Date.parse(value))
    ? value
    : undefined;

export const Route = createFileRoute('/_authenticated/gps-map')({
  // The violations list keeps its search, filter, page and sort in the URL too,
  // so the other parameters pass through.
  validateSearch: (
    search: Record<string, unknown>
  ): GpsMapSearch & Record<string, unknown> => ({
    ...search,
    view: search.view === 'violations' ? 'violations' : undefined,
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
  const { vehicleId, from, to, view } = Route.useSearch();
  // Violations are the admin's alone. The EVP sees the map without the tabs.
  const isAdmin = useUserRole().data?.roles?.name === USER_ROLES.admin;
  if (isAdmin && view === 'violations')
    return <GpsViolationsPage tabs={<GpsViewTabs view="violations" />} />;
  const linked = vehicleId && from && to ? { vehicleId, from, to } : undefined;
  return (
    <GpsMapPage
      key={linked ? `${vehicleId}:${from}:${to}` : 'live'}
      linked={linked}
      tabs={isAdmin ? <GpsViewTabs view="map" /> : undefined}
    />
  );
}
