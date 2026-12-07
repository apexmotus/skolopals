import type { AppRole } from "./database.types";

export type InvitableUserRole = "tutor" | "parent" | "learner" | "admin";

/** Client-app role priority: never returns "/admin" because /admin does not exist in apps/client. */
const CLIENT_HOME: Array<[AppRole, string]> = [
  ["tutor", "/tutor"],
  ["parent", "/parent"],
  ["learner", "/learner"],
];

export function clientHomeFor(roles: readonly AppRole[]): string {
  return CLIENT_HOME.find(([role]) => roles.includes(role))?.[1] ?? "/";
}

export function isSuperAdminRole(roles: readonly (AppRole | string)[]): boolean {
  return roles.includes("superadmin");
}

export function isAdminRole(roles: readonly (AppRole | string)[]): boolean {
  return roles.includes("admin") || roles.includes("superadmin");
}

/**
 * Roles that a caller on the Admin dashboard is permitted to assign when adding a new user.
 * - Regular admins: tutor, parent (never sees or assigns "admin" or "superadmin").
 * - Super admins: tutor, parent, admin (never assigns "superadmin").
 * Never "learner": a learner's login is set up by their parent from the Student ID, so it is
 * always linked to its learner. An existing learner account keeps its role (see the edit form).
 */
export function assignableRolesFor(roles: readonly (AppRole | string)[]): InvitableUserRole[] {
  if (isSuperAdminRole(roles)) {
    return ["tutor", "parent", "admin"];
  }
  if (isAdminRole(roles)) {
    return ["tutor", "parent"];
  }
  return [];
}
