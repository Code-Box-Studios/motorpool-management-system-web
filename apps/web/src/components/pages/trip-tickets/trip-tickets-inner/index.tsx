import { RecordError } from '@/components/shared/record-error';
import {
  Fragment,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode
} from 'react';
import { Controller } from 'react-hook-form';
import { useNavigate, useParams } from '@tanstack/react-router';
import QRCode from 'react-qr-code';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select';
import { Loading } from '@/components/ui/loader';
import { ConfirmationModal } from '@/components/shared/confirmation-modal';
import {
  RecordHeader,
  DetailSection,
  DetailGrid,
  DetailItem
} from '@/components/shared/detail-view';
import { BorrowedBadge } from '@/components/shared/borrowed-badge';
import { GuidePicker } from '@/components/pages/trip-tickets/guide-picker';
import { isBorrowed } from '@/lib/borrowed';
import { resolveStatus } from '@/lib/status';
import {
  FormLayout,
  FormSection,
  FormRow,
  FormActions
} from '@/components/shared/form-section';
import {
  useTripTicketUpdateForm,
  type UpdateTripTicketFormData
} from './actions';
import { FuelAllocationDialog, ReasonDialog } from '../transition-dialogs';
import { TripDatesSection } from './dates-section';
import { OutingEditor } from './outing-editor';
import { ParticipantsList } from './participants-list';
import {
  ParticipantEntryToggle,
  StudentCountField
} from '../participant-entry';
import { TripProgress } from './trip-progress';
import { useGuideOptions, useTripTicket } from '@/lib/query/trip-tickets';
import {
  useApproveTripTicket,
  useCancelTripTicket,
  useDisapproveTripTicket,
  useReassignGuides,
  useUpdateTripTicket
} from '@/lib/mutation/trip-tickets';
import { useAllDrivers } from '@/lib/query/drivers';
import { useAllVehicles } from '@/lib/query/vehicles';
import { useBranches, useBranchesForDisplay } from '@/lib/query/shared';
import {
  useDepartmentOffices,
  useDepartmentOfficesForDisplay,
  useOfficeHeads
} from '@/lib/query/offices';
import { useAdmins, useAllUsers } from '@/lib/query/user-management';
import { useAuth } from '@/hooks/use-auth';
import { useUserRole } from '@/hooks/use-user-role';
import { useBreadcrumbLabel } from '@/hooks/use-breadcrumb';
import { formatRef } from '@/lib/utils/reference';
import { FUEL_TYPE, TRIP_TICKET_STATUS, USER_ROLES } from '@/lib/enums';

// Preserve date-only values and render trip instants in the fleet's timezone.
const dateOf = (value: string | null | undefined) => {
  if (!value) return undefined;
  const date = new Date(
    /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00+08:00` : value
  );
  return Number.isNaN(date.getTime())
    ? undefined
    : date.toLocaleDateString(undefined, {
        timeZone: 'Asia/Manila',
        day: 'numeric',
        month: 'short',
        year: 'numeric'
      });
};

const dateTimeOf = (value: string | null | undefined) => {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? undefined
    : date.toLocaleString(undefined, {
        timeZone: 'Asia/Manila',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
};

// datetime-local has no timezone. Display the fleet's Manila wall clock;
// changed inputs use the same +08:00 offset as new outing bookings.
const manilaDateTime = (value: string | null | undefined) => {
  if (!value) return '';
  const date = new Date(value);
  return new Date(date.getTime() + 8 * 60 * 60_000).toISOString().slice(0, 16);
};

const sentenceCase = (value: string | null | undefined) =>
  value
    ? value.charAt(0).toUpperCase() + value.slice(1).toLowerCase()
    : undefined;

const TripTicketsInner = () => {
  const { id } = useParams({ from: '/_authenticated/trip-tickets/$id' });
  const tripTicketId = id;

  const {
    data: tripTicket,
    isLoading: recordLoading,
    error: recordError,
    refetch
  } = useTripTicket(tripTicketId);
  // Unpaginated: this ticket's vehicle/driver may sit past any page, and the
  // pickers have to be able to offer every one of them.
  const { data: drivers, isPending: driversLoading } = useAllDrivers();
  const { data: vehicles, isPending: vehiclesLoading } = useAllVehicles();
  // Two branch lists, deliberately. The picker below must offer only ACTIVE
  // branches; the read-only Branch field has to name whatever branch this
  // ticket was filed under, archived or not — a closed branch must not blank
  // the field on a historical ticket. Same split for the office name, which
  // this page only ever displays.
  const { data: branches, isPending: branchesLoading } = useBranches();
  const { data: allBranches, isPending: allBranchesLoading } =
    useBranchesForDisplay();
  const { data: offices } = useDepartmentOfficesForDisplay();
  const { data: activeOffices = [] } = useDepartmentOffices();
  const { data: officeHeads = [] } = useOfficeHeads();
  const { data: admins } = useAdmins();
  const { data: allUsers } = useAllUsers();
  const { data: guideOptions = [], isLoading: guidesLoading } =
    useGuideOptions();
  const { user } = useAuth();
  const { data: userRole } = useUserRole();
  const updateTripTicket = useUpdateTripTicket();
  const approveTripTicket = useApproveTripTicket();
  const disapproveTripTicket = useDisapproveTripTicket();
  const cancelTripTicket = useCancelTripTicket();
  const reassignGuides = useReassignGuides();
  const navigate = useNavigate();
  const [isEditing, setIsEditing] = useState(false);
  const [editConflict, setEditConflict] = useState(false);
  const editSource = useRef<typeof tripTicket>(undefined);
  const [participants, setParticipants] = useState<string[]>(['']);
  const [showConfirm, setShowConfirm] = useState(false);
  const [pendingData, setPendingData] =
    useState<UpdateTripTicketFormData | null>(null);
  const [approveOpen, setApproveOpen] = useState(false);
  const [disapproveOpen, setDisapproveOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  // The reassign control: `reassignOpen` swaps the Guides item's badges for
  // the picker rows, seeded from the ticket's current guides when opened;
  // `showReassignConfirm` gates the actual write behind the same
  // ConfirmationModal every other transition on this page uses.
  const [reassignOpen, setReassignOpen] = useState(false);
  const [reassignGuideIds, setReassignGuideIds] = useState<string[]>(['']);
  const [showReassignConfirm, setShowReassignConfirm] = useState(false);

  const form = useTripTicketUpdateForm();
  const participantType = form.watch('participant_type');
  const employeeParticipantIds = form.watch('participant_employee_ids');
  const editGuideIds = form.watch('guide_ids');
  const editEmployeeTrip = participantType === 'employees';
  const editParticipantEntry = form.watch('participant_entry');
  const editCountEntry = !editEmployeeTrip && editParticipantEntry === 'count';
  const editHeadcount = Number(form.watch('participants_count')) || 0;
  const editVehicleId = form.watch('vehicle_id');
  const editSeats = vehicles?.find(
    (vehicle) => vehicle.id === editVehicleId
  )?.capacity;
  const editParticipantCount = editEmployeeTrip
    ? employeeParticipantIds.length
    : editCountEntry
      ? editHeadcount
      : participants.filter((name) => name.trim()).length;
  const editPassengerCount = editParticipantCount + editGuideIds.length;
  const editSeatSummary = `${
    editSeats === undefined
      ? `${editPassengerCount} passengers`
      : `${editPassengerCount} of ${editSeats} seats`
  } (${editGuideIds.length} ${editGuideIds.length === 1 ? 'guide' : 'guides'})`;
  const editFull = editSeats !== undefined && editPassengerCount >= editSeats;

  useBreadcrumbLabel(
    tripTicket ? formatRef('TT', tripTicket.ticket_no) : undefined
  );

  const dirtyEdit = Object.keys(form.formState.dirtyFields).length > 0;
  const resetFromTicket = useCallback(
    (keepDirtyValues = false) => {
      if (!tripTicket) return;
      const keepParticipantDraft =
        keepDirtyValues && form.getFieldState('participants').isDirty;

      // Initialize participants from trip ticket
      if (
        !keepParticipantDraft &&
        tripTicket.participants &&
        Array.isArray(tripTicket.participants)
      ) {
        setParticipants(
          tripTicket.participant_type === 'students' &&
            tripTicket.participants.length > 0
            ? tripTicket.participants
            : ['']
        );
      } else if (
        !keepParticipantDraft &&
        typeof tripTicket.participants === 'string'
      ) {
        const participantsList = (tripTicket.participants as string)
          .split(',')
          .map((p: string) => p.trim())
          .filter((p: string) => p);
        setParticipants(participantsList.length > 0 ? participantsList : ['']);
      }

      // A student ticket saved with a headcount and no names reopens in
      // headcount mode.
      const savedNames = (
        Array.isArray(tripTicket.participants)
          ? tripTicket.participants
          : String(tripTicket.participants ?? '').split(',')
      ).filter((name) => name.trim());
      const savedByCount =
        tripTicket.participant_type === 'students' &&
        savedNames.length === 0 &&
        (tripTicket.participants_count ?? 0) > 0;

      const startDateTime = manilaDateTime(tripTicket.start_ts);
      const endDateTime = manilaDateTime(tripTicket.end_ts);

      form.reset(
        {
          vehicle_id: tripTicket.vehicle_id,
          driver_id: tripTicket.driver_id,
          branch_id: tripTicket.branch_id,
          requested_by: tripTicket.requested_by || '',
          destination: tripTicket.destination,
          purpose: tripTicket.purpose,
          date_requested: tripTicket.date_requested.slice(0, 10),
          start_ts: startDateTime,
          end_ts: endDateTime,
          status: tripTicket.status || 'pending_admin_approval',
          remarks: tripTicket.remarks || '',
          cancellation_reason: tripTicket.cancellation_reason || '',
          disapproved_reason: tripTicket.disapproved_reason || '',
          participants:
            tripTicket.participant_type === 'students'
              ? (tripTicket.participants ?? [])
              : [],
          participant_type: tripTicket.participant_type,
          participant_entry: savedByCount ? 'count' : 'names',
          participants_count: Math.max(
            tripTicket.participants_count ?? savedNames.length,
            1
          ),
          participant_employee_ids: tripTicket.participant_employee_ids,
          guide_ids: tripTicket.guides.map((guide) => guide.id),
          office_id: tripTicket.office_id || '',
          office_head_id: tripTicket.office_head_id || '',
          allocation_date: tripTicket.allocation_date || '',
          allocation_trip_to: tripTicket.allocation_trip_to || '',
          allocation_purpose: tripTicket.allocation_purpose || '',
          allocation_vehicle_id: tripTicket.allocation_vehicle_id || '',
          allocation_fuel_type: tripTicket.allocation_fuel_type || '',
          allocation_approved_by_evp_operations:
            tripTicket.allocation_approved_by_evp_operations || ''
        },
        { keepDirtyValues }
      );
      editSource.current = tripTicket;
      setEditConflict(false);
    },
    [tripTicket, form]
  );

  useEffect(() => {
    if (editSource.current === tripTicket) return;
    setShowConfirm(false);
    setPendingData(null);
    if (isEditing && dirtyEdit) {
      setEditConflict(true);
      return;
    }
    resetFromTicket();
  }, [tripTicket, resetFromTicket, isEditing, dirtyEdit]);

  const onSubmit = (data: UpdateTripTicketFormData) => {
    if (editConflict || editSource.current !== tripTicket) return;
    if (editSeats !== undefined && editPassengerCount > editSeats) {
      form.setError(
        data.participant_type === 'employees'
          ? 'participant_employee_ids'
          : data.participant_entry === 'count'
            ? 'participants_count'
            : 'participants',
        {
          message: `That vehicle seats ${editSeats}; this trip carries ${editPassengerCount} participants and guides`
        }
      );
      return;
    }
    setPendingData(data);
    setShowConfirm(true);
  };

  const handleConfirmUpdate = () => {
    if (editConflict || editSource.current !== tripTicket) return;
    if (tripTicket && pendingData) {
      const updates = { ...pendingData } as Record<string, unknown>;
      if (!isAdmin || pendingData.requested_by === tripTicket.requested_by)
        delete updates.requested_by;
      if (pendingData.office_id === (tripTicket.office_id || ''))
        delete updates.office_id;
      if (pendingData.office_head_id === (tripTicket.office_head_id || ''))
        delete updates.office_head_id;
      if (pendingData.branch_id === tripTicket.branch_id)
        delete updates.branch_id;
      if (pendingData.date_requested === tripTicket.date_requested.slice(0, 10))
        delete updates.date_requested;
      const sameIds = (left: string[], right: string[]) =>
        left.length === right.length && left.every((id) => right.includes(id));
      const typeChanged =
        pendingData.participant_type !== tripTicket.participant_type;
      const rosterChanged = !sameIds(
        pendingData.participant_employee_ids,
        tripTicket.participant_employee_ids
      );
      if (!typeChanged) delete updates.participant_type;
      if (pendingData.participant_type === 'employees') {
        if (typeChanged || rosterChanged) {
          updates.participants = [];
          updates.participants_count =
            pendingData.participant_employee_ids.length;
        } else {
          // Unrelated edits preserve historical roster assignments and name snapshots.
          delete updates.participant_employee_ids;
          delete updates.participants;
          delete updates.participants_count;
        }
      } else {
        // Names, or a headcount with no names behind it.
        const byCount = pendingData.participant_entry === 'count';
        updates.participants = byCount ? [] : pendingData.participants;
        updates.participants_count = byCount
          ? pendingData.participants_count
          : pendingData.participants.length;
        if (typeChanged) updates.participant_employee_ids = [];
        else delete updates.participant_employee_ids;
      }
      delete updates.participant_entry;
      if (
        sameIds(
          pendingData.guide_ids,
          tripTicket.guides.map((guide) => guide.id)
        )
      ) {
        delete updates.guide_ids;
      }

      // The start_ts/end_ts inputs on this form only ever show the ticket's
      // DERIVED span (earliest start, latest end) — never the real per-date
      // rows — so on a ticket with more than one date they are not "the"
      // window, they're a summary of several. Sending that summary back hits
      // the API's legacy start_ts/end_ts path, which REPLACES every date row
      // with one row spanning it: a two-date event (17th and 21st) would
      // silently become a single five-day hold, re-creating the exact
      // continuous booking this feature exists to remove. Omitting both keys
      // leaves the API's dates untouched (its `sentDates` check is falsy), so
      // any other field on this form stays safely editable. A single-date
      // ticket sends the pair only when the user actually changes its schedule,
      // preserving date identities and exact instants during unrelated edits.
      const scheduleChanged =
        pendingData.start_ts !== manilaDateTime(tripTicket.start_ts) ||
        pendingData.end_ts !== manilaDateTime(tripTicket.end_ts);
      if (tripTicket.dates.length > 1 || !scheduleChanged) {
        delete updates.start_ts;
        delete updates.end_ts;
      } else {
        updates.start_ts = new Date(
          `${pendingData.start_ts}+08:00`
        ).toISOString();
        updates.end_ts = new Date(`${pendingData.end_ts}+08:00`).toISOString();
      }

      updateTripTicket.mutate(
        {
          id: tripTicket.id,
          updates
        },
        {
          onSuccess: () => {
            setIsEditing(false);
            setShowConfirm(false);
            setPendingData(null);
            navigate({ to: '/trip-tickets' });
          }
        }
      );
    }
  };

  const handleCancelEdit = () => {
    resetFromTicket();
    setIsEditing(false);
  };

  if (recordError || (!recordLoading && !tripTicket))
    return (
      <RecordError
        error={recordError}
        backTo="/trip-tickets"
        onRetry={() => void refetch()}
      />
    );
  if (recordLoading || !tripTicket) return <Loading />;

  // Ids are database keys: a person gets the name behind the id, or nothing.
  const personName = (userId: string | null | undefined) => {
    if (!userId) return undefined;
    const person =
      allUsers?.find((user) => user.id === userId) ??
      admins?.find((admin) => admin.id === userId);
    return person?.full_name || undefined;
  };

  const vehicleOf = (vehicleId: string | null | undefined) =>
    vehicleId ? vehicles?.find((v) => v.id === vehicleId) : undefined;

  const vehicle = vehicleOf(tripTicket.vehicle_id);
  const vehicleName = vehiclesLoading
    ? 'Loading...'
    : vehicle && `${vehicle.make} ${vehicle.model}`;

  // A branch may borrow another branch's van when it needs to — that is allowed.
  // But the person approving this trip is the one sanctioning the borrow, and
  // until now nothing on this page told them it was one: the vehicle read the
  // same whether it belonged to the branch or not.
  const borrowedFrom = isBorrowed(tripTicket.branch_id, vehicle?.branch)
    ? (vehicle?.branch_name ?? 'another branch')
    : null;

  const allocationVehicle = vehicleOf(tripTicket.allocation_vehicle_id);

  const driverName = driversLoading
    ? 'Loading...'
    : drivers?.find((d) => d.id === tripTicket.driver_id)?.full_name;

  const branchName = allBranchesLoading
    ? 'Loading...'
    : allBranches?.find((b) => b.id === tripTicket.branch_id)?.name;

  const officeName = offices?.find((o) => o.id === tripTicket.office_id)?.name;

  const requestedByName = personName(
    tripTicket.requested_by || tripTicket.prepared_by
  );

  const participantNames = (
    Array.isArray(tripTicket.participants)
      ? tripTicket.participants
      : String(tripTicket.participants ?? '').split(',')
  )
    .map((p) => p.trim())
    .filter(Boolean);

  // The allocation is created by the admin's approval; until then there is no
  // record to show — not an empty one waiting to be filled in.
  const hasAllocation = Boolean(
    tripTicket.fuel_allocation_id ||
      tripTicket.allocation_date ||
      tripTicket.allocation_trip_to ||
      tripTicket.allocation_purpose ||
      tripTicket.allocation_vehicle_id ||
      tripTicket.allocation_fuel_type
  );

  const metaParts: ReactNode[] = [
    vehicleName,
    vehicle?.license_plate ? (
      <span className="font-mono">{vehicle.license_plate}</span>
    ) : null,
    driverName
  ].filter(Boolean);

  // Opening a ticket used to be a dead end: the page named its status and gave
  // no way to move it, so an admin who came here to decide had to go back to
  // the list to do it. The decisions belong on the record you are reading.
  //
  // What is offered mirrors the server's transitions (api transitions.ts) —
  // both the allowed-from sets and cancel's rule that the actor is an admin or
  // the requester who owns the ticket (`requestedById`, which is why
  // `prepared_by` is not a fallback here). A terminal ticket offers nothing.
  const isAdmin = userRole?.roles?.name?.toLowerCase() === 'admin';
  // The roles the GPS Map route itself admits.
  const canOpenGpsMap =
    isAdmin || userRole?.roles?.name === USER_ROLES.evp_operations;
  const isOwner = Boolean(user?.id && tripTicket.requested_by === user.id);
  // Cancellation endpoints allow admins and requesters. Historical ownership
  // alone does not grant cancellation rights after a user's role changes.
  const canManageCancellations =
    isAdmin ||
    (isOwner && userRole?.roles?.name?.toLowerCase() === 'requester');
  const status = tripTicket.status || TRIP_TICKET_STATUS.PENDING_ADMIN_APPROVAL;
  // More than one date row means there is no single "the" window — the
  // start_ts/end_ts fields below only ever show the derived span across all of
  // them. Editing that span is meaningless (and, if saved, dangerous — see
  // handleConfirmUpdate), so those two inputs are locked for such a ticket.
  const hasMultipleDates = tripTicket.dates.length > 1;
  const canEdit =
    (isAdmin || isOwner) &&
    status === TRIP_TICKET_STATUS.PENDING_ADMIN_APPROVAL;
  const canApprove =
    isAdmin && status === TRIP_TICKET_STATUS.PENDING_ADMIN_APPROVAL;
  const canDisapprove =
    isAdmin &&
    (status === TRIP_TICKET_STATUS.PENDING_ADMIN_APPROVAL ||
      status === TRIP_TICKET_STATUS.PENDING_FUEL_ALLOCATION_APPROVAL);
  const canCancel =
    canManageCancellations &&
    (status === TRIP_TICKET_STATUS.PENDING_ADMIN_APPROVAL ||
      status === TRIP_TICKET_STATUS.PENDING_FUEL_ALLOCATION_APPROVAL ||
      status === TRIP_TICKET_STATUS.APPROVED);
  // A guide calling in sick on the morning of the trip is routine — the same
  // allowed-from set the server enforces on POST /trip-tickets/:id/guides, so
  // the UI never offers a swap that will 409.
  //
  // `pending_fuel_allocation_approval` is in the set on both sides. Admin
  // approval moves EVERY ticket there, and the ordinary PATCH — the path that
  // edits guides before approval — is refused from it server-side. Without this
  // state the guides could not be changed from anywhere between booking and EVP
  // fuel sign-off.
  const canReassignGuides =
    isAdmin &&
    (status === TRIP_TICKET_STATUS.PENDING_FUEL_ALLOCATION_APPROVAL ||
      status === TRIP_TICKET_STATUS.APPROVED ||
      status === TRIP_TICKET_STATUS.IN_PROGRESS);
  const transitionPending =
    approveTripTicket.isPending ||
    disapproveTripTicket.isPending ||
    cancelTripTicket.isPending;

  return (
    <div>
      <RecordHeader
        reference={formatRef('TT', tripTicket.ticket_no)}
        title={tripTicket.destination}
        status={tripTicket.status}
        meta={
          metaParts.length > 0
            ? metaParts.map((part, index) => (
                <Fragment key={index}>
                  {index > 0 && ' · '}
                  {part}
                </Fragment>
              ))
            : undefined
        }
        backTo="/trip-tickets"
        backLabel="Trip Tickets"
        actions={
          !isEditing &&
          (canEdit || canApprove || canDisapprove || canCancel) ? (
            <>
              {canEdit && (
                <Button variant="outline" onClick={() => setIsEditing(true)}>
                  Edit
                </Button>
              )}
              {canApprove && (
                <Button
                  onClick={() => setApproveOpen(true)}
                  disabled={transitionPending}
                >
                  Approve and allocate fuel
                </Button>
              )}
              {canDisapprove && (
                // A normal decision in the approval chain, not a destructive
                // one — red is reserved for cancel, which discards the request.
                <Button
                  variant="outline"
                  onClick={() => setDisapproveOpen(true)}
                  disabled={transitionPending}
                >
                  Disapprove
                </Button>
              )}
              {canCancel && (
                <Button
                  variant="destructive"
                  onClick={() => setCancelOpen(true)}
                  disabled={transitionPending}
                >
                  Cancel trip ticket
                </Button>
              )}
            </>
          ) : undefined
        }
      />

      {isEditing ? (
        <form id="edit-trip-ticket-form" onSubmit={form.handleSubmit(onSubmit)}>
          {editConflict && (
            <div
              role="alert"
              className="bg-card border-border mb-5 space-y-3 rounded-2xl border p-5"
            >
              <p className="font-medium">
                This ticket changed while you were editing.
              </p>
              <p className="text-muted-foreground text-sm">
                Your draft is preserved. Keep your edits and load the latest
                values for other fields, or discard your edits and reload.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => resetFromTicket(true)}
                >
                  Keep my edits and load other updates
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => resetFromTicket()}
                >
                  Discard my edits and reload
                </Button>
              </div>
            </div>
          )}
          <FormLayout>
            <FormSection
              title="Trip"
              description="Who is going where, and when."
            >
              <div className="flex flex-col gap-5">
                <FormRow>
                  <Controller
                    name="vehicle_id"
                    control={form.control}
                    render={({ field, fieldState }) => (
                      <Field data-invalid={fieldState.invalid}>
                        <FieldLabel htmlFor="vehicle_id">Vehicle *</FieldLabel>
                        <Select
                          onValueChange={field.onChange}
                          value={field.value}
                          disabled={!isEditing}
                        >
                          <SelectTrigger>
                            <SelectValue placeholder="Select a vehicle" />
                          </SelectTrigger>
                          <SelectContent>
                            {vehiclesLoading ? (
                              <SelectItem value="loading" disabled>
                                Loading vehicles...
                              </SelectItem>
                            ) : (
                              vehicles
                                ?.filter(
                                  (v) =>
                                    v.status !== 'out_of_service' ||
                                    v.id === tripTicket.vehicle_id
                                )
                                .map((v) => (
                                  <SelectItem key={v.id} value={v.id}>
                                    {v.make} {v.model} - {v.license_plate}
                                    {' · Current status: '}
                                    {resolveStatus(v.status).label}
                                  </SelectItem>
                                ))
                            )}
                          </SelectContent>
                        </Select>
                        <p className="text-muted-foreground text-xs">
                          Availability is checked for your requested dates.
                        </p>
                        {fieldState.invalid && (
                          <FieldError errors={[fieldState.error]} />
                        )}
                      </Field>
                    )}
                  />
                  <Controller
                    name="driver_id"
                    control={form.control}
                    render={({ field, fieldState }) => (
                      <Field data-invalid={fieldState.invalid}>
                        <FieldLabel htmlFor="driver_id">Driver *</FieldLabel>
                        <Select
                          onValueChange={field.onChange}
                          value={field.value}
                          disabled={!isEditing}
                        >
                          <SelectTrigger>
                            <SelectValue placeholder="Select a driver" />
                          </SelectTrigger>
                          <SelectContent>
                            {driversLoading ? (
                              <SelectItem value="loading" disabled>
                                Loading drivers...
                              </SelectItem>
                            ) : (
                              drivers
                                ?.filter(
                                  (driver) =>
                                    driver.status === 'active' ||
                                    driver.id === tripTicket.driver_id
                                )
                                .map((driver) => (
                                  <SelectItem key={driver.id} value={driver.id}>
                                    {driver.full_name}
                                  </SelectItem>
                                ))
                            )}
                          </SelectContent>
                        </Select>
                        {fieldState.invalid && (
                          <FieldError errors={[fieldState.error]} />
                        )}
                      </Field>
                    )}
                  />
                </FormRow>

                <FormRow>
                  <Controller
                    name="branch_id"
                    control={form.control}
                    render={({ field, fieldState }) => (
                      <Field data-invalid={fieldState.invalid}>
                        <FieldLabel htmlFor="branch_id">Branch *</FieldLabel>
                        <Select
                          onValueChange={(value) => {
                            field.onChange(value);
                            form.setValue('office_id', '', {
                              shouldDirty: true
                            });
                            form.setValue('office_head_id', '', {
                              shouldDirty: true
                            });
                          }}
                          value={field.value}
                          disabled={!isEditing}
                        >
                          <SelectTrigger>
                            <SelectValue placeholder="Select a branch" />
                          </SelectTrigger>
                          <SelectContent>
                            {branchesLoading ? (
                              <SelectItem value="loading" disabled>
                                Loading branches...
                              </SelectItem>
                            ) : (
                              branches?.map((branch) => (
                                <SelectItem key={branch.id} value={branch.id}>
                                  {branch.name}
                                </SelectItem>
                              ))
                            )}
                          </SelectContent>
                        </Select>
                        {fieldState.invalid && (
                          <FieldError errors={[fieldState.error]} />
                        )}
                      </Field>
                    )}
                  />
                  <Controller
                    name="requested_by"
                    control={form.control}
                    render={({ field, fieldState }) => (
                      <Field data-invalid={fieldState.invalid}>
                        <FieldLabel htmlFor="requested_by">
                          Requested By *
                        </FieldLabel>
                        {isAdmin ? (
                          <Select
                            value={field.value}
                            onValueChange={field.onChange}
                          >
                            <SelectTrigger
                              id="requested_by"
                              aria-invalid={fieldState.invalid}
                            >
                              <SelectValue placeholder="Select requester" />
                            </SelectTrigger>
                            <SelectContent>
                              {(allUsers ?? [])
                                .filter(
                                  (person) =>
                                    person.status === 'active' ||
                                    person.id === field.value
                                )
                                .map((person) => (
                                  <SelectItem key={person.id} value={person.id}>
                                    {person.full_name || person.email}
                                  </SelectItem>
                                ))}
                            </SelectContent>
                          </Select>
                        ) : (
                          <Input
                            id="requested_by"
                            value={requestedByName || 'Requester unavailable'}
                            readOnly
                            disabled
                          />
                        )}
                        {fieldState.invalid && (
                          <FieldError errors={[fieldState.error]} />
                        )}
                      </Field>
                    )}
                  />
                </FormRow>

                <FormRow>
                  <Controller
                    name="office_id"
                    control={form.control}
                    render={({ field }) => (
                      <Field>
                        <FieldLabel htmlFor="office_id">
                          Department/Office/College
                        </FieldLabel>
                        <Select
                          value={field.value || 'none'}
                          onValueChange={(value) => {
                            field.onChange(value === 'none' ? '' : value);
                            form.setValue('office_head_id', '', {
                              shouldDirty: true
                            });
                          }}
                        >
                          <SelectTrigger id="office_id">
                            <SelectValue placeholder="Select office" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="none">No office</SelectItem>
                            {activeOffices
                              .filter(
                                (office) =>
                                  office.branch_id === form.watch('branch_id')
                              )
                              .map((office) => (
                                <SelectItem key={office.id} value={office.id}>
                                  {office.name}
                                </SelectItem>
                              ))}
                          </SelectContent>
                        </Select>
                      </Field>
                    )}
                  />
                  <Controller
                    name="office_head_id"
                    control={form.control}
                    render={({ field }) => (
                      <Field>
                        <FieldLabel htmlFor="office_head_id">
                          Office Head
                        </FieldLabel>
                        <Select
                          value={field.value || 'none'}
                          onValueChange={(value) =>
                            field.onChange(value === 'none' ? '' : value)
                          }
                        >
                          <SelectTrigger id="office_head_id">
                            <SelectValue placeholder="Select office head" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="none">No office head</SelectItem>
                            {officeHeads
                              .filter(
                                (head) =>
                                  head.branch_id === form.watch('branch_id') &&
                                  (!form.watch('office_id') ||
                                    head.office_id === form.watch('office_id'))
                              )
                              .map((head) => (
                                <SelectItem key={head.id} value={head.id}>
                                  {head.name}
                                </SelectItem>
                              ))}
                          </SelectContent>
                        </Select>
                      </Field>
                    )}
                  />
                </FormRow>

                <FormRow>
                  <Controller
                    name="destination"
                    control={form.control}
                    render={({ field, fieldState }) => (
                      <Field data-invalid={fieldState.invalid}>
                        <FieldLabel htmlFor="destination">
                          Destination *
                        </FieldLabel>
                        <Input
                          {...field}
                          id="destination"
                          type="text"
                          aria-invalid={fieldState.invalid}
                          placeholder="Enter destination"
                          disabled={!isEditing}
                        />
                        {fieldState.invalid && (
                          <FieldError errors={[fieldState.error]} />
                        )}
                      </Field>
                    )}
                  />
                  <Controller
                    name="date_requested"
                    control={form.control}
                    render={({ field, fieldState }) => (
                      <Field data-invalid={fieldState.invalid}>
                        <FieldLabel htmlFor="date_requested">
                          Date Requested *
                        </FieldLabel>
                        <Input
                          {...field}
                          id="date_requested"
                          type="date"
                          aria-invalid={fieldState.invalid}
                          disabled={!isEditing}
                        />
                        {fieldState.invalid && (
                          <FieldError errors={[fieldState.error]} />
                        )}
                      </Field>
                    )}
                  />
                </FormRow>

                <FormRow>
                  <Controller
                    name="start_ts"
                    control={form.control}
                    render={({ field, fieldState }) => (
                      <Field data-invalid={fieldState.invalid}>
                        <FieldLabel htmlFor="start_ts">
                          Start Date & Time *
                        </FieldLabel>
                        <Input
                          {...field}
                          id="start_ts"
                          type="datetime-local"
                          aria-invalid={fieldState.invalid}
                          disabled={!isEditing || hasMultipleDates}
                        />
                        {fieldState.invalid && (
                          <FieldError errors={[fieldState.error]} />
                        )}
                      </Field>
                    )}
                  />
                  <Controller
                    name="end_ts"
                    control={form.control}
                    render={({ field, fieldState }) => (
                      <Field data-invalid={fieldState.invalid}>
                        <FieldLabel htmlFor="end_ts">
                          End Date & Time *
                        </FieldLabel>
                        <Input
                          {...field}
                          id="end_ts"
                          type="datetime-local"
                          aria-invalid={fieldState.invalid}
                          disabled={!isEditing || hasMultipleDates}
                        />
                        {fieldState.invalid && (
                          <FieldError errors={[fieldState.error]} />
                        )}
                      </Field>
                    )}
                  />
                </FormRow>
                {hasMultipleDates && (
                  <p className="text-muted-foreground -mt-3 text-xs">
                    This ticket covers multiple dates, so there is no single
                    start/end to edit here — the pair above is just the overall
                    span. Manage individual outings from the Dates table on the
                    ticket&apos;s detail view.
                  </p>
                )}

                <Controller
                  name="participant_type"
                  control={form.control}
                  render={({ field }) => (
                    <Field>
                      <FieldLabel htmlFor="participant_type">
                        Participant type
                      </FieldLabel>
                      <Select
                        value={field.value}
                        onValueChange={(value: 'students' | 'employees') => {
                          field.onChange(value);
                          if (value === 'students')
                            form.setValue(
                              'participants',
                              participants
                                .map((name) => name.trim())
                                .filter(Boolean)
                            );
                          form.clearErrors([
                            'participants',
                            'participants_count',
                            'participant_employee_ids',
                            'guide_ids'
                          ]);
                        }}
                      >
                        <SelectTrigger id="participant_type">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="students">Students</SelectItem>
                          <SelectItem value="employees">Employees</SelectItem>
                        </SelectContent>
                      </Select>
                    </Field>
                  )}
                />
                {!editEmployeeTrip && (
                  <ParticipantEntryToggle
                    name="edit_participant_entry"
                    value={editParticipantEntry}
                    onChange={(next) => {
                      form.setValue('participant_entry', next, {
                        shouldDirty: true
                      });
                      if (next === 'names') {
                        form.setValue(
                          'participants_count',
                          Math.max(
                            participants.filter((name) => name.trim()).length,
                            1
                          ),
                          { shouldDirty: true }
                        );
                      }
                      form.clearErrors(['participants', 'participants_count']);
                    }}
                  />
                )}
                {editCountEntry ? (
                  <Controller
                    name="participants_count"
                    control={form.control}
                    render={({ field, fieldState }) => (
                      <StudentCountField
                        id="edit_participants_count"
                        value={field.value ?? ''}
                        onChange={field.onChange}
                        max={
                          editSeats === undefined
                            ? undefined
                            : Math.max(editSeats - editGuideIds.length, 1)
                        }
                        error={fieldState.error}
                        summary={editSeatSummary}
                      />
                    )}
                  />
                ) : (
                  <Field>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <FieldLabel>Participants *</FieldLabel>
                      <span className="text-muted-foreground text-xs tabular-nums">
                        {editSeatSummary}
                      </span>
                    </div>
                    {editEmployeeTrip ? (
                      <>
                        <GuidePicker
                          kind="participants"
                          guideIds={employeeParticipantIds}
                          guides={guideOptions}
                          guidesLoading={guidesLoading}
                          currentGuides={tripTicket.participant_employees}
                          onChange={(ids) =>
                            form.setValue('participant_employee_ids', ids, {
                              shouldDirty: true,
                              shouldValidate: form.formState.isSubmitted
                            })
                          }
                          addDisabled={editFull}
                        />
                        <FieldError
                          errors={[
                            form.formState.errors.participant_employee_ids
                          ]}
                        />
                      </>
                    ) : (
                      <Controller
                        name="participants"
                        control={form.control}
                        render={({ field, fieldState }) => (
                          <>
                            <div className="space-y-2">
                              {participants.map((participant, index) => (
                                <div key={index} className="flex gap-2">
                                  <Input
                                    value={participant}
                                    onChange={(event) => {
                                      const next = participants.map(
                                        (name, row) =>
                                          row === index
                                            ? event.target.value
                                            : name
                                      );
                                      setParticipants(next);
                                      field.onChange(
                                        next
                                          .map((name) => name.trim())
                                          .filter(Boolean)
                                      );
                                    }}
                                    placeholder={`Participant ${index + 1} name`}
                                  />
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    aria-label={`Remove participant ${index + 1}`}
                                    disabled={participants.length === 1}
                                    onClick={() => {
                                      const next = participants.filter(
                                        (_, row) => row !== index
                                      );
                                      setParticipants(next);
                                      field.onChange(
                                        next
                                          .map((name) => name.trim())
                                          .filter(Boolean)
                                      );
                                    }}
                                  >
                                    Remove
                                  </Button>
                                </div>
                              ))}
                            </div>
                            <div>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={editFull}
                                onClick={() =>
                                  setParticipants([...participants, ''])
                                }
                              >
                                Add participant
                              </Button>
                            </div>
                            <FieldError errors={[fieldState.error]} />
                          </>
                        )}
                      />
                    )}
                  </Field>
                )}
                <Field data-invalid={!!form.formState.errors.guide_ids}>
                  <FieldLabel>
                    {editEmployeeTrip ? 'Guides (Optional)' : 'Guides *'}
                  </FieldLabel>
                  <GuidePicker
                    guideIds={editGuideIds}
                    guides={guideOptions}
                    guidesLoading={guidesLoading}
                    currentGuides={tripTicket.guides}
                    onChange={(ids) =>
                      form.setValue('guide_ids', ids, {
                        shouldDirty: true,
                        shouldValidate: form.formState.isSubmitted
                      })
                    }
                    addDisabled={editFull}
                  />
                  <FieldError errors={[form.formState.errors.guide_ids]} />
                </Field>

                <Controller
                  name="purpose"
                  control={form.control}
                  render={({ field, fieldState }) => (
                    <Field data-invalid={fieldState.invalid}>
                      <FieldLabel htmlFor="purpose">Purpose *</FieldLabel>
                      <Textarea
                        {...field}
                        id="purpose"
                        aria-invalid={fieldState.invalid}
                        placeholder="Enter trip purpose"
                        disabled={!isEditing}
                        rows={3}
                      />
                      {fieldState.invalid && (
                        <FieldError errors={[fieldState.error]} />
                      )}
                    </Field>
                  )}
                />

                <Controller
                  name="remarks"
                  control={form.control}
                  render={({ field, fieldState }) => (
                    <Field data-invalid={fieldState.invalid}>
                      <FieldLabel htmlFor="remarks">Remarks</FieldLabel>
                      <Textarea
                        {...field}
                        id="remarks"
                        aria-invalid={fieldState.invalid}
                        placeholder="Enter any remarks"
                        disabled={!isEditing}
                        rows={3}
                      />
                      {fieldState.invalid && (
                        <FieldError errors={[fieldState.error]} />
                      )}
                    </Field>
                  )}
                />

                <Controller
                  name="cancellation_reason"
                  control={form.control}
                  render={({ field, fieldState }) => (
                    <Field data-invalid={fieldState.invalid}>
                      <FieldLabel htmlFor="cancellation_reason">
                        Cancellation Reason
                        {tripTicket.status === TRIP_TICKET_STATUS.CANCELLED &&
                          ' *'}
                      </FieldLabel>
                      <Textarea
                        {...field}
                        id="cancellation_reason"
                        aria-invalid={fieldState.invalid}
                        placeholder="Reason for cancellation"
                        disabled={!isEditing}
                        rows={2}
                      />
                      {fieldState.invalid && (
                        <FieldError errors={[fieldState.error]} />
                      )}
                    </Field>
                  )}
                />

                <Controller
                  name="disapproved_reason"
                  control={form.control}
                  render={({ field, fieldState }) => (
                    <Field data-invalid={fieldState.invalid}>
                      <FieldLabel htmlFor="disapproved_reason">
                        Disapproval Reason
                        {tripTicket.status === TRIP_TICKET_STATUS.DISAPPROVED &&
                          ' *'}
                      </FieldLabel>
                      <Textarea
                        {...field}
                        id="disapproved_reason"
                        aria-invalid={fieldState.invalid}
                        placeholder="Reason for disapproval"
                        disabled={!isEditing}
                        rows={2}
                      />
                      {fieldState.invalid && (
                        <FieldError errors={[fieldState.error]} />
                      )}
                    </Field>
                  )}
                />
              </div>
            </FormSection>

            <FormSection
              title="Fuel Allocation"
              description="Fuel allocation is read-only here. Use Approve and allocate fuel on the ticket to enter fuel details."
            >
              <div className="flex flex-col gap-5">
                <FormRow>
                  <Controller
                    name="allocation_date"
                    control={form.control}
                    render={({ field, fieldState }) => (
                      <Field data-invalid={fieldState.invalid}>
                        <FieldLabel htmlFor="allocation_date">
                          Allocation Date *
                        </FieldLabel>
                        <Input
                          {...field}
                          id="allocation_date"
                          type="date"
                          aria-invalid={fieldState.invalid}
                          disabled
                        />
                        {fieldState.invalid && (
                          <FieldError errors={[fieldState.error]} />
                        )}
                      </Field>
                    )}
                  />
                  <Controller
                    name="allocation_trip_to"
                    control={form.control}
                    render={({ field, fieldState }) => (
                      <Field data-invalid={fieldState.invalid}>
                        <FieldLabel htmlFor="allocation_trip_to">
                          Trip To *
                        </FieldLabel>
                        <Input
                          {...field}
                          id="allocation_trip_to"
                          type="text"
                          aria-invalid={fieldState.invalid}
                          placeholder="Enter destination"
                          disabled
                        />
                        {fieldState.invalid && (
                          <FieldError errors={[fieldState.error]} />
                        )}
                      </Field>
                    )}
                  />
                </FormRow>

                <FormRow>
                  <Controller
                    name="allocation_vehicle_id"
                    control={form.control}
                    render={({ field, fieldState }) => (
                      <Field data-invalid={fieldState.invalid}>
                        <FieldLabel htmlFor="allocation_vehicle_id">
                          Allocation Vehicle *
                        </FieldLabel>
                        <Select
                          onValueChange={field.onChange}
                          value={field.value}
                          disabled
                        >
                          <SelectTrigger>
                            <SelectValue placeholder="Select a vehicle" />
                          </SelectTrigger>
                          <SelectContent>
                            {vehiclesLoading ? (
                              <SelectItem value="loading" disabled>
                                Loading vehicles...
                              </SelectItem>
                            ) : (
                              vehicles
                                ?.filter(
                                  (v) =>
                                    v.status === 'available' ||
                                    v.id === tripTicket.allocation_vehicle_id
                                )
                                .map((v) => (
                                  <SelectItem key={v.id} value={v.id}>
                                    {v.make} {v.model} - {v.license_plate}
                                  </SelectItem>
                                ))
                            )}
                          </SelectContent>
                        </Select>
                        {fieldState.invalid && (
                          <FieldError errors={[fieldState.error]} />
                        )}
                      </Field>
                    )}
                  />
                  <Controller
                    name="allocation_fuel_type"
                    control={form.control}
                    render={({ field, fieldState }) => (
                      <Field data-invalid={fieldState.invalid}>
                        <FieldLabel htmlFor="allocation_fuel_type">
                          Fuel Type *
                        </FieldLabel>
                        <Select
                          onValueChange={field.onChange}
                          value={field.value}
                          disabled
                        >
                          <SelectTrigger>
                            <SelectValue placeholder="Select fuel type" />
                          </SelectTrigger>
                          <SelectContent>
                            {Object.values(FUEL_TYPE).map((fuel) => (
                              <SelectItem key={fuel} value={fuel}>
                                {sentenceCase(fuel)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {fieldState.invalid && (
                          <FieldError errors={[fieldState.error]} />
                        )}
                      </Field>
                    )}
                  />
                </FormRow>

                <Controller
                  name="allocation_approved_by_evp_operations"
                  control={form.control}
                  render={({ field, fieldState }) => (
                    <Field data-invalid={fieldState.invalid}>
                      <FieldLabel htmlFor="allocation_approved_by_evp_operations">
                        Approved By EVP Operations
                      </FieldLabel>
                      <Input
                        {...field}
                        id="allocation_approved_by_evp_operations"
                        type="text"
                        aria-invalid={fieldState.invalid}
                        placeholder="Enter approver name"
                        disabled
                      />
                      {fieldState.invalid && (
                        <FieldError errors={[fieldState.error]} />
                      )}
                    </Field>
                  )}
                />

                <Controller
                  name="allocation_purpose"
                  control={form.control}
                  render={({ field, fieldState }) => (
                    <Field data-invalid={fieldState.invalid}>
                      <FieldLabel htmlFor="allocation_purpose">
                        Allocation Purpose *
                      </FieldLabel>
                      <Textarea
                        {...field}
                        id="allocation_purpose"
                        aria-invalid={fieldState.invalid}
                        placeholder="Enter allocation purpose"
                        rows={3}
                        disabled
                      />
                      {fieldState.invalid && (
                        <FieldError errors={[fieldState.error]} />
                      )}
                    </Field>
                  )}
                />
              </div>
            </FormSection>

            <FormActions>
              <Button
                type="submit"
                form="edit-trip-ticket-form"
                disabled={updateTripTicket.isPending || editConflict}
              >
                {updateTripTicket.isPending
                  ? 'Updating...'
                  : 'Update Trip Ticket'}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={handleCancelEdit}
                disabled={updateTripTicket.isPending}
              >
                Cancel
              </Button>
            </FormActions>
          </FormLayout>
        </form>
      ) : (
        <div className="flex flex-col gap-5">
          <TripProgress ticket={tripTicket} />
          <div className="grid min-w-0 gap-5 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_18rem]">
            <DetailSection
              title="Trip details"
              className="min-w-0 sm:col-span-2 xl:col-span-1 xl:col-start-1 xl:row-start-1"
            >
              <DetailGrid>
                <DetailItem
                  label="Vehicle"
                  value={
                    vehicleName && (
                      <span className="flex flex-wrap items-center gap-2">
                        {vehicleName}
                        {borrowedFrom && <BorrowedBadge from={borrowedFrom} />}
                      </span>
                    )
                  }
                />
                <DetailItem label="Plate" value={vehicle?.license_plate} mono />
                <DetailItem label="Driver" value={driverName} />
              </DetailGrid>
              <dl className="border-border bg-muted/30 mt-5 grid gap-4 rounded-xl border p-4 sm:grid-cols-2">
                <DetailItem
                  label="Start"
                  value={dateTimeOf(tripTicket.start_ts)}
                />
                <DetailItem label="End" value={dateTimeOf(tripTicket.end_ts)} />
              </dl>
              <dl className="mt-5 grid gap-5 sm:grid-cols-2">
                <DetailItem
                  label="Destination"
                  value={tripTicket.destination}
                />
                <DetailItem label="Purpose" value={tripTicket.purpose} />
                <DetailItem label="Remarks" value={tripTicket.remarks} />
                {tripTicket.status === TRIP_TICKET_STATUS.CANCELLED && (
                  <DetailItem
                    label="Cancellation Reason"
                    value={tripTicket.cancellation_reason}
                  />
                )}
                {tripTicket.status === TRIP_TICKET_STATUS.DISAPPROVED && (
                  <DetailItem
                    label="Disapproval Reason"
                    value={tripTicket.disapproved_reason}
                  />
                )}
              </dl>
            </DetailSection>
            <DetailSection
              title="People"
              className="min-w-0 sm:col-span-2 xl:col-span-1 xl:col-start-1 xl:row-start-2"
            >
              <dl className="grid min-w-0 gap-5 sm:grid-cols-2">
                <DetailItem
                  label="Participant type"
                  value={
                    tripTicket.participant_type === 'employees'
                      ? 'Employees'
                      : 'Students'
                  }
                />
                <DetailItem
                  label="Participants"
                  value={
                    participantNames.length > 0 ? (
                      <ParticipantsList names={participantNames} />
                    ) : tripTicket.participants_count ? (
                      `${tripTicket.participants_count} ${
                        tripTicket.participant_type === 'employees'
                          ? 'participant'
                          : 'student'
                      }${tripTicket.participants_count === 1 ? '' : 's'} (names not listed)`
                    ) : undefined
                  }
                />
                <DetailItem
                  label="Guides"
                  value={
                    reassignOpen ? (
                      <div className="flex flex-col gap-3">
                        <GuidePicker
                          guideIds={reassignGuideIds}
                          guides={guideOptions}
                          guidesLoading={guidesLoading}
                          currentGuides={tripTicket.guides}
                          rowError={(index) =>
                            reassignGuideIds[index] &&
                            !guideOptions.some(
                              (guide) => guide.id === reassignGuideIds[index]
                            )
                              ? 'Choose an active employee to replace this historical guide'
                              : undefined
                          }
                          onChange={setReassignGuideIds}
                        />
                        {tripTicket.participant_type === 'employees' &&
                          reassignGuideIds.some((id) =>
                            tripTicket.participant_employee_ids.includes(id)
                          ) && (
                            <p className="text-destructive text-sm">
                              An employee cannot be both a participant and a
                              guide
                            </p>
                          )}
                        <div className="flex gap-2">
                          <Button
                            type="button"
                            size="sm"
                            disabled={
                              (tripTicket.participant_type === 'students' &&
                                reassignGuideIds.filter(Boolean).length ===
                                  0) ||
                              (tripTicket.participant_type === 'employees' &&
                                reassignGuideIds.some((id) =>
                                  tripTicket.participant_employee_ids.includes(
                                    id
                                  )
                                )) ||
                              reassignGuideIds
                                .filter(Boolean)
                                .some(
                                  (id) =>
                                    !guideOptions.some(
                                      (guide) => guide.id === id
                                    )
                                )
                            }
                            onClick={() => setShowReassignConfirm(true)}
                          >
                            Save
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setReassignOpen(false)}
                          >
                            Cancel
                          </Button>
                        </div>
                      </div>
                    ) : tripTicket.guides.length > 0 || canReassignGuides ? (
                      <div className="flex flex-wrap items-center gap-2">
                        {tripTicket.guides.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {tripTicket.guides.map((g) => (
                              <Badge key={g.id} variant="outline">
                                {g.position
                                  ? `${g.name} — ${g.position}`
                                  : g.name}
                              </Badge>
                            ))}
                          </div>
                        )}
                        {canReassignGuides && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setReassignGuideIds(
                                tripTicket.guides.length > 0
                                  ? tripTicket.guides.map((g) => g.id)
                                  : ['']
                              );
                              setReassignOpen(true);
                            }}
                          >
                            Reassign guides
                          </Button>
                        )}
                      </div>
                    ) : tripTicket.participant_type === 'employees' ? (
                      'None (optional)'
                    ) : undefined
                  }
                />
              </dl>
            </DetailSection>
            <DetailSection
              title="Gate pass"
              className="min-w-0 xl:col-start-2 xl:row-start-1"
            >
              <div className="flex flex-col items-center gap-4">
                <div
                  className="rounded-xl border border-black/10 bg-white p-4"
                  role="img"
                  aria-label={`QR gate pass for ${formatRef('TT', tripTicket.ticket_no)}`}
                >
                  <QRCode
                    value={tripTicket.id}
                    size={160}
                    bgColor="#ffffff"
                    fgColor="#000000"
                  />
                </div>
                <p className="text-muted-foreground max-w-52 text-center text-xs leading-relaxed">
                  Present this QR code to the guard for check-out and check-in.
                </p>
              </div>
            </DetailSection>
            <DetailSection
              title="Request details"
              className="min-w-0 xl:col-start-2 xl:row-start-2"
            >
              <dl className="grid grid-cols-2 gap-x-4 gap-y-5">
                <DetailItem label="Branch" value={branchName} />
                <DetailItem label="Office" value={officeName} />
                <DetailItem label="Requested By" value={requestedByName} />
                <DetailItem
                  label="Date Requested"
                  value={dateOf(tripTicket.date_requested)}
                />
              </dl>
            </DetailSection>
          </div>

          {canEdit && (
            <OutingEditor
              ticketId={tripTicket.id}
              dates={tripTicket.dates}
              onSaved={() => {
                void refetch();
              }}
            />
          )}
          <TripDatesSection
            ticketId={tripTicket.id}
            dates={tripTicket.dates}
            ticketStatus={status}
            canManage={canManageCancellations}
            routeVehicleId={canOpenGpsMap ? tripTicket.vehicle_id : undefined}
            personName={personName}
          />

          <DetailSection
            title="Fuel Allocation"
            description={
              hasAllocation
                ? 'Fuel allocation details for this trip ticket.'
                : undefined
            }
          >
            {hasAllocation ? (
              <DetailGrid>
                <DetailItem
                  label="Allocation Date"
                  value={dateOf(tripTicket.allocation_date)}
                />
                <DetailItem
                  label="Trip To"
                  value={tripTicket.allocation_trip_to}
                />
                <DetailItem
                  label="Allocation Vehicle"
                  value={
                    allocationVehicle &&
                    `${allocationVehicle.make} ${allocationVehicle.model}`
                  }
                />
                <DetailItem
                  label="Allocation Plate"
                  value={allocationVehicle?.license_plate}
                  mono
                />
                <DetailItem
                  label="Fuel Type"
                  value={sentenceCase(tripTicket.allocation_fuel_type)}
                />
                <DetailItem
                  label="Liters"
                  value={`${tripTicket.allocation_liters} L`}
                />
                <DetailItem
                  label="Approved By EVP Operations"
                  value={personName(
                    tripTicket.allocation_approved_by_evp_operations
                  )}
                />
                <DetailItem
                  label="Allocation Purpose"
                  value={tripTicket.allocation_purpose}
                  wide
                />
              </DetailGrid>
            ) : (
              <p className="text-muted-foreground text-sm">
                No fuel allocation yet — it is set when an admin approves this
                trip ticket.
              </p>
            )}
          </DetailSection>
        </div>
      )}

      {/* The same dialogs the list opens from its status menu — the wording of
          a decision must not depend on which screen it was taken from. Each
          mutation refetches this ticket, so the header's actions follow the
          status they just moved it to. */}
      <FuelAllocationDialog
        open={approveOpen}
        ticket={tripTicket}
        onOpenChange={setApproveOpen}
        isLoading={approveTripTicket.isPending}
        onConfirm={(allocation) =>
          approveTripTicket.mutate({ id: tripTicket.id, ...allocation })
        }
      />

      <ReasonDialog
        open={disapproveOpen}
        onOpenChange={setDisapproveOpen}
        title="Disapprove Trip Ticket"
        description="Please provide a reason for disapproving this trip ticket."
        label="Disapproved Reason *"
        placeholder="Enter reason for disapproval"
        confirmLabel="Confirm Disapproval"
        isLoading={disapproveTripTicket.isPending}
        onConfirm={(reason) =>
          disapproveTripTicket.mutate({ id: tripTicket.id, reason })
        }
      />

      <ReasonDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title="Cancel Trip Ticket"
        description="Please provide a reason for cancelling this trip ticket."
        label="Cancellation Reason *"
        placeholder="Enter reason for cancellation..."
        confirmLabel="Confirm Cancellation"
        isLoading={cancelTripTicket.isPending}
        onConfirm={(reason) =>
          cancelTripTicket.mutate({ id: tripTicket.id, reason })
        }
      />

      <ConfirmationModal
        open={showConfirm}
        onOpenChange={setShowConfirm}
        title="Update Trip Ticket"
        description="Are you sure you want to save these changes to the trip ticket?"
        confirmLabel="Update Trip Ticket"
        loading={updateTripTicket.isPending}
        onConfirm={handleConfirmUpdate}
        onCancel={() => setPendingData(null)}
      />

      <ConfirmationModal
        open={showReassignConfirm}
        onOpenChange={setShowReassignConfirm}
        title="Reassign Guides"
        description="Are you sure you want to update the guides on this trip ticket?"
        confirmLabel="Reassign Guides"
        loading={reassignGuides.isPending}
        onConfirm={() => {
          reassignGuides.mutate(
            {
              id: tripTicket.id,
              guideIds: reassignGuideIds.filter(Boolean)
            },
            {
              onSuccess: () => {
                setShowReassignConfirm(false);
                setReassignOpen(false);
              }
            }
          );
        }}
      />
    </div>
  );
};

export default TripTicketsInner;
