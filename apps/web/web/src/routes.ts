import type { ComponentType } from 'react';
import type { Role } from './lib/roles';
import { features } from './lib/env';

export type AppRoute = {
  path: string; title: string; roles: Role[]; nav: boolean;
  navRoles?: Role[];                          // who sees it in the tab bar (default: everyone in `roles`)
  titleFor?: Partial<Record<Role, string>>;   // a different tab label for some roles
  devOnly?: boolean;   // only exists in the dev (beta) build, see lib/env.ts
  load: () => Promise<{ default: ComponentType }>;
};
const ALL: Role[] = ['learner', 'facilitator', 'manager', 'admin', 'dedat'];

/** Single source of truth for pages: routing, nav and role gates all read this. */
const allRoutes: AppRoute[] = [
  { path: '/learner', title: 'Today', roles: ['learner'], nav: true, load: () => import('./pages/learner/LearnerToday') },
  { path: '/learner/attendance', title: 'My Attendance', roles: ['learner'], nav: true, load: () => import('./pages/learner/LearnerAttendance') },
  { path: '/learner/leave', title: 'My Leave', roles: ['learner'], nav: true, load: () => import('./pages/learner/LearnerLeave') },
  { path: '/learner/issues', title: 'Report an Issue', roles: ['learner'], nav: true, load: () => import('./pages/learner/LearnerIssues') },
  // One page for facilitators: Today and upcoming, Schedule, Register and Insights are tabs inside it (?tab=).
  { path: '/facilitator', title: 'Sessions', roles: ['facilitator'], nav: true, load: () => import('./pages/facilitator/FacilitatorSessions') },
  { path: '/sessions/:id', title: 'Session Roster', roles: ['facilitator', 'manager', 'admin', 'dedat'], nav: false, load: () => import('./pages/shared/SessionRoster') },
  { path: '/manager', title: 'Dashboard', roles: ['manager'], nav: true, load: () => import('./pages/manager/ManagerDashboard') },
  { path: '/manager/leave', title: 'Leave Approvals', roles: ['manager', 'admin'], nav: true, load: () => import('./pages/manager/ManagerLeave') },
  { path: '/manager/issues', title: 'Issues', roles: ['manager', 'admin'], nav: true, load: () => import('./pages/manager/ManagerIssues') },
  // Register and Sign-off share one page: a list of cohorts, then Register / Approvals / Sign-off tabs for the chosen cohort.
  // Facilitators are allowed here only so the page can send them to their own Register tab (no tab for them).
  { path: '/register', title: 'Register', titleFor: { manager: 'Register and Sign-off', admin: 'Register and Sign-off' }, roles: ['facilitator', 'manager', 'admin', 'dedat'], navRoles: ['manager', 'admin', 'dedat'], nav: true, load: () => import('./pages/register/CohortRegister') },
  { path: '/register/:cohortId', title: 'Register', roles: ['facilitator', 'manager', 'admin', 'dedat'], nav: false, load: () => import('./pages/register/CohortRegister') },
  { path: '/register/learners/:id', title: 'Learner History', roles: ['manager', 'admin', 'dedat'], nav: false, load: () => import('./pages/register/LearnerHistory') },
  { path: '/reports', title: 'Reports & Export', roles: ['manager', 'admin', 'dedat'], nav: true, load: () => import('./pages/register/Reports') },
  { path: '/admin/users', title: 'Users', roles: ['admin'], nav: true, load: () => import('./pages/admin/AdminUsers') },
  { path: '/admin/cohorts', title: 'Cohorts', roles: ['admin'], nav: true, load: () => import('./pages/admin/AdminCohorts') },
  // Locations and WIL placements are managed from the manager dashboard; admins keep the full pages.
  { path: '/locations', title: 'Locations', roles: ['admin'], nav: true, load: () => import('./pages/admin/AdminLocations') },
  { path: '/admin/placements', title: 'WIL Placements', roles: ['admin'], nav: true, load: () => import('./pages/admin/AdminPlacements') },
  { path: '/admin/leave', title: 'Leave Settings', roles: ['admin'], nav: true, load: () => import('./pages/admin/AdminLeaveSettings') },
  // Dev-only page. The inline comparison lets the bundler drop the import (and the whole page) from production builds.
  ...(import.meta.env.VITE_APP_ENV === 'dev'
    ? [{ path: '/beta', title: 'Beta Guide', roles: ALL, nav: true, devOnly: true, load: () => import('./pages/beta/BetaGuide') } satisfies AppRoute]
    : []),
];

/** Production builds simply do not contain dev-only pages: they cannot be reached, not even by URL. */
export const routes: AppRoute[] = allRoutes.filter((r) => !r.devOnly || features.betaGuide);
