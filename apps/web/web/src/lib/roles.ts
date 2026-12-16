export type Role = 'learner' | 'facilitator' | 'manager' | 'admin' | 'dedat';

/** Where each role lands after sign-in. */
export const homeFor: Record<Role, string> = {
  learner: '/learner',
  facilitator: '/facilitator',
  manager: '/manager',
  admin: '/admin/users',
  dedat: '/register',
};
export const homeForRole = (role?: Role | null) => (role ? homeFor[role] : '/login');

export const roleLabel: Record<Role, string> = {
  learner: 'Learner', facilitator: 'Facilitator', manager: 'Manager', admin: 'Admin', dedat: 'DEDAT (read-only)',
};
