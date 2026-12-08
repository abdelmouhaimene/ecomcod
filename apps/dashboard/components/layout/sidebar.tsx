'use client';

import { useEffect, useState } from 'react';
import type { FocusEvent, MouseEvent, ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from '../providers/auth-provider';
import { useDashboard } from '../providers/dashboard-provider';
import { canAccessPath } from '../../lib/access';
import type { TranslationKey } from '../../lib/i18n';

interface NavLinkItem {
    kind: 'link';
    href: string;
    labelKey: TranslationKey;
    icon: ReactNode;
}

interface NavGroupItem {
    kind: 'group';
    id: string;
    labelKey: TranslationKey;
    icon: ReactNode;
    children: NavLinkItem[];
}

type NavEntry = NavLinkItem | NavGroupItem;

/** Who sees a link comes from lib/access.ts, the same rules the pages use. */
function link(href: string, labelKey: TranslationKey, icon: ReactNode): NavLinkItem {
    return { kind: 'link', href, labelKey, icon };
}

const icons = {
    overview: (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 10.5 12 4l8 6.5V20h-6v-6h-4v6H4z" />
        </svg>
    ),
    orders: (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 4h12l1 4H5zM5 8h14v11.5H5z" />
            <path d="M9 12h6M9 15.5h4" />
        </svg>
    ),
    clients: (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="9" cy="8" r="3.2" />
            <path d="M3.5 19a5.5 5.5 0 0 1 11 0M16 5.2a3.2 3.2 0 0 1 0 6M17 14.2a5.5 5.5 0 0 1 3.5 4.8" />
        </svg>
    ),
    products: (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5z" />
            <path d="M3.5 7.5 12 12l8.5-4.5M12 12v9" />
        </svg>
    ),
    categories: (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 5h6v6H4zM14 5h6v6h-6zM4 14h6v5H4zM14 14h6v5h-6z" />
        </svg>
    ),
    families: (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="6" cy="6" r="2.2" />
            <circle cx="18" cy="6" r="2.2" />
            <circle cx="12" cy="18" r="2.2" />
            <path d="M7.8 7.6 10.6 16M16.2 7.6 13.4 16M8.2 6h7.6" />
        </svg>
    ),
    stock: (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M3.5 8.5 12 4l8.5 4.5v7L12 20l-8.5-4.5z" />
            <path d="M3.5 8.5 12 13l8.5-4.5M12 13v7M7.5 6.2l8.5 4.5" />
        </svg>
    ),
    suppliers: (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M3.5 8.5 12 4l8.5 4.5v7L12 20l-8.5-4.5z" />
            <path d="M7.5 10.5h9M7.5 13.5h5" />
        </svg>
    ),
    warehouse: (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M3 9.5 12 4l9 5.5V20H3z" />
            <path d="M7 20v-7h10v7M7 16.5h10" />
        </svg>
    ),
    store: (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M3.5 9.5 5.5 4h13l2 5.5v10h-17z" />
            <path d="M3.5 9.5h17M8 19.5v-6h8v6M8.5 9.5V7h7v2.5" />
        </svg>
    ),
    storefront: (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 9h16l-1.5-5h-13zM5 9v11h14V9" />
            <path d="M4 9a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0A2.7 2.7 0 0 0 20 9M10 20v-5h4v5" />
        </svg>
    ),
    offers: (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M20 12 12 20 4 12V4h8z" />
            <circle cx="8.5" cy="8.5" r="1.4" />
        </svg>
    ),
    comments: (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 5h7v7H8l-3 3v-3H4zM14 5h6v7h-3l-3 3v-3h-1z" />
        </svg>
    ),
    faq: (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="8.5" />
            <path d="M9.5 9.2a2.6 2.6 0 0 1 5 .9c0 1.8-2.5 2-2.5 3.7M12 17h.01" />
        </svg>
    ),
    policy: (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 3.5h8l4 4v13H6z" />
            <path d="M14 3.5v4h4M9 12h6M9 15.5h5" />
        </svg>
    ),
    statistics: (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 20h16" />
            <path d="M6.5 16.5v-5M11 16.5V7M15.5 16.5v-7M20 16.5V4.5" />
        </svg>
    ),
    pie: (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 3.5a8.5 8.5 0 1 0 8.5 8.5H12z" />
            <path d="M15 3.8A8.5 8.5 0 0 1 20.2 9H15z" />
        </svg>
    ),
    adSpend: (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 9.5v5h3l6 4.5v-14L7 9.5z" />
            <path d="M16.5 9a4 4 0 0 1 0 6M19 6.5a7.5 7.5 0 0 1 0 11" />
        </svg>
    ),
    shipping: (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M3 6.5h11v9H3zM14 9.5h4l3 3v3h-7z" />
            <circle cx="7" cy="17.5" r="1.8" />
            <circle cx="17" cy="17.5" r="1.8" />
        </svg>
    ),
    tracking: (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 19.5V5M4 19.5h16" />
            <path d="m7.5 15 4-4.5 3 3L20 7" />
            <path d="M16 7h4v4" />
        </svg>
    ),
    admins: (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M16 20v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 18.5V20M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M20 20v-1.5a3.5 3.5 0 0 0-2.6-3.4M16 4.2a3.5 3.5 0 0 1 0 6.6" />
        </svg>
    ),
    profile: (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="5" y="10" width="14" height="10" rx="2" />
            <path d="M8 10V7a4 4 0 0 1 8 0v3" />
        </svg>
    ),
};

const navEntries: NavEntry[] = [
    link('/', 'navOverview', icons.overview),
    {
        kind: 'group',
        id: 'orders',
        labelKey: 'navGroupOrders',
        icon: icons.orders,
        children: [link('/orders', 'navOrders', icons.orders), link('/clients', 'navClients', icons.clients)],
    },
    {
        kind: 'group',
        id: 'stock',
        labelKey: 'navGroupStock',
        icon: icons.warehouse,
        children: [
            link('/products', 'navProducts', icons.products),
            link('/categories', 'navCategories', icons.categories),
            link('/families', 'navFamilies', icons.families),
            link('/stock', 'navStock', icons.stock),
            link('/suppliers', 'navSuppliers', icons.suppliers),
        ],
    },
    {
        kind: 'group',
        id: 'store',
        labelKey: 'navGroupStore',
        icon: icons.store,
        children: [
            link('/store', 'navStore', icons.storefront),
            link('/offers', 'navOffers', icons.offers),
            link('/comments', 'navComments', icons.comments),
            link('/faq', 'navFaq', icons.faq),
            link('/policy', 'navPolicy', icons.policy),
        ],
    },
    {
        kind: 'group',
        id: 'statistics',
        labelKey: 'navGroupStatistics',
        icon: icons.pie,
        children: [
            link('/statistics', 'navStatistics', icons.statistics),
            link('/ads', 'navAds', icons.adSpend),
        ],
    },
    link('/shipping', 'navShipping', icons.shipping),
    link('/tracking', 'navTracking', icons.tracking),
    link('/admins', 'navAdmins', icons.admins),
    link('/profile', 'navProfile', icons.profile),
];

const COLLAPSED_KEY = 'dashboard-sidebar-collapsed';
const NARROW_QUERY = '(max-width: 900px)';
const PHONE_QUERY = '(max-width: 640px)';

function initials(username: string): string {
    return username.slice(0, 2).toUpperCase();
}

function isActivePath(pathname: string, href: string): boolean {
    return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
}

interface Tooltip {
    label: string;
    top: number;
}

export interface SidebarProps {
    collapsed: boolean;
    /** Narrow screens always show the icon rail, phones a drawer; the toggle is hidden there. */
    forced: boolean;
    onToggle: () => void;
}

export interface SidebarState extends SidebarProps {
    /** Phones: the sidebar is an off-canvas drawer opened from the topbar. */
    mobile: boolean;
    drawerOpen: boolean;
    setDrawerOpen: (open: boolean) => void;
}

export function Sidebar({ collapsed, forced, onToggle }: SidebarProps): React.JSX.Element {
    const { admin, logout } = useAuth();
    const { t } = useDashboard();
    const pathname = usePathname();
    const [isLoggingOut, setIsLoggingOut] = useState(false);
    const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
    const [tooltip, setTooltip] = useState<Tooltip | null>(null);

    const handleLogout = async () => {
        setIsLoggingOut(true);
        try {
            await logout();
        } finally {
            setIsLoggingOut(false);
        }
    };

    const allowed = (item: NavLinkItem) => canAccessPath(admin?.role, item.href);

    // A group shows when at least one of its pages is open to this role.
    const visibleEntries = navEntries
        .map((entry) =>
            entry.kind === 'group' ? { ...entry, children: entry.children.filter(allowed) } : entry,
        )
        .filter((entry) => (entry.kind === 'link' ? allowed(entry) : entry.children.length > 0));

    // Open the group that holds the current page whenever the route changes.
    useEffect(() => {
        const current = navEntries.find(
            (entry) =>
                entry.kind === 'group' &&
                entry.children.some((child) => isActivePath(pathname, child.href)),
        );
        if (current && current.kind === 'group') {
            setOpenGroups((groups) => (groups[current.id] ? groups : { ...groups, [current.id]: true }));
        }
    }, [pathname]);

    useEffect(() => {
        if (!collapsed) setTooltip(null);
    }, [collapsed]);

    const showTooltip = (label: string) => (event: MouseEvent<HTMLElement> | FocusEvent<HTMLElement>) => {
        if (!collapsed) return;
        const rect = event.currentTarget.getBoundingClientRect();
        setTooltip({ label, top: rect.top + rect.height / 2 });
    };
    const hideTooltip = () => setTooltip(null);

    const renderLink = (item: NavLinkItem, nested = false) => {
        const active = isActivePath(pathname, item.href);
        const label = t(item.labelKey);
        return (
            <li key={item.href}>
                <Link
                    href={item.href}
                    className={`nav-link${nested ? ' nested' : ''}${active ? ' active' : ''}`}
                    aria-current={active ? 'page' : undefined}
                    aria-label={collapsed ? label : undefined}
                    onMouseEnter={showTooltip(label)}
                    onMouseLeave={hideTooltip}
                    onFocus={showTooltip(label)}
                    onBlur={hideTooltip}
                >
                    <span className="nav-icon">{item.icon}</span>
                    <span className="nav-label">{label}</span>
                </Link>
            </li>
        );
    };

    return (
        <aside className="sidebar">
            <div className="sidebar-brand">
                <span className="brand-mark" aria-hidden="true">EC</span>
                <span className="brand-copy">
                    <strong className="brand-name">{t('appName')}</strong>
                    <span className="brand-subtitle">{t('appSubtitle')}</span>
                </span>
            </div>

            {!forced ? (
                <button
                    type="button"
                    className="sidebar-toggle"
                    onClick={onToggle}
                    aria-label={collapsed ? t('expandSidebar') : t('collapseSidebar')}
                    aria-expanded={!collapsed}
                    title={collapsed ? t('expandSidebar') : t('collapseSidebar')}
                >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="m14.5 6-6 6 6 6" />
                    </svg>
                </button>
            ) : null}

            <nav className="sidebar-nav" aria-label={t('appName')} onScroll={hideTooltip}>
                <ul className="nav-list">
                    {visibleEntries.map((entry) => {
                        if (entry.kind === 'link') return renderLink(entry);

                        const label = t(entry.labelKey);
                        const groupActive = entry.children.some((child) =>
                            isActivePath(pathname, child.href),
                        );
                        // The icon rail lists every page, so groups are always open there.
                        const open = collapsed || Boolean(openGroups[entry.id]);
                        const panelId = `nav-group-${entry.id}`;

                        return (
                            <li key={entry.id} className={`nav-group${open ? ' open' : ''}`}>
                                <button
                                    type="button"
                                    className={`nav-link nav-group-toggle${groupActive ? ' group-active' : ''}`}
                                    aria-expanded={open}
                                    aria-controls={panelId}
                                    onClick={() =>
                                        setOpenGroups((groups) => ({ ...groups, [entry.id]: !groups[entry.id] }))
                                    }
                                >
                                    <span className="nav-icon">{entry.icon}</span>
                                    <span className="nav-label">{label}</span>
                                    <span className="nav-chevron" aria-hidden="true">
                                        <svg viewBox="0 0 24 24">
                                            <path d="m6 9 6 6 6-6" />
                                        </svg>
                                    </span>
                                </button>
                                <ul className="nav-sublist" id={panelId} hidden={!open}>
                                    {entry.children.map((child) => renderLink(child, true))}
                                </ul>
                            </li>
                        );
                    })}
                </ul>
            </nav>

            <div className="sidebar-footer">
                <div className="sidebar-profile">
                    {admin ? (
                        <div className="sidebar-admin">
                            <span className="avatar" aria-hidden="true">
                                {initials(admin.username)}
                            </span>
                            <span className="admin-meta">
                                <strong className="admin-name">{admin.username}</strong>
                                <span className="admin-role">
                                    {t(`role${admin.role.charAt(0).toUpperCase()}${admin.role.slice(1)}` as TranslationKey)}
                                </span>
                            </span>
                        </div>
                    ) : null}
                    <button
                        type="button"
                        className="logout-button"
                        onClick={() => void handleLogout()}
                        disabled={isLoggingOut}
                        onMouseEnter={showTooltip(t('logout'))}
                        onMouseLeave={hideTooltip}
                        onFocus={showTooltip(t('logout'))}
                        onBlur={hideTooltip}
                        aria-label={isLoggingOut ? t('loggingOut') : t('logout')}
                    >
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
                        </svg>
                        <span className="nav-label">
                            {isLoggingOut ? t('loggingOut') : t('logout')}
                        </span>
                    </button>
                </div>
            </div>

            {collapsed && tooltip ? (
                <span className="sidebar-tooltip" role="tooltip" style={{ top: tooltip.top }}>
                    {tooltip.label}
                </span>
            ) : null}
        </aside>
    );
}

/** Collapsed state for the shell: saved choice on wide screens, icon rail on narrow ones. */
export function useSidebarState(): SidebarState {
    const [userCollapsed, setUserCollapsed] = useState(false);
    const [narrow, setNarrow] = useState(false);
    const [mobile, setMobile] = useState(false);
    const [drawerOpen, setDrawerOpen] = useState(false);

    useEffect(() => {
        try {
            setUserCollapsed(window.localStorage.getItem(COLLAPSED_KEY) === '1');
        } catch {
            // Storage can be unavailable in private browsing; start expanded.
        }

        const narrowQuery = window.matchMedia(NARROW_QUERY);
        const phoneQuery = window.matchMedia(PHONE_QUERY);
        const update = () => {
            setNarrow(narrowQuery.matches);
            setMobile(phoneQuery.matches);
            if (!phoneQuery.matches) setDrawerOpen(false);
        };
        update();
        narrowQuery.addEventListener('change', update);
        phoneQuery.addEventListener('change', update);
        return () => {
            narrowQuery.removeEventListener('change', update);
            phoneQuery.removeEventListener('change', update);
        };
    }, []);

    // Escape closes the drawer.
    useEffect(() => {
        if (!drawerOpen) return;
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setDrawerOpen(false);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [drawerOpen]);

    const onToggle = () => {
        setUserCollapsed((current) => {
            const next = !current;
            try {
                window.localStorage.setItem(COLLAPSED_KEY, next ? '1' : '0');
            } catch {
                // The choice still applies for this page view.
            }
            return next;
        });
    };

    return {
        // The phone drawer always shows full labels.
        collapsed: !mobile && (narrow || userCollapsed),
        forced: narrow,
        onToggle,
        mobile,
        drawerOpen,
        setDrawerOpen,
    };
}
