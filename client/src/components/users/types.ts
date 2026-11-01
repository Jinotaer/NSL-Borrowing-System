import { z } from 'zod';
import { staffSchema } from '../../schemas';

export type StaffForm = z.infer<typeof staffSchema>;
export type SortField = 'name' | 'email' | 'role';
export type SortOrder = 'asc' | 'desc';
export type StatusFilter = 'ACTIVE' | 'PENDING' | 'DISABLED';
export type RoleFilter = '' | 'ADMIN' | 'STAFF';
