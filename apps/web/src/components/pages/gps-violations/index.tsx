import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import {
  GPS_VIOLATION_LABELS,
  GPS_VIOLATION_TYPE,
  SPEED_LIMITS,
  TRIP_ALLOWANCE_MINUTES,
  type GpsViolationRow,
  type GpsViolationTypeValue
} from '@mms/shared';
import EmptyState from '@/components/shared/empty-state';
import ListSearchInput from '@/components/shared/list-search-input';
import ListToolbar from '@/components/shared/list-toolbar';
import PageHeader from '@/components/shared/page-header';
import { TableSkeleton } from '@/components/shared/skeleton/table-skeleton';
import SortableTableHead from '@/components/shared/sortable-table-head';
import TableFilters, {
  type TableFilterDefinition
} from '@/components/shared/table-filters';
import TablePagination from '@/components/shared/table-pagination';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table';
import { useListControls } from '@/hooks/use-list-controls';
import { useGpsViolations } from '@/lib/query/gps';
import type { StatusTone } from '@/lib/status';
import { formatRef } from '@/lib/utils/reference';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

// sortKey values come from the API's GPS_VIOLATION_SORT_COLUMNS allowlist.
const COLUMNS: { label: string; width: string; sortKey?: string }[] = [
  { label: 'Started', width: 'w-40', sortKey: 'startedAt' },
  { label: 'Violation', width: 'w-40', sortKey: 'type' },
  { label: 'Vehicle', width: 'w-40', sortKey: 'vehicle' },
  { label: 'Trip & driver', width: 'w-40' },
  { label: 'Top speed', width: 'w-28', sortKey: 'topSpeed' },
  { label: 'Started in', width: 'w-32' },
  { label: 'Lasted', width: 'w-24' },
  { label: 'Route', width: 'w-24' }
];

const TONES: Record<GpsViolationTypeValue, StatusTone> = {
  unlogged_movement: 'stop',
  speeding: 'stop',
  outside_schedule: 'wait'
};

const FILTER_KEYS = ['type'] as const;
const FILTER_DEFINITIONS: TableFilterDefinition[] = [
  {
    key: 'type',
    label: 'Violation',
    options: Object.values(GPS_VIOLATION_TYPE).map((value) => ({
      value,
      label: GPS_VIOLATION_LABELS[value]
    }))
  }
];

function lasted(violation: GpsViolationRow): string {
  const ms = Date.parse(violation.endedAt) - Date.parse(violation.startedAt);
  if (ms <= 0) return 'One report';
  if (ms < MINUTE) return `${Math.round(ms / 1000)} s`;
  const minutes = Math.round(ms / MINUTE);
  return minutes < 60
    ? `${minutes} min`
    : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

// The breach with five minutes either side, inside Route history's 24 hours.
function routePeriod(violation: GpsViolationRow) {
  const from = Date.parse(violation.startedAt) - 5 * MINUTE;
  const to = Math.min(Date.parse(violation.endedAt) + 5 * MINUTE, from + DAY);
  return {
    vehicleId: violation.vehicle.id,
    from: new Date(from).toISOString(),
    to: new Date(to).toISOString()
  };
}

/** The violations list, shown on GPS Map under its Violations tab. */
export default function GpsViolationsPage({ tabs }: { tabs?: ReactNode }) {
  const {
    page,
    sort,
    setPage,
    handleSort,
    search,
    setSearch,
    filters,
    setFilter,
    clearFilters,
    hasFilters
  } = useListControls(FILTER_KEYS);
  const limit = 10;
  const { data, isLoading, error } = useGpsViolations(
    page,
    limit,
    sort ?? undefined,
    search,
    filters
  );
  const violations = data?.data ?? [];

  return (
    <div className="space-y-5">
      <PageHeader
        title="GPS Map"
        description={`Found automatically in GPS reports: movement with no approved trip ticket, movement outside the trip ticket’s schedule, and speed above ${SPEED_LIMITS.insideDavao} km/h in Davao City or ${SPEED_LIMITS.outsideDavao} km/h elsewhere. Vehicles have a ${TRIP_ALLOWANCE_MINUTES}-minute allowance before the trip starts and after it ends, which is not flagged.`}
      />
      {tabs}
      <Card>
        <CardContent>
          <ListToolbar
            searchControl={
              <ListSearchInput
                value={search}
                onChange={setSearch}
                label="Search GPS violations"
              />
            }
            filterControl={
              <TableFilters
                filters={FILTER_DEFINITIONS}
                values={filters}
                onChange={setFilter}
                onClear={clearFilters}
              />
            }
          />
          {isLoading ? (
            <TableSkeleton rows={5} columns={COLUMNS} />
          ) : error && !data ? (
            <div role="alert" className="text-destructive p-8 text-center">
              Error loading violations: {error.message}
            </div>
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    {COLUMNS.map((c) =>
                      c.sortKey ? (
                        <SortableTableHead
                          key={c.label}
                          label={c.label}
                          sortKey={c.sortKey}
                          sort={sort}
                          onSort={handleSort}
                        />
                      ) : (
                        <TableHead key={c.label}>{c.label}</TableHead>
                      )
                    )}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {violations.length > 0 ? (
                    violations.map((violation) => {
                      const { vehicle, tripTicket } = violation;
                      return (
                        <TableRow key={violation.id}>
                          <TableCell className="text-sm">
                            {new Date(violation.startedAt).toLocaleString()}
                          </TableCell>
                          <TableCell>
                            <Badge variant={TONES[violation.type]}>
                              {GPS_VIOLATION_LABELS[violation.type]}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <Link
                              to="/vehicles/$vehicleId"
                              params={{ vehicleId: vehicle.id }}
                              className="text-sm font-medium hover:underline"
                            >
                              {vehicle.licensePlate}
                            </Link>
                            <p className="text-muted-foreground text-xs">
                              {vehicle.make} {vehicle.model}
                            </p>
                          </TableCell>
                          <TableCell>
                            {tripTicket ? (
                              <>
                                <Link
                                  to="/trip-tickets/$id"
                                  params={{ id: tripTicket.id }}
                                  className="text-sm font-medium hover:underline"
                                >
                                  {formatRef('TT', tripTicket.ticketNo)}
                                </Link>
                                <p className="text-muted-foreground text-xs">
                                  {tripTicket.driver.fullName}
                                </p>
                              </>
                            ) : (
                              <span className="text-muted-foreground text-sm">
                                None
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="text-sm tabular-nums">
                            {Math.round(violation.topSpeed)} km/h
                            {violation.speedLimit !== null && (
                              <p className="text-muted-foreground text-xs">
                                Limit {violation.speedLimit}
                              </p>
                            )}
                          </TableCell>
                          <TableCell className="text-sm">
                            {violation.insideDavao
                              ? 'Davao City'
                              : 'Outside Davao City'}
                          </TableCell>
                          <TableCell className="text-sm tabular-nums">
                            {lasted(violation)}
                          </TableCell>
                          <TableCell>
                            <Link
                              to="/gps-map"
                              search={routePeriod(violation)}
                              aria-label={`View route of ${vehicle.licensePlate} at ${new Date(violation.startedAt).toLocaleString()}`}
                              className="text-sm font-medium hover:underline"
                            >
                              View route
                            </Link>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  ) : (
                    <TableRow>
                      <TableCell
                        colSpan={COLUMNS.length}
                        className="text-muted-foreground py-8 text-center"
                      >
                        <EmptyState
                          message="No violations found."
                          search={search}
                          onClearSearch={() => setSearch('')}
                          hasFilters={hasFilters}
                          onClearFilters={clearFilters}
                        />
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
              <TablePagination
                page={page}
                totalPages={Math.ceil((data?.count ?? 0) / limit)}
                onPageChange={setPage}
              />
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
