import { createFileRoute, redirect } from '@tanstack/react-router';

// The list moved onto GPS Map. Older links and notifications still land on it.
export const Route = createFileRoute('/_authenticated/gps-violations')({
  beforeLoad: ({ location }) => {
    throw redirect({
      to: '/gps-map',
      search: {
        ...(location.search as Record<string, unknown>),
        view: 'violations'
      },
      replace: true
    });
  }
});
