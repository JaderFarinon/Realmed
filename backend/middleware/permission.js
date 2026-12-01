const DEFAULT_DENIED_MESSAGE = "Usuário sem permissão a essa função";

const ROLE_LEVEL = {
  masteradmin: 3,
  admin: 2,
  cac_coord: 2,
  cac: 1,
  secretaria: 1,
  user: 1,
  doctor: 1,
  nurse: 1,
  pharmacist: 1,
  patient: 0,
};

const normalizeRoleValue = (role) => {
  if (typeof role !== "string") {
    return null;
  }

  const trimmed = role.trim();

  if (!trimmed) {
    return null;
  }

  return trimmed.toLowerCase();
};

const normalizeRoles = (roles) => {
  if (!roles) return [];

  const toNormalize = Array.isArray(roles) ? roles : [roles];

  return toNormalize
    .map((role) => normalizeRoleValue(role))
    .filter((role) => role !== null);
};

const permissionMiddleware = (allowedRoles) => async (req, res, next) => {
  try {
    await refreshRole(req);
  } catch {
    return res
      .status(500)
      .json({ error: "Não foi possível validar o usuário." });
  }
  const normalizedAllowedRoles = normalizeRoles(allowedRoles);
  const normalizedUserRole = normalizeRoleValue(req.user?.role);

  if (!normalizedUserRole) {
    return res
      .status(403)
      .json({ error: DEFAULT_DENIED_MESSAGE, code: "PERMISSION_DENIED" });
  }

  req.user.role = normalizedUserRole;

  if (
    normalizedAllowedRoles.length > 0 &&
    normalizedAllowedRoles.includes(normalizedUserRole) === false
  ) {
    return res
      .status(403)
      .json({ error: DEFAULT_DENIED_MESSAGE, code: "PERMISSION_DENIED" });
  }

  return next();
};

const canManageRole = (currentRole, targetRole) => {
  const normalizedCurrentRole = normalizeRoleValue(currentRole);
  const normalizedTargetRole = normalizeRoleValue(targetRole);

  if (!normalizedCurrentRole || !normalizedTargetRole) return false;

  if (normalizedCurrentRole === "masteradmin") {
    return true;
  }

  if (normalizedCurrentRole === "admin") {
    return normalizedTargetRole !== "masteradmin";
  }

  if (normalizedCurrentRole === "cac_coord") {
    return (
      normalizedTargetRole === "cac" || normalizedTargetRole === "secretaria"
    );
  }

  const currentLevel = ROLE_LEVEL[normalizedCurrentRole] ?? -1;
  const targetLevel = ROLE_LEVEL[normalizedTargetRole] ?? -1;

  return currentLevel > targetLevel;
};

const db = require("../db");
async function refreshRole(req) {
  if (req.realmedRoleLoaded) return;
  const [rows] = await db.query(
    "SELECT role, status, account_type, supplier_id FROM users WHERE id = ? LIMIT 1",
    [req.user.id],
  );
  req.user.role =
    rows[0]?.status === "active" ? normalizeRoleValue(rows[0].role) : null;
  req.user.accountType = rows[0]?.account_type || "STAFF";
  req.user.supplierId = rows[0]?.supplier_id || null;
  req.realmedRoleLoaded = true;
}
const modulePermission =
  (moduleKey, action = "view") =>
  async (req, res, next) => {
    const column = {
      view: "can_view",
      create: "can_create",
      edit: "can_edit",
      delete: "can_delete",
    }[action];
    if (!column)
      return res.status(500).json({ error: "Ação de permissão inválida." });
    if (["SUPPLIER", "API"].includes(req.user?.accountType))
      return res.status(403).json({ error: DEFAULT_DENIED_MESSAGE, code: "PERMISSION_DENIED" });
    // With the staff matrix disabled, internal accounts keep the historical bypass.
    // Supplier JWTs never use this bypass and account type is immutable.
    if (process.env.PERMISSIONS_ENABLED === "false") return next();
    try {
      await refreshRole(req);
      // Supplier accounts are intentionally isolated from every internal module,
      // including installations where the staff permission matrix is disabled.
      if (["SUPPLIER", "API"].includes(req.user.accountType))
        return res.status(403).json({ error: DEFAULT_DENIED_MESSAGE, code: "PERMISSION_DENIED" });
      // Authentication is still enforced by each router before this middleware.
      // Module authorization is feature-flagged only for internal staff accounts.
      if (process.env.PERMISSIONS_ENABLED === "false") return next();
      if (["admin", "masteradmin"].includes(req.user.role)) return next();
      if (!req.user.role)
        return res.status(401).json({ error: "Usuário inativo." });
      const [rows] = await db.query(
        `SELECT ${column} AS allowed, can_view FROM user_permissions WHERE user_id = ? AND module_key = ? LIMIT 1`,
        [req.user.id, moduleKey],
      );
      if (!rows[0]?.allowed || !rows[0]?.can_view)
        return res
          .status(403)
          .json({ error: DEFAULT_DENIED_MESSAGE, code: "PERMISSION_DENIED" });
      return next();
    } catch (error) {
      console.error("[Permissões] Falha ao validar módulo:", error);
      return res
        .status(500)
        .json({ error: "Não foi possível validar a permissão." });
    }
  };

const modulePermissionAny = (modules) => async (req, res, next) => {
  try {
    if (["SUPPLIER", "API"].includes(req.user?.accountType))
      return res.status(403).json({ error: DEFAULT_DENIED_MESSAGE, code: "PERMISSION_DENIED" });
    if (process.env.PERMISSIONS_ENABLED === "false") {
      req.realmedAllowedModules = modules.map((m) => m[0]);
      return next();
    }
    await refreshRole(req);
    if (["SUPPLIER", "API"].includes(req.user.accountType))
      return res.status(403).json({ error: DEFAULT_DENIED_MESSAGE, code: "PERMISSION_DENIED" });
    if (
      process.env.PERMISSIONS_ENABLED === "false" ||
      ["admin", "masteradmin"].includes(req.user.role)
    ) {
      req.realmedAllowedModules = modules.map((m) => m[0]);
      return next();
    }
    if (!req.user.role)
      return res.status(401).json({ error: "Usuário inativo." });
    const columns = {
      view: "can_view",
      create: "can_create",
      edit: "can_edit",
      delete: "can_delete",
    };
    const [rows] = await db.query(
      "SELECT module_key,can_view,can_create,can_edit,can_delete FROM user_permissions WHERE user_id = ?",
      [req.user.id],
    );
    req.realmedAllowedModules = modules
      .filter(([key, action]) =>
        rows.some(
          (r) => r.module_key === key && r.can_view && r[columns[action]],
        ),
      )
      .map((m) => m[0]);
    if (req.realmedAllowedModules.length) return next();
    return res
      .status(403)
      .json({ error: DEFAULT_DENIED_MESSAGE, code: "PERMISSION_DENIED" });
  } catch {
    return res
      .status(500)
      .json({ error: "Não foi possível validar a permissão." });
  }
};
module.exports = {
  modulePermissionAny,
  permissionMiddleware,
  canManageRole,
  ROLE_LEVEL,
  normalizeRoleValue,
  modulePermission,
};
