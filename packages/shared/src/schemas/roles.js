import { z } from 'zod';
import { ALL_PERMISSIONS } from '../constants/permissions.js';
import { objectId, paginationQuery } from './common.js';

/**
 * Stable identifier derived from the name ("Content Editor" → "content_editor"). Set once at
 * creation; renaming a role keeps its slug.
 */
export const toRoleSlug = (name) =>
  name
    .trim()
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '') // drop accents: "Café" → "Cafe"
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

/** Letters, numbers, spaces, hyphens and underscores; must yield a usable slug. */
export const roleName = z
  .string()
  .trim()
  .min(2, 'Role name must be at least 2 characters')
  .max(60, 'Role name must be at most 60 characters')
  .regex(/^[\p{L}\p{N}][\p{L}\p{N} _-]*$/u, 'Use letters, numbers, spaces, - and _ only')
  .refine((name) => toRoleSlug(name).length >= 2, 'Include at least two Latin letters or digits');

const description = z.string().trim().max(300, 'Description must be at most 300 characters');

// Every value must be in the shared catalogue; duplicates are rejected, not silently merged.
const permissionList = z
  .array(z.enum(ALL_PERMISSIONS, { error: 'Unknown permission' }))
  .max(ALL_PERMISSIONS.length)
  .refine((list) => new Set(list).size === list.length, 'Each permission may appear only once');

export const roleCreateBody = z.strictObject({
  name: roleName,
  description: description.optional(),
  permissions: permissionList,
});

export const roleUpdateBody = z
  .strictObject({
    name: roleName.optional(),
    description: description.optional(),
    permissions: permissionList.optional(),
  })
  .refine((body) => Object.keys(body).length > 0, 'Provide at least one field to change');

export const roleIdParams = z.strictObject({ roleId: objectId });

export const roleListQuery = paginationQuery;
