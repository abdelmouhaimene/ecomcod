'use client';

import { useEffect } from 'react';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { canAccessPath } from '../../lib/access';
import { AuthGuard } from '../auth/auth-guard';
import { useAuth } from '../providers/auth-provider';
import { useDashboard } from '../providers/dashboard-provider';
import { Sidebar, useSidebarState } from './sidebar';
import { Topbar } from './topbar';

export function DashboardShell({ children }: { children: ReactNode }): React.JSX.Element {
    const { mobile, drawerOpen, setDrawerOpen, ...sidebar } = useSidebarState();
    const pathname = usePathname();

    // Following a link from the phone drawer closes it.
    useEffect(() => {
        setDrawerOpen(false);
    }, [pathname, setDrawerOpen]);

    const mode = mobile
        ? drawerOpen ? 'drawer-open' : 'drawer'
        : sidebar.collapsed ? 'collapsed' : 'expanded';

    return (
        <AuthGuard>
            <div className="dashboard-shell" data-sidebar={mode}>
                <Sidebar {...sidebar} forced={sidebar.forced || mobile} />
                {mobile && drawerOpen ? (
                    <div
                        className="sidebar-backdrop"
                        aria-hidden="true"
                        onClick={() => setDrawerOpen(false)}
                    />
                ) : null}
                <div className="dashboard-main">
                    <Topbar
                        onOpenMenu={mobile ? () => setDrawerOpen(true) : undefined}
                        menuOpen={drawerOpen}
                    />
                    <main className="dashboard-content">
                        <PageAccess pathname={pathname}>{children}</PageAccess>
                    </main>
                </div>
            </div>
        </AuthGuard>
    );
}

/** Pages a role may not open show a notice; the API refuses the data anyway. */
function PageAccess({ pathname, children }: { pathname: string; children: ReactNode }): React.JSX.Element {
    const { admin } = useAuth();
    const { t } = useDashboard();

    if (canAccessPath(admin?.role, pathname)) return <>{children}</>;

    return (
        <div className="center-state">
            <div className="state-card">
                <p className="state-title">{t('noAccessTitle')}</p>
                <p className="state-text">{t('noAccessDescription')}</p>
                <Link className="button secondary small" href="/">
                    {t('navOverview')}
                </Link>
            </div>
        </div>
    );
}
