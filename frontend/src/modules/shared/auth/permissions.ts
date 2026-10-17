/**
 * Declarative Policy Resource Actions and Evaluation Helpers
 */

export type StandardPermissionAction =
  | "*"
  | "project:read"
  | "project:update"
  | "project:delete"
  | "document:read"
  | "document:create"
  | "document:reindex"
  | "document:delete"
  | "member:read"
  | "member:invite"
  | "member:update_role"
  | "member:remove"
  | "rag:query"
  | "rag:export"
  | "openproject:config"
  | "openproject:sync"
  | "system:user_approve"
  | "system:user_manage"
  | "system:audit_read";

export type PermissionAction = StandardPermissionAction | (string & {});

/**
 * Checks whether a single action is permitted given a list of granted action keys and admin status.
 */
export function isActionAllowed(
  userActions: string[],
  action: PermissionAction,
  isGlobalAdmin: boolean = false
): boolean {
  if (isGlobalAdmin) return true;
  if (userActions.includes("*")) return true;
  if (userActions.includes(action)) return true;

  // Wildcard prefix matching (e.g., 'document:*' matches 'document:reindex')
  const [domain] = action.split(":");
  if (domain && userActions.includes(`${domain}:*`)) {
    return true;
  }
  return false;
}

/**
 * Checks multiple actions with either 'all' or 'any' strategy.
 */
export function evaluatePermissions(
  userActions: string[],
  requiredActions: PermissionAction | PermissionAction[],
  options: {
    match?: "all" | "any";
    isGlobalAdmin?: boolean;
  } = {}
): boolean {
  const { match = "all", isGlobalAdmin = false } = options;
  const actionsList = Array.isArray(requiredActions) ? requiredActions : [requiredActions];

  if (actionsList.length === 0) return true;

  if (match === "any") {
    return actionsList.some((act) => isActionAllowed(userActions, act, isGlobalAdmin));
  }

  return actionsList.every((act) => isActionAllowed(userActions, act, isGlobalAdmin));
}
