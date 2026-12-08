'use client';

import { usePathname } from 'next/navigation';
import { useAuth } from '../providers/auth-provider';
import { useDashboard } from '../providers/dashboard-provider';
import { PreferenceControls } from './preference-controls';
import type { TranslationKey } from '../../lib/i18n';

const PAGE_TITLES: Record<string, TranslationKey> = {
    '/orders': 'navOrders',
    '/clients': 'navClients',
    '/products': 'navProducts',
    '/categories': 'navCategories',
    '/families': 'navFamilies',
    '/stock': 'navStock',
    '/suppliers': 'navSuppliers',
    '/store': 'navStore',
    '/offers': 'navOffers',
    '/comments': 'navComments',
    '/faq': 'navFaq',
    '/policy': 'navPolicy',
    '/statistics': 'navStatistics',
    '/ads': 'navAds',
    '/shipping': 'navShipping',
    '/tracking': 'navTracking',
    '/pos': 'navPos',
    '/admins': 'navAdmins',
    '/profile': 'navProfile',
};

function titleForPath(pathname: string): TranslationKey {
    return PAGE_TITLES[pathname] ?? 'navOverview';
}

function initials(username: string): string {
    return username.slice(0, 2).toUpperCase();
}

interface TopbarProps {
    /** Phones only: opens the sidebar drawer. */
    onOpenMenu?: () => void;
    menuOpen?: boolean;
}

export function Topbar({ onOpenMenu, menuOpen = false }: TopbarProps): React.JSX.Element {
    const { admin } = useAuth();
    const { t } = useDashboard();
    const pathname = usePathname();
    const titleKey = titleForPath(pathname);

    return (
        <header className="topbar">
            {onOpenMenu ? (
                <button
                    type="button"
                    className="topbar-menu-button"
                    onClick={onOpenMenu}
                    aria-label={t('openMenu')}
                    aria-expanded={menuOpen}
                >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M4 7h16M4 12h16M4 17h16" />
                    </svg>
                </button>
            ) : null}
            <div className="topbar-heading">
                <span className="topbar-eyebrow">{t('appName')}</span>
                <span className="topbar-separator" aria-hidden="true">/</span>
                <h1 className="topbar-title">{t(titleKey)}</h1>
            </div>
            <div className="topbar-actions">
                <PreferenceControls />
                {admin ? (
                    <div className="topbar-user">
                        <span className="avatar" aria-hidden="true">
                            {initials(admin.username)}
                        </span>
                        <span className="topbar-user-copy">
                            <strong className="topbar-user-name">{admin.username}</strong>
                            <span className="topbar-user-role">
                                {t(`role${admin.role.charAt(0).toUpperCase()}${admin.role.slice(1)}` as TranslationKey)}
                            </span>
                        </span>
                    </div>
                ) : null}
            </div>
        </header>
    );
}
