import { admin } from "better-auth/plugins/admin";

/**
 * Better Auth's admin plugin, for one thing: a banned user can't sign in.
 *
 * Its routes are left out. They set roles and passwords and sign in as other people, and they
 * decide who may by a role in the database. We decide that in `Permissions.ts`.
 */
export const banOnly = { ...admin(), endpoints: {} };
