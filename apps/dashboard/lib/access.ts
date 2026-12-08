import {
    AdminRole,
    MANAGER_ROLES,
    ORDER_ROLES,
    STOCK_ROLES,
    hasRole,
} from '@repo/types';

/**
 * Which roles may open each dashboard page. Mirrors the API guards, which use
 * the same role groups from @repo/types; the API stays the real enforcement.
 */
const PAGE_ROLES: Record<string, readonly AdminRole[]> = {
    // Order management
    '/orders': ORDER_ROLES,
    '/clients': ORDER_ROLES,
    // Stock management
    '/products': STOCK_ROLES,
    '/categories': STOCK_ROLES,
    '/families': STOCK_ROLES,
    '/stock': STOCK_ROLES,
    '/suppliers': STOCK_ROLES,
    // Store management
    '/store': MANAGER_ROLES,
    '/offers': MANAGER_ROLES,
    '/comments': MANAGER_ROLES,
    '/faq': MANAGER_ROLES,
    '/policy': MANAGER_ROLES,
    '/pos': MANAGER_ROLES,
    // Statistics, shipping and ads
    '/statistics': MANAGER_ROLES,
    '/ads': MANAGER_ROLES,
    '/shipping': MANAGER_ROLES,
    '/tracking': MANAGER_ROLES,
    // Accounts
    '/admins': [AdminRole.SYSTEM],
};

function pageKey(pathname: string): string {
    const segment = pathname.split('/')[1];
    return segment ? `/${segment}` : '/';
}

/** Overview and profile are open to every role; unknown pages too (they 404). */
export function canAccessPath(role: AdminRole | null | undefined, pathname: string): boolean {
    const allowed = PAGE_ROLES[pageKey(pathname)];
    return allowed ? hasRole(role, allowed) : role !== null && role !== undefined;
}

/** Can create and edit catalog and stock records. */
export function canManageStock(role: AdminRole | null | undefined): boolean {
    return hasRole(role, STOCK_ROLES);
}
