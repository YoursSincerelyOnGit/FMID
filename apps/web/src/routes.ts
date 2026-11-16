import type { ComponentType } from 'react';
import type { Role } from './lib/roles';

export type AppRoute = {
  path: string; title: string; roles: Role[]; nav: boolean;
  load: () => Promise<{ default: ComponentType }>;
};
const ALL: Role[] = ['learner', 'facilitator', 'manager', 'admin', 'dedat'];

/** Single source of truth for pages: routing, nav and role gates all read this. */
export const routes: AppRoute[] = [
  { path: '/learner', title: 'Today', roles: ['learner'], nav: true, load: () => import('./pages/learner/LearnerToday') },
  { path: '/learner/attendance', title: 'My Attendance', roles: ['learner'], nav: true, load: () => import('./pages/learner/LearnerAttendance') },
  { path: '/learner/leave', title: 'My Leave', roles: ['learner'], nav: true, load: () => import('./pages/learner/LearnerLeave') },
  { path: '/learner/issues', title: 'Report an Issue', roles: ['learner'], nav: true, load: () => import('./pages/learner/LearnerIssues') },
  { path: '/facilitator', title: "Today's Sessions", roles: ['facilitator'], nav: true, load: () => import('./pages/facilitator/FacilitatorToday') },
  { path: '/facilitator/schedule', title: 'Schedule', roles: ['facilitator'], nav: true, load: () => import('./pages/facilitator/FacilitatorSchedule') },
  { path: '/sessions/:id', title: 'Session Roster', roles: ['facilitator', 'manager', 'admin', 'dedat'], nav: false, load: () => import('./pages/shared/SessionRoster') },
  { path: '/manager', title: 'Dashboard', roles: ['manager'], nav: true, load: () => import('./pages/manager/ManagerDashboard') },
  { path: '/manager/signoff', title: 'Sign-off', roles: ['manager', 'admin'], nav: true, load: () => import('./pages/manager/ManagerSignoff') },
  { path: '/manager/leave', title: 'Leave Approvals', roles: ['manager', 'admin'], nav: true, load: () => import('./pages/manager/ManagerLeave') },
  { path: '/manager/issues', title: 'Issues', roles: ['manager', 'admin'], nav: true, load: () => import('./pages/manager/ManagerIssues') },
  { path: '/register', title: 'Register', roles: ['facilitator', 'manager', 'admin', 'dedat'], nav: true, load: () => import('./pages/register/CohortRegister') },
  { path: '/register/learners/:id', title: 'Learner History', roles: ['manager', 'admin', 'dedat'], nav: false, load: () => import('./pages/register/LearnerHistory') },
  { path: '/reports', title: 'Reports & Export', roles: ['manager', 'admin', 'dedat'], nav: true, load: () => import('./pages/register/Reports') },
  { path: '/admin/users', title: 'Users', roles: ['admin'], nav: true, load: () => import('./pages/admin/AdminUsers') },
  { path: '/admin/cohorts', title: 'Cohorts', roles: ['admin'], nav: true, load: () => import('./pages/admin/AdminCohorts') },
  { path: '/admin/locations', title: 'Locations', roles: ['admin', 'manager'], nav: true, load: () => import('./pages/admin/AdminLocations') },
  { path: '/admin/placements', title: 'WIL Placements', roles: ['admin', 'manager'], nav: true, load: () => import('./pages/admin/AdminPlacements') },
  { path: '/admin/leave', title: 'Leave Settings', roles: ['admin'], nav: true, load: () => import('./pages/admin/AdminLeaveSettings') },
  { path: '/beta', title: 'Beta Guide', roles: ALL, nav: true, load: () => import('./pages/beta/BetaGuide') },
];
