/**
 * Staff identity contract shared by the admin API module and the dashboard.
 *
 * `TDate` follows the same rule as the auth types: `Date` inside Nest, ISO
 * strings over the wire.
 */

/** Staff roles. Exactly one SYSTEM admin bootstraps the other accounts. */
export enum AdminRole {
    SYSTEM = 'system',
    MANAGER = 'manager',
    /** Confirmation agent: order management only. */
    AGENT = 'agent',
    /** Stock keeper: order management and stock management. */
    STOCK = 'stock',
}

/** The only roles the system admin is allowed to create. */
export type CreatableAdminRole = AdminRole.MANAGER | AdminRole.AGENT | AdminRole.STOCK;

export const CREATABLE_ADMIN_ROLES: readonly CreatableAdminRole[] = [
    AdminRole.MANAGER,
    AdminRole.AGENT,
    AdminRole.STOCK,
];

/**
 * Access groups, shared by the API guards and the dashboard navigation so
 * both sides always agree on who can open what.
 */
/** Orders and clients. */
export const ORDER_ROLES: readonly AdminRole[] = [
    AdminRole.SYSTEM,
    AdminRole.MANAGER,
    AdminRole.AGENT,
    AdminRole.STOCK,
];
/** Products, categories, families, stock and suppliers. */
export const STOCK_ROLES: readonly AdminRole[] = [AdminRole.SYSTEM, AdminRole.MANAGER, AdminRole.STOCK];
/** Store content, statistics, ads, shipping and pixels. */
export const MANAGER_ROLES: readonly AdminRole[] = [AdminRole.SYSTEM, AdminRole.MANAGER];

export function hasRole(role: AdminRole | null | undefined, allowed: readonly AdminRole[]): boolean {
    return role !== null && role !== undefined && allowed.includes(role);
}

export interface PublicAdmin<TDate = string> {
    id: string;
    username: string;
    role: AdminRole;
    isActive: boolean;
    lastLoginAt: TDate | null;
    createdAt: TDate;
    updatedAt: TDate;
}

/** Request bodies. */
export interface AdminLoginPayload {
    username: string;
    password: string;
    rememberMe?: boolean;
}

export interface CreateAdminPayload {
    username: string;
    password: string;
    /** The API rejects `system` at validation time; see CREATABLE_ADMIN_ROLES. */
    role: AdminRole;
}

export interface ChangeAdminPasswordPayload {
    currentPassword: string;
    newPassword: string;
}

/** Response bodies. */
export interface AdminLoginResponse<TDate = string> {
    admin: PublicAdmin<TDate>;
}
