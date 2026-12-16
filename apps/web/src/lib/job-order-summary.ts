import { describeJobOrder } from '@mms/shared';

// The web's snake_case job order, summarised the same way the API titles it
// (picked services, then any additional services).
export function jobOrderSummary(order: {
  services?: string[] | null;
  incident_details?: string | null;
}): string | null {
  return describeJobOrder({
    services: order.services,
    incidentDetails: order.incident_details
  });
}

/** Everyone on a repair, for one line of text. Empty when nobody is assigned. */
export function mechanicNames(order: {
  mechanics?: { full_name: string }[];
}): string {
  return order.mechanics?.map((m) => m.full_name).join(', ') ?? '';
}
