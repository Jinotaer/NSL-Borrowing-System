import { z } from 'zod';
import { equipmentSchema } from '../../schemas';

export type EqForm = z.infer<typeof equipmentSchema>;
export type SortField = 'name' | 'code' | 'category';
export type SortOrder = 'asc' | 'desc';
export type StatusFilter = 'ACTIVE' | 'ARCHIVED';
