import GpsViolationsPage from '@/components/pages/gps-violations';
import { AdminOnly } from '@/components/shared/admin-only';
import { USER_ROLES } from '@/lib/enums';
import { createFileRoute } from '@tanstack/react-router';
import { TriangleAlert } from 'lucide-react';

export const Route = createFileRoute('/_authenticated/gps-violations')({
  component: () => (
    <AdminOnly>
      <GpsViolationsPage />
    </AdminOnly>
  ),
  staticData: {
    title: 'GPS Violations',
    icon: TriangleAlert,
    group: 'Management',
    allowedRoles: [USER_ROLES.admin]
  }
});
