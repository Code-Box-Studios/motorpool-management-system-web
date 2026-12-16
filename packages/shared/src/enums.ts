export const USER_ROLES = {
  admin: 'admin',
  security_guard: 'security_guard',
  evp_operations: 'evp_operations',
  driver: 'driver',
  requester: 'requester'
} as const;

export const VEHICLE_STATUS = {
  AVAILABLE: 'available',
  UNAVAILABLE: 'unavailable',
  ON_TRIP: 'on_trip',
  OUT_OF_SERVICE: 'out_of_service',
  UNDER_MAINTENANCE: 'under_maintenance'
} as const;

export const FUEL_TYPE = {
  GASOLINE: 'gasoline',
  DIESEL: 'diesel',
  ELECTRIC: 'electric',
  HYBRID: 'hybrid',
  OTHER: 'other'
} as const;

export const DRIVER_STATUS = ['Active', 'Inactive', 'On Trip'] as const;

export const TOOL_STATUS = {
  AVAILABLE: 'available',
  BORROWED: 'borrowed',
  UNDER_MAINTENANCE: 'under_maintenance',
  OUT_OF_SERVICE: 'out_of_service'
} as const;

export const TRIP_TICKET_STATUS = {
  PENDING_ADMIN_APPROVAL: 'pending_admin_approval',
  PENDING_FUEL_ALLOCATION_APPROVAL: 'pending_fuel_allocation_approval',
  CANCELLED: 'cancelled',
  DISAPPROVED: 'disapproved',
  APPROVED: 'approved',
  IN_PROGRESS: 'in_progress',
  COMPLETED: 'completed'
} as const;

export const JOB_ORDER_STATUS = {
  PENDING: 'pending',
  ASSIGNED_MECHANIC: 'assigned_mechanic',
  ONGOING_REPAIR: 'ongoing_repair',
  REPAIRED: 'repaired'
} as const;

export const REPAIR_DONE_TYPE = {
  SIMPLE: 'simple',
  COMPLEX: 'complex',
  COMPOUND: 'compound'
} as const;

export const MAINTENANCE_TYPE = {
  PREVENTIVE: 'preventive',
  CORRECTIVE: 'corrective',
  PREVENTIVE_CORRECTIVE: 'preventive_corrective',
  INSPECTION: 'inspection',
  REPAIR: 'repair',
  SERVICE: 'service'
} as const;
export type MaintenanceTypeValue =
  (typeof MAINTENANCE_TYPE)[keyof typeof MAINTENANCE_TYPE];

// Job orders offer preventive and corrective as one choice. Plain maintenance
// records keep them separate.
export const JOB_ORDER_MAINTENANCE_TYPES = [
  MAINTENANCE_TYPE.PREVENTIVE_CORRECTIVE,
  MAINTENANCE_TYPE.INSPECTION,
  MAINTENANCE_TYPE.REPAIR,
  MAINTENANCE_TYPE.SERVICE
] as const;

export const MAINTENANCE_TYPE_LABELS: Record<MaintenanceTypeValue, string> = {
  preventive: 'Preventive',
  corrective: 'Corrective',
  preventive_corrective: 'Preventive / Corrective',
  inspection: 'Inspection',
  repair: 'Repair',
  service: 'Service'
};

export function maintenanceTypeLabel(
  value: string | null | undefined
): string | null {
  if (!value) return null;
  return (
    MAINTENANCE_TYPE_LABELS[value as MaintenanceTypeValue] ??
    value.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
  );
}

// Canonical driver status values for the new DB (snake_case), with the
// display strings the current UI renders.
export const DRIVER_STATUS_DB = ['active', 'inactive', 'on_trip'] as const;

export const DRIVER_STATUS_DISPLAY: Record<
  (typeof DRIVER_STATUS_DB)[number],
  string
> = {
  active: 'Active',
  inactive: 'Inactive',
  on_trip: 'On Trip'
};

// Schedule-item interval kind. Descriptive/UI-only — the next-due computation
// branches on the truthiness of interval_mileage / interval_months, NOT on this
// (faithful to the FE's real behavior). See modules/maintenance/next-due.ts.
export const INTERVAL_TYPE = {
  MILEAGE: 'mileage',
  TIME: 'time',
  BOTH: 'both'
} as const;

// Maintenance-tracking display status. Only 'pending' and 'completed' are ever
// persisted; 'due_soon' and 'overdue' are DERIVED on read (spec §6, ported from
// the FE's computeTrackingStatus).
export const TRACKING_STATUS = {
  PENDING: 'pending',
  DUE_SOON: 'due_soon',
  OVERDUE: 'overdue',
  COMPLETED: 'completed'
} as const;

// Tracker device lifecycle. Only `active` devices resolve to a vehicle for ingest.
export const TRACKER_DEVICE_STATUS = {
  ACTIVE: 'active',
  INACTIVE: 'inactive',
  DECOMMISSIONED: 'decommissioned'
} as const;

// A trip that has not reached a terminal state still holds its vehicle and its
// driver. Completed / cancelled / disapproved trips release both.
//
// Lives here rather than in trip-tickets because the organization module's
// archive guard needs the identical list, and two copies of "which statuses
// still hold a resource" would drift silently — an archive that wrongly
// succeeds strands a van.
export const LIVE_TRIP_STATUSES = [
  'pending_admin_approval',
  'pending_fuel_allocation_approval',
  'approved',
  'in_progress'
] as const;

// What a vehicle's GPS reports are checked for. See gps/violations.ts in the API.
export const GPS_VIOLATION_TYPE = {
  UNLOGGED_MOVEMENT: 'unlogged_movement',
  OUTSIDE_SCHEDULE: 'outside_schedule',
  SPEEDING: 'speeding'
} as const;
export type GpsViolationTypeValue =
  (typeof GPS_VIOLATION_TYPE)[keyof typeof GPS_VIOLATION_TYPE];

export const GPS_VIOLATION_LABELS: Record<GpsViolationTypeValue, string> = {
  unlogged_movement: 'No trip ticket',
  outside_schedule: 'Outside trip schedule',
  speeding: 'Over speed limit'
};

// km/h. Davao City means inside its administrative boundary.
export const SPEED_LIMITS = { insideDavao: 60, outsideDavao: 80 } as const;

// How long before its trip starts, and after it ends, a vehicle may still move.
export const TRIP_ALLOWANCE_MINUTES = 60;
