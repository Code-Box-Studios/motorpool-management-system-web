import ListToolbar from '@/components/shared/list-toolbar';
import TableFilters, {
  type TableFilterDefinition
} from '@/components/shared/table-filters';
import { JOB_ORDER_STATUS, REPAIR_DONE_TYPE } from '@/lib/enums';
import ListSearchInput from '@/components/shared/list-search-input';
import { useJobOrders, useAllJobOrders } from '@/lib/query/job-orders';
import { useNavigate } from '@tanstack/react-router';
import { Button } from '@/components/ui/button';
import StatusBadge from '@/components/shared/status-badge';
import { formatRef } from '@/lib/utils/reference';
import { statusEventColor, resolveStatus } from '@/lib/status';
import { Card, CardContent } from '@/components/ui/card';
import PageHeader from '@/components/shared/page-header';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog';
import AddJobOrder from './add-job-order/form';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { TableSkeleton } from '@/components/shared/skeleton/table-skeleton';
import TablePagination from '@/components/shared/table-pagination';
import SortableTableHead from '@/components/shared/sortable-table-head';
import { useListControls } from '@/hooks/use-list-controls';
import { useListView } from '@/hooks/use-list-view';
import EmptyState from '@/components/shared/empty-state';
import { NoteJobOrderModal } from './job-order-inner/note-job-order-modal';
import { ApproveJobOrderModal } from './job-order-inner/approve-job-order-modal';
import { CompleteRepairModal } from './job-order-inner/complete-repair-modal';
import { mechanicNames } from '@/lib/job-order-summary';
import { useAllDrivers } from '@/lib/query/drivers';
import { useAllVehicles } from '@/lib/query/vehicles';
import {
  useNoteJobOrder,
  useApproveJobOrder,
  useCompleteRepair
} from '@/lib/mutation/job-orders';
import type { NoteJobOrderData } from './job-order-inner/note-job-order-modal';
import type { CompleteRepairData } from './job-order-inner/complete-repair-modal';
import { useUserRole } from '@/hooks/use-user-role';
import { useAuth } from '@/hooks/use-auth';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import timeGridPlugin from '@fullcalendar/timegrid';
import interactionPlugin from '@fullcalendar/interaction';
import type { EventClickArg } from '@fullcalendar/core';
import type { DateClickArg } from '@fullcalendar/interaction';
import { useMemo, useState } from 'react';

// shadcn paints the ACTIVE tab with --background — a canvas beige that sits
// *lighter* than the --muted track behind the inactive one, so on a white card
// the segmented control read inverted, the unselected view looking selected.
// Emphasis follows the shared primary color used by the primary button and the
// active sidebar item.
const ACTIVE_TAB =
  'data-[state=active]:bg-primary data-[state=active]:text-primary-foreground dark:data-[state=active]:bg-primary dark:data-[state=active]:text-primary-foreground dark:data-[state=active]:border-primary';

const EmDash = () => <span className="text-muted-foreground">—</span>;

// Job orders carry a timestamp, not just a day. Stacking the time under the date
// keeps that precision without paying for a column wide enough to hold both on
// one line.
const DateTimeCell = ({ value }: { value: string | null | undefined }) => {
  if (!value) return <EmDash />;
  const at = new Date(value);
  return (
    <span className="flex flex-col leading-tight">
      <span>{at.toLocaleDateString()}</span>
      <span className="text-muted-foreground text-xs">
        {at.toLocaleTimeString()}
      </span>
    </span>
  );
};

const FILTER_KEYS = ['status', 'repairDone'] as const;
const FILTER_DEFINITIONS: TableFilterDefinition[] = [
  {
    key: 'status',
    label: 'Status',
    options: Object.values(JOB_ORDER_STATUS).map((value) => ({
      value,
      label: resolveStatus(value).label
    }))
  },
  {
    key: 'repairDone',
    label: 'Repair type',
    options: Object.values(REPAIR_DONE_TYPE).map((value) => ({
      value,
      label: resolveStatus(value).label
    }))
  }
];

const JobOrdersPage = () => {
  const { user } = useAuth();
  const { data: userRole } = useUserRole();
  const { data: drivers } = useAllDrivers();
  // The embedded vehicle summary on a job order carries make/model/plate but not
  // the odometer, and complete-repair has to record a reading against it.
  const { data: vehicles } = useAllVehicles();
  const noteJobOrder = useNoteJobOrder();
  const approveJobOrder = useApproveJobOrder();
  const completeRepair = useCompleteRepair();
  const navigate = useNavigate();
  const [createOpen, setCreateOpen] = useState(false);
  const [createDate, setCreateDate] = useState<string>();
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
  const { view, setView } = useListView(['table', 'calendar'], 'table');
  const limit = 10;

  const isAdmin = userRole?.roles?.name === 'admin';
  const isEVP = userRole?.roles?.name === 'evp_operations';

  const shouldFilter = user?.id && !isAdmin && !isEVP;

  const { data, isLoading } = useJobOrders(
    page,
    limit,
    shouldFilter ? user?.id : undefined,
    shouldFilter ? 'driver' : undefined,
    sort ?? undefined,
    search,
    filters
  );
  const totalPages = Math.ceil((data?.count || 0) / limit);

  const { data: calendarData, isLoading: isCalendarLoading } = useAllJobOrders(
    shouldFilter ? user?.id : undefined,
    shouldFilter ? 'driver' : undefined,
    search,
    filters
  );

  const calendarEvents = useMemo(() => {
    if (!calendarData) return [];
    // The target date once an admin has set one; before that, the date the
    // order was raised for, so work booked into a later month shows there.
    return calendarData
      .filter((order) => order.target_date || order.incident_date)
      .map((order) => {
        const when = new Date(
          (order.target_date || order.incident_date) as string
        );
        return {
          id: order.id,
          title: `${order.vehicles?.make ?? ''} ${order.vehicles?.model ?? ''} — ${resolveStatus(order.status ?? '').label}`,
          start: when.toISOString(),
          allDay: true,
          backgroundColor: statusEventColor(order.status || 'pending'),
          borderColor: statusEventColor(order.status || 'pending'),
          extendedProps: {
            vehicle: order.vehicles,
            status: order.status,
            repair_done: order.repair_done
          }
        };
      });
  }, [calendarData]);

  const handleEventClick = (clickInfo: EventClickArg) => {
    navigate({ to: `/job-order/${clickInfo.event.id}` });
  };

  // Raising a repair is a dialog, not a page: a form you fill and dismiss, not a
  // place you navigate to and have to find your way back from.
  // Opens the create form on the clicked day, so work can be booked into a
  // later month straight from the calendar. Month-view clicks carry no time.
  const handleDateClick = (arg: DateClickArg) => {
    setCreateDate(
      arg.allDay ? `${arg.dateStr}T08:00` : arg.dateStr.slice(0, 16)
    );
    setCreateOpen(true);
  };

  const openBlankCreate = () => {
    setCreateDate(undefined);
    setCreateOpen(true);
  };

  const openOrder = (orderId: string) => {
    navigate({ to: `/job-order/${orderId}` });
  };

  const getDriverName = (driverId: string | null) => {
    if (!driverId) return 'Not assigned';
    const driver = drivers?.find((d) => d.id === driverId);
    return driver?.full_name || 'Unknown';
  };

  const handleNoteJobOrder = async (
    orderId: string,
    data: NoteJobOrderData
  ) => {
    await noteJobOrder.mutateAsync({ id: orderId, ...data });
  };

  const handleApproveJobOrder = (orderId: string) => {
    approveJobOrder.mutateAsync({ id: orderId }).catch((error) => {
      console.error('Error approving job order:', error);
    });
  };

  const handleCompleteRepair = async (
    orderId: string,
    data: CompleteRepairData
  ) => {
    await completeRepair.mutateAsync({
      id: orderId,
      repairDone: data.repairDone,
      completedMileage: Number(data.completedMileage),
      maintenanceType: data.maintenanceType || null,
      serviceLocation: data.serviceLocation || null,
      remarks: data.remarks || undefined,
      actualDateOfRelease: data.actualDateOfRelease || undefined
    });
  };

  return (
    <div>
      <PageHeader
        title="Job Orders"
        description="Repairs raised against the fleet, and who is working on them."
        action={<Button onClick={openBlankCreate}>Create Job Order</Button>}
      />

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Create Job Order</DialogTitle>
            <DialogDescription>
              Raise a repair against a vehicle. An admin assigns the mechanics
              and the parts.
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            {/* Remounted per open, so a dismissed half-filled request is not
                still sitting there next time. */}
            {createOpen && (
              <AddJobOrder
                initialIncidentDate={createDate}
                onDone={() => setCreateOpen(false)}
              />
            )}
          </DialogBody>
        </DialogContent>
      </Dialog>
      <Card>
        <CardContent>
          {/* Table first: it answers "what needs doing". The calendar is for planning. */}
          <Tabs value={view} onValueChange={setView} className="w-full gap-0">
            <ListToolbar
              viewControl={
                <TabsList className="grid w-[220px] max-w-full grid-cols-2">
                  <TabsTrigger value="table" className={ACTIVE_TAB}>
                    Table
                  </TabsTrigger>
                  <TabsTrigger value="calendar" className={ACTIVE_TAB}>
                    Calendar
                  </TabsTrigger>
                </TabsList>
              }
              searchControl={
                <ListSearchInput
                  value={search}
                  onChange={setSearch}
                  label="Search job orders"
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
            <TabsContent value="calendar" className="mt-0">
              {isCalendarLoading ? (
                <div className="text-muted-foreground py-12 text-center text-sm">
                  Loading calendar...
                </div>
              ) : (
                <FullCalendar
                  plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]}
                  initialView="dayGridMonth"
                  headerToolbar={{
                    left: 'prev,next today',
                    center: 'title',
                    right: 'dayGridMonth,timeGridWeek,timeGridDay'
                  }}
                  events={calendarEvents}
                  eventClick={handleEventClick}
                  dateClick={handleDateClick}
                  height="auto"
                  editable={false}
                  selectable={true}
                />
              )}
            </TabsContent>
            <TabsContent value="table" className="mt-0">
              {isLoading ? (
                <TableSkeleton
                  columns={[
                    { label: 'Ref', width: 'w-14' },
                    { label: 'Status', width: 'w-28' },
                    { label: 'Vehicle', width: 'w-44' },
                    { label: 'Incident Date', width: 'w-24' },
                    { label: 'Assigned Mechanics', width: 'w-32' },
                    { label: 'Target Date', width: 'w-24' },
                    { label: 'Repair Type', width: 'w-20' },
                    { label: 'Actions', width: 'w-40' }
                  ]}
                />
              ) : !data?.count ? (
                /* Keyed on count, not the current page's rows, so a mid page
                   left empty by a stale `page` never masquerades as "no job
                   orders at all". */
                <EmptyState
                  message="No job orders yet."
                  search={search}
                  onClearSearch={() => setSearch('')}
                  hasFilters={hasFilters}
                  onClearFilters={clearFilters}
                />
              ) : (
                <>
                  {/* Size columns from their content so desktop widths can fit
                      every field. Non-wrapping cells retain readable minimums and
                      the table's own container handles scrolling on small screens. */}
                  <Table>
                    <TableHeader>
                      <TableRow>
                        {/* sortKey values come from the API's
                            JOB_ORDER_SORT_COLUMNS allowlist. */}
                        <SortableTableHead
                          label="Ref"
                          sortKey="orderNo"
                          sort={sort}
                          onSort={handleSort}
                        />
                        <SortableTableHead
                          label="Status"
                          sortKey="status"
                          sort={sort}
                          onSort={handleSort}
                        />
                        <SortableTableHead
                          label="Vehicle"
                          sortKey="vehicle"
                          sort={sort}
                          onSort={handleSort}
                        />
                        <SortableTableHead
                          label="Incident Date"
                          sortKey="incidentDate"
                          sort={sort}
                          onSort={handleSort}
                        />
                        <SortableTableHead
                          label="Assigned Mechanics"
                          sortKey="assignedMechanic"
                          sort={sort}
                          onSort={handleSort}
                        />
                        <SortableTableHead
                          label="Target Date"
                          sortKey="targetDate"
                          sort={sort}
                          onSort={handleSort}
                        />
                        <SortableTableHead
                          label="Repair Type"
                          sortKey="repairDone"
                          sort={sort}
                          onSort={handleSort}
                        />
                        {/* Pinned: the row's transition ("Note Job Order",
                            "Mark as Repaired") is the point of the row, and it sat
                            past the scroll edge where it had to be hunted for.
                            From md up only — a phone's scroll port inside the card
                            is ~280px, so pinning 180px of it would leave a slit to
                            read the other seven columns through. Below md the
                            column just scrolls into view with the rest of the row. */}
                        <TableHead className="md:bg-card md:border-border text-right md:sticky md:right-0 md:z-10 md:border-l">
                          Actions
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.data.map((order) => (
                        <TableRow
                          key={order.id}
                          className="group cursor-pointer"
                          onClick={() => openOrder(order.id)}
                        >
                          <TableCell className="text-ink-soft font-mono text-sm whitespace-nowrap">
                            {formatRef('JO', order.order_no)}
                          </TableCell>
                          <TableCell>
                            <StatusBadge status={order.status || 'pending'} />
                          </TableCell>
                          <TableCell>
                            {order.vehicles ? (
                              <span className="flex flex-col leading-tight">
                                <span>
                                  {order.vehicles.make} {order.vehicles.model}
                                </span>
                                <span className="text-muted-foreground font-mono text-xs">
                                  {order.vehicles.license_plate}
                                </span>
                              </span>
                            ) : (
                              <EmDash />
                            )}
                          </TableCell>
                          <TableCell>
                            <DateTimeCell value={order.incident_date} />
                          </TableCell>
                          <TableCell className="min-w-40 whitespace-normal">
                            {mechanicNames(order) ||
                              getDriverName(order.assigned_mechanic)}
                          </TableCell>
                          <TableCell>
                            <DateTimeCell value={order.target_date} />
                          </TableCell>
                          <TableCell>
                            {order.repair_done ? (
                              order.repair_done.charAt(0).toUpperCase() +
                              order.repair_done.slice(1)
                            ) : (
                              <EmDash />
                            )}
                          </TableCell>
                          {/* The transition modals below are the real approval
                              controls; a click on one must not also open the record.
                              Same md gate as the Actions header, so the pin turns on
                              and off for both at once and the column stays aligned. */}
                          <TableCell
                            className="md:bg-card md:border-border md:sticky md:right-0 md:z-10 md:border-l md:group-hover:bg-[color-mix(in_srgb,var(--muted)_50%,var(--card))] dark:md:group-hover:bg-[color-mix(in_srgb,var(--foreground)_10%,var(--card))]"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="flex items-center justify-end gap-2">
                              {isAdmin && order.status === 'pending' && (
                                <NoteJobOrderModal
                                  drivers={drivers}
                                  onSubmit={(data) =>
                                    handleNoteJobOrder(order.id, data)
                                  }
                                  isLoading={noteJobOrder.isPending}
                                  currentSparePartsUsed={
                                    Array.isArray(order.spare_parts_used)
                                      ? order.spare_parts_used
                                      : []
                                  }
                                />
                              )}
                              {isEVP &&
                                order.status === 'assigned_mechanic' && (
                                  <ApproveJobOrderModal
                                    onSubmit={() =>
                                      handleApproveJobOrder(order.id)
                                    }
                                    isLoading={approveJobOrder.isPending}
                                  />
                                )}
                              {isAdmin && order.status === 'ongoing_repair' && (
                                <CompleteRepairModal
                                  currentMaintenanceType={
                                    order.maintenance_type
                                  }
                                  currentServiceLocation={
                                    order.service_location
                                  }
                                  onSubmit={(data) =>
                                    handleCompleteRepair(order.id, data)
                                  }
                                  isLoading={completeRepair.isPending}
                                  currentMileage={
                                    vehicles?.find(
                                      (v) => v.id === order.vehicle_id
                                    )?.mileage ?? 0
                                  }
                                />
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  <TablePagination
                    page={page}
                    totalPages={totalPages}
                    onPageChange={setPage}
                  />
                </>
              )}
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>
    </div>
  );
};

export default JobOrdersPage;
