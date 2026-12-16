// src/lib/types.ts

import type {
  Enums,
  Tables,
  TablesInsert,
  TablesUpdate
} from './types/supabase';
import type { TripDateRow, TripGuideRow } from './api/trip-tickets';

export type RouteStaticData = {
  title: string;
  icon: React.ComponentType;
  group: string;
};

export type Vehicle = Tables<'vehicles'>;
export type VehicleWithBranch = Vehicle & {
  branch_name?: string;
};
export type NewVehicle = TablesInsert<'vehicles'>;
export type UpdateVehicle = TablesUpdate<'vehicles'>;

export type Driver = Tables<'drivers'> & { userId: string | null };
export type NewDriver = TablesInsert<'drivers'>;
export type UpdateDriver = TablesUpdate<'drivers'>;

export type Admin = Tables<'admins'>;
export type NewAdmin = TablesInsert<'admins'>;
export type UpdateAdmin = TablesUpdate<'admins'>;

export type BorrowRequest = Tables<'borrow_requests'>;
export type NewBorrowRequest = TablesInsert<'borrow_requests'>;
export type UpdateBorrowRequest = TablesUpdate<'borrow_requests'>;

export type Branch = Tables<'branches'>;
export type NewBranch = TablesInsert<'branches'>;
export type UpdateBranch = TablesUpdate<'branches'>;

export type FuelAllocation = Tables<'fuel_allocations'>;
export type NewFuelAllocation = TablesInsert<'fuel_allocations'>;
export type UpdateFuelAllocation = TablesUpdate<'fuel_allocations'>;

export interface JobOrderMetadata {
  maintenance_type?:
    | 'preventive'
    | 'corrective'
    | 'preventive_corrective'
    | 'inspection'
    | 'repair'
    | 'service'
    | null;
  service_location?: 'motorpool' | 'outside' | null;
  // Standard services picked from JOB_ORDER_SERVICES; incident_details holds
  // any additional services beyond the list.
  services?: string[];
}
export type JobOrder = Tables<'job_orders'> & JobOrderMetadata;
export type NewJobOrder = TablesInsert<'job_orders'> & JobOrderMetadata;
export type UpdateJobOrder = TablesUpdate<'job_orders'> & JobOrderMetadata;

export type JobOrderWithRelations = JobOrder & {
  // Everyone on the repair, in the order they were picked. `assigned_mechanic`
  // is only the first of them.
  mechanics: { id: string; full_name: string }[];
  vehicles?: {
    id: string;
    make: string;
    model: string;
    license_plate: string;
  } | null;
};

export type Maintenance = Tables<'maintenance'>;
export type NewMaintenance = TablesInsert<'maintenance'>;
export type UpdateMaintenance = TablesUpdate<'maintenance'>;

export type MaintenanceCompletionLog = Tables<'maintenance_completion_logs'>;
export type NewMaintenanceCompletionLog =
  TablesInsert<'maintenance_completion_logs'>;
export type UpdateMaintenanceCompletionLog =
  TablesUpdate<'maintenance_completion_logs'>;

export type MaintenanceScheduleItem = Tables<'maintenance_schedule_items'>;
export type NewMaintenanceScheduleItem =
  TablesInsert<'maintenance_schedule_items'>;
export type UpdateMaintenanceScheduleItem =
  TablesUpdate<'maintenance_schedule_items'>;

export type MaintenanceStandard = Tables<'maintenance_standards'>;
export type NewMaintenanceStandard = TablesInsert<'maintenance_standards'>;
export type UpdateMaintenanceStandard = TablesUpdate<'maintenance_standards'>;

export type SparePart = Tables<'spare_parts'>;
export type NewSparePart = TablesInsert<'spare_parts'>;
export type UpdateSparePart = TablesUpdate<'spare_parts'> & {
  expectedUpdatedAt?: string;
};

export type Tool = Tables<'tools'>;
export type NewTool = TablesInsert<'tools'>;
export type UpdateTool = TablesUpdate<'tools'>;

// A ticket now covers one or more non-consecutive outings — `dates` is the
// `trip_dates` rows (Tasks 2-4), not a generated column, so it is added by
// intersection rather than living in the generated `Tables<'trip_tickets'>`.
// `guides` is here for the same reason: the trip_ticket_employees join is
// newer than the generated schema file.
export type TripTicket = Tables<'trip_tickets'> & {
  dates: TripDateRow[];
  guides: TripGuideRow[];
  participant_type: 'students' | 'employees';
  participant_employee_ids: string[];
  participant_employees: TripGuideRow[];
  destination_latitude: number | null;
  destination_longitude: number | null;
};
export type NewTripTicket = TablesInsert<'trip_tickets'> & {
  participantType?: 'students' | 'employees';
  participantEmployeeIds?: string[];
  destination_latitude?: number | null;
  destination_longitude?: number | null;
  /** Outgoing create/update shape: already camelCase, passed straight through
   *  to the request body (see mapCreateBody/mapUpdateBody). Optional — the
   *  legacy start_ts/end_ts pair below still works on its own. */
  dates?: { startTs: string; endTs: string }[];
  /** Employee guide IDs. Student trips require at least one guide. */
  guideIds: string[];
};
export type UpdateTripTicket = TablesUpdate<'trip_tickets'> & {
  participant_type?: 'students' | 'employees';
  participant_employee_ids?: string[];
  guide_ids?: string[];
  destination_latitude?: number | null;
  destination_longitude?: number | null;
};

export type TripTicketWithRelations = TripTicket & {
  branches: Branch | null;
  drivers: Driver | null;
  vehicles: Vehicle | null;
  fuel_allocations: FuelAllocation[];
};

export type VehicleMaintenanceTracking = Tables<'vehicle_maintenance_tracking'>;
export type NewVehicleMaintenanceTracking =
  TablesInsert<'vehicle_maintenance_tracking'>;
export type UpdateVehicleMaintenanceTracking =
  TablesUpdate<'vehicle_maintenance_tracking'>;

export type UserRole = Tables<'user_roles'>;
export type NewUserRole = TablesInsert<'user_roles'>;
export type UpdateUserRole = TablesUpdate<'user_roles'>;

export type UserProfile = Tables<'user_profiles'>;
export type NewUserProfile = TablesInsert<'user_profiles'>;
export type UpdateUserProfile = TablesUpdate<'user_profiles'>;

export type UserProfileData = UserProfile & {
  role?: string;
  branch_name?: string;
  roles_detailed?: Array<{
    id: string | null;
    name: string;
    source: string;
  }> | null;
};

export type Role = Tables<'roles'>;
export type NewRole = TablesInsert<'roles'>;
export type UpdateRole = TablesUpdate<'roles'>;

export type AppRole = Enums<'app_role'>;

// Replaces @supabase/supabase-js User — the app's synthetic auth user shape.
export interface AppUser {
  id: string;
  email: string;
  user_metadata: {
    full_name?: string;
    role?: string;
    role_id?: string;
    branch_id?: string | null;
    avatar_url?: string | null;
  };
}

/**
 * User metadata type for the app's auth user_metadata
 */
export type UserMetadata = AppUser['user_metadata'];

/**
 * Extended User type with properly typed user_metadata
 */
export type ExtendedUser = AppUser;
