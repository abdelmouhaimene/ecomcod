'use client';

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { canAccessPath } from '../../lib/access';
import { adminApi } from '../../lib/admin-api';
import { useAuth } from '../../components/providers/auth-provider';
import { useDashboard } from '../../components/providers/dashboard-provider';
import type { TranslationKey } from '../../lib/i18n';

interface OverviewCounts {
    clients: number | null;
    orders: number | null;
    newOrders: number | null;
    products: number | null;
}

interface StatCard {
    key: keyof OverviewCounts;
    labelKey: TranslationKey;
    href: string;
    icon: ReactNode;
    noteKey?: TranslationKey;
}

interface QuickAction {
    href: string;
    titleKey: TranslationKey;
    descriptionKey: TranslationKey;
    icon: string;
}

const statCards: StatCard[] = [
    {
        key: 'clients',
        labelKey: 'totalClients',
        href: '/clients',
        icon: (
            <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="9" cy="8" r="3.2" />
                <path d="M3.5 19a5.5 5.5 0 0 1 11 0M16 5.2a3.2 3.2 0 0 1 0 6M17 14.2a5.5 5.5 0 0 1 3.5 4.8" />
            </svg>
        ),
    },
    {
        key: 'orders',
        labelKey: 'totalOrders',
        href: '/orders',
        icon: (
            <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M6 4h12l1 4H5zM5 8h14v11.5H5z" />
                <path d="M9 12h6M9 15.5h4" />
            </svg>
        ),
    },
    {
        key: 'newOrders',
        labelKey: 'newOrders',
        href: '/orders',
        noteKey: 'newOrdersNote',
        icon: (
            <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 3.5v4M12 16.5v4M3.5 12h4M16.5 12h4" />
                <circle cx="12" cy="12" r="2.5" />
            </svg>
        ),
    },
    {
        key: 'products',
        labelKey: 'navProducts',
        href: '/products',
        icon: (
            <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5z" />
                <path d="M3.5 7.5 12 12l8.5-4.5M12 12v9" />
            </svg>
        ),
    },
];

export default function OverviewPage(): React.JSX.Element {
    const { admin } = useAuth();
    const { locale, t } = useDashboard();
    const [counts, setCounts] = useState<OverviewCounts>({
        clients: null,
        orders: null,
        newOrders: null,
        products: null,
    });
    const role = admin?.role;
    const can = (href: string) => canAccessPath(role, href);
    const canProducts = can('/products');

    useEffect(() => {
        let active = true;
        const update = (patch: Partial<OverviewCounts>) => {
            if (active) setCounts((current) => ({ ...current, ...patch }));
        };

        // Each figure loads on its own so one failing request leaves the others visible.
        adminApi
            .listUsers()
            .then((users) => update({ clients: users.length }))
            .catch(() => undefined);
        adminApi
            .listOrders({ limit: 1 })
            .then((list) => update({ orders: list.total, newOrders: list.counts.NEW ?? 0 }))
            .catch(() => undefined);
        if (canProducts) {
            adminApi
                .listProducts()
                .then((products) => update({ products: products.length }))
                .catch(() => undefined);
        }

        return () => {
            active = false;
        };
    }, [canProducts]);

    const numberFormat = new Intl.NumberFormat(locale);

    const quickActions = ([
        { href: '/orders', titleKey: 'viewOrders', descriptionKey: 'viewOrdersDescription', icon: '▤' },
        { href: '/clients', titleKey: 'viewClients', descriptionKey: 'viewClientsDescription', icon: '◉' },
        { href: '/products', titleKey: 'viewProducts', descriptionKey: 'viewProductsDescription', icon: '▣' },
        { href: '/store', titleKey: 'viewStore', descriptionKey: 'viewStoreDescription', icon: '⌂' },
        { href: '/statistics', titleKey: 'viewStatistics', descriptionKey: 'viewStatisticsDescription', icon: '▥' },
        { href: '/admins', titleKey: 'manageAdmins', descriptionKey: 'manageAdminsDescription', icon: '◎' },
        { href: '/profile', titleKey: 'navProfile', descriptionKey: 'changePasswordDescription', icon: '⌁' },
    ] satisfies QuickAction[]).filter((action) => can(action.href));
    const visibleStats = statCards.filter((card) => can(card.href));

    return (
        <>
            <header className="page-heading">
                <h2 className="page-title">
                    {t('welcome')}{admin ? `, ${admin.username}` : ''}
                </h2>
                <p className="page-subtitle">{t('overviewSubtitle')}</p>
            </header>

            <div className="stat-grid compact">
                {visibleStats.map((card) => {
                    const value = counts[card.key];
                    return (
                        <Link className="stat-card compact" href={card.href} key={card.key}>
                            <span className="stat-icon" aria-hidden="true">{card.icon}</span>
                            <span className="stat-copy">
                                <span className="stat-label">{t(card.labelKey)}</span>
                                <strong className="stat-value">
                                    {value === null ? '—' : numberFormat.format(value)}
                                </strong>
                                {card.noteKey ? (
                                    <span className="stat-note">{t(card.noteKey)}</span>
                                ) : null}
                            </span>
                        </Link>
                    );
                })}
            </div>

            <section className="section-card" aria-labelledby="quick-actions-title">
                <h3 className="section-title" id="quick-actions-title">
                    {t('quickActions')}
                </h3>
                <div className="action-grid">
                    {quickActions.map((action) => (
                        <Link className="action-card" href={action.href} key={action.href}>
                            <span className="action-icon" aria-hidden="true">{action.icon}</span>
                            <span>
                                <strong className="action-title">{t(action.titleKey)}</strong>
                                <span className="action-description">
                                    {t(action.descriptionKey)}
                                </span>
                            </span>
                            <span className="action-arrow" aria-hidden="true">→</span>
                        </Link>
                    ))}
                </div>
            </section>

            {admin ? (
                <section className="section-card narrow">
                    <h3 className="section-title">{t('account')}</h3>
                    <dl className="detail-list">
                        <div>
                            <dt>{t('username')}</dt>
                            <dd>{admin.username}</dd>
                        </div>
                        <div>
                            <dt>{t('status')}</dt>
                            <dd>{admin.isActive ? t('active') : t('inactive')}</dd>
                        </div>
                        <div>
                            <dt>{t('lastLogin')}</dt>
                            <dd>
                                {admin.lastLoginAt
                                    ? new Intl.DateTimeFormat(locale, {
                                        dateStyle: 'medium',
                                    }).format(new Date(admin.lastLoginAt))
                                    : t('never')}
                            </dd>
                        </div>
                    </dl>
                </section>
            ) : null}
        </>
    );
}
