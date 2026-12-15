/**
 * Server-trusted administrator authorization shared by Agent actions.
 * Never consult user_metadata: users can edit it themselves.
 */
export function isTrustedAdmin(user, adminEmailsValue) {
  const appMeta = user?.app_metadata || {};
  const appRoles = Array.isArray(appMeta.roles)
    ? appMeta.roles.map((value) => String(value).toLowerCase())
    : [];
  const appRole = String(appMeta.role || "").toLowerCase();
  const adminEmails = String(adminEmailsValue || "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  const verifiedEmail = Boolean(
    user?.email_confirmed_at &&
    user?.email &&
    adminEmails.includes(String(user.email).trim().toLowerCase())
  );

  return appRole === "admin" ||
    appRoles.includes("admin") ||
    appMeta.is_admin === true ||
    verifiedEmail;
}
