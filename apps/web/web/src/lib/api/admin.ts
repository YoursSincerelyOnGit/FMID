import { rpc } from './rpc';
import type { Role } from '../roles';
/** role / cohort / is_active are not writable via the table API; this RPC is the only door. */
export const adminUpdateProfile = (id: string, patch: { role?: Role; cohort_id?: string | null; is_active?: boolean }) =>
  rpc('admin_update_profile', { p_id: id, p_patch: patch });
