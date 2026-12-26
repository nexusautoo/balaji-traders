import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AuthProvider } from './contexts/AuthContext';
import { useAuth } from './contexts/useAuth';
import { Login } from './pages/Login';
import { LandingPage } from './pages/LandingPage';
import { PrivacyPolicy } from './pages/PrivacyPolicy';
import { Sidebar } from './components/Sidebar';
import { Navbar } from './components/Navbar';
import { NotificationDrawer } from './components/NotificationDrawer';
import { BatchDay, ReportStatusTab, SystemNotification } from './types';
import { api, invalidateBatchCache } from './services/api';

import { DashboardOverview } from './pages/DashboardOverview';
import { WhatsAppInboxView } from './pages/WhatsAppInboxView';
import { CustomersManagementView } from './pages/CustomersManagementView';
import { CategoriesView } from './pages/CategoriesView';
import { BatchDashboard } from './pages/BatchDashboard';
import { CampaignComposer } from './pages/CampaignComposer';
import { CampaignProgressView } from './pages/CampaignProgressView';
import { CampaignHistoryView } from './pages/CampaignHistoryView';
import { CustomersView } from './pages/admin/CustomersView';
import { SettingsView } from './pages/admin/SettingsView';
import { OwnerAccountView } from './pages/owner/OwnerAccountView';
import { MessageReportsView } from './pages/MessageReportsView';
import { BalajiCampaignsView } from './pages/BalajiCampaignsView';

interface Toast {
  id: string;
  message: string;
  type: 'success' | 'error';
}

const PAGE_TITLES: Record<string, string> = {
  dashboard: 'Dashboard Overview',
  inbox: 'WhatsApp Inbox',
  customers: 'Customers Directory',
  categories: 'Customer Categories',
  compose: 'Campaigns — Compose & Send',
  batches: '6-Day Customer Batches (Legacy)',
  legacy_customers: 'Legacy Batch Directory & Import',
  progress: 'Live Sending Progress & Report',
  history: 'Campaign History',
  reports: 'Message Reports & Exports',
  settings: 'Settings',
};

type PublicRoute = 'home' | 'login' | 'privacy';

function parsePublicRoute(pathname: string): PublicRoute {
  const p = pathname.replace(/\/+$/, '') || '/';
  if (p === '/login') return 'login';
  if (p === '/privacy-policy' || p === '/privacy') return 'privacy';
  return 'home';
}

function parseRoute(pathname: string): { tab: string; campaignId: number | null } {
  const p = pathname.replace(/\/+$/, '') || '/';
  if (p === '/inbox') return { tab: 'inbox', campaignId: null };
  if (p === '/customers') return { tab: 'customers', campaignId: null };
  if (p === '/categories') return { tab: 'categories', campaignId: null };
  if (p === '/compose') return { tab: 'compose', campaignId: null };
  if (p === '/batches') return { tab: 'batches', campaignId: null };
  if (p === '/legacy-batches') return { tab: 'legacy_customers', campaignId: null };
  if (p === '/history') return { tab: 'history', campaignId: null };
  if (p === '/reports') return { tab: 'reports', campaignId: null };
  if (p === '/admin' || p === '/settings' || p === '/account') return { tab: 'settings', campaignId: null };
  const progMatch = p.match(/^\/progress\/(\d+)$/);
  if (progMatch) return { tab: 'progress', campaignId: Number(progMatch[1]) };
  return { tab: 'dashboard', campaignId: null };
}

function pathForTab(tab: string, campaignId: number | null = null): string {
  switch (tab) {
    case 'inbox': return '/inbox';
    case 'customers': return '/customers';
    case 'categories': return '/categories';
    case 'compose': return '/compose';
    case 'batches': return '/batches';
    case 'legacy_customers': return '/legacy-batches';
    case 'history': return '/history';
    case 'reports': return '/reports';
    case 'settings': return '/settings';
    case 'progress': return campaignId ? `/progress/${campaignId}` : '/history';
    default: return '/dashboard';
  }
}

const MainApp: React.FC = () => {
  const { user, isAuthenticated, isLoading } = useAuth();
  const initialRoute = parseRoute(typeof window !== 'undefined' ? window.location.pathname : '/dashboard');
  const [publicRoute, setPublicRoute] = useState<PublicRoute>(() =>
    parsePublicRoute(typeof window !== 'undefined' ? window.location.pathname : '/')
  );
  const [currentTab, setCurrentTab] = useState<string>(initialRoute.tab);
  const [selectedDay, setSelectedDay] = useState<BatchDay>('MONDAY');
  const [composerMode, setComposerMode] = useState<'CATEGORY' | 'ALL_OPTED_IN' | 'BATCH'>('CATEGORY');
  const [composerCategoryId, setComposerCategoryId] = useState<number | null>(null);
  const [activeCampaignId, setActiveCampaignId] = useState<number | null>(initialRoute.campaignId);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Cross-view drilldown filters
  const [inboxFilter, setInboxFilter] = useState<'all' | 'unread' | 'active_window' | 'expired_window'>('all');
  const [inboxConversationId, setInboxConversationId] = useState<number | null>(null);
  const [customersCategoryFilter, setCustomersCategoryFilter] = useState<string>('');
  const [customersBalajiOnly, setCustomersBalajiOnly] = useState<boolean>(false);
  const [reportsStatusTab, setReportsStatusTab] = useState<ReportStatusTab>('ALL');

  const [notifications, setNotifications] = useState<SystemNotification[]>([]);
  const [inboxUnreadCount, setInboxUnreadCount] = useState<number>(0);
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [refreshTick, setRefreshTick] = useState(0);
  const seenNotifIdsRef = useRef<Set<number>>(new Set());
  const firstPollDoneRef = useRef(false);

  const isSuperAdmin = user?.role === 'SUPER_ADMIN';

  const triggerToast = useCallback((message: string, type: 'success' | 'error' = 'success') => {
    const id = Math.random().toString(36).substring(2, 9);
    setToasts((prev) => [...prev.slice(-2), { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }, []);

  const navigateTo = useCallback((tab: string, campaignId: number | null = null, replace: boolean = false) => {
    const adminOnlyTabs = new Set(['compose', 'legacy_customers']);
    const safeTab = !isSuperAdmin && adminOnlyTabs.has(tab) ? 'dashboard' : tab;
    setCurrentTab(safeTab);
    if (safeTab === 'progress') {
      setActiveCampaignId(campaignId);
    }
    const targetPath = pathForTab(safeTab, campaignId);
    if (typeof window !== 'undefined' && window.location.pathname !== targetPath) {
      if (replace) {
        window.history.replaceState(null, '', targetPath);
      } else {
        window.history.pushState(null, '', targetPath);
      }
    }
  }, [isSuperAdmin]);

  const navigatePublic = useCallback((path: string) => {
    const normalized = path.replace(/\/+$/, '') || '/';
    const nextRoute = parsePublicRoute(normalized);
    const targetPath =
      nextRoute === 'login'
        ? '/login'
        : nextRoute === 'privacy'
          ? normalized === '/privacy'
            ? '/privacy'
            : '/privacy-policy'
          : '/';
    setPublicRoute(nextRoute);
    if (typeof window !== 'undefined') {
      if (window.location.pathname !== targetPath) {
        window.history.pushState(null, '', targetPath);
      }
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  useEffect(() => {
    if (isLoading) return;
    if (!isAuthenticated) {
      const p = window.location.pathname.replace(/\/+$/, '') || '/';
      const parsed = parsePublicRoute(p);
      const isAllowedPublicPath =
        p === '/' || p === '/login' || p === '/privacy-policy' || p === '/privacy';
      if (!isAllowedPublicPath) {
        window.history.replaceState(null, '', '/');
      }
      const syncPublicTimer = setTimeout(() => {
        setPublicRoute(parsed);
      }, 0);

      const onPopState = () => {
        const currentPath = window.location.pathname.replace(/\/+$/, '') || '/';
        setPublicRoute(parsePublicRoute(currentPath));
      };
      window.addEventListener('popstate', onPopState);
      return () => {
        clearTimeout(syncPublicTimer);
        window.removeEventListener('popstate', onPopState);
      };
    }

    const p = window.location.pathname.replace(/\/+$/, '') || '/';
    const syncTimer = setTimeout(() => {
      if (p === '/' || p === '/login') {
        navigateTo('dashboard', null, true);
      } else {
        const parsed = parseRoute(p);
        navigateTo(parsed.tab, parsed.campaignId, true);
      }
    }, 0);

    const onPopState = () => {
      const parsed = parseRoute(window.location.pathname);
      navigateTo(parsed.tab, parsed.campaignId, true);
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      clearTimeout(syncTimer);
      window.removeEventListener('popstate', onPopState);
    };
  }, [isAuthenticated, isLoading, navigateTo]);

  const fetchNotificationsAndUnread = useCallback(async () => {
    if (!isAuthenticated) return;
    try {
      const [notifs, unreadRes] = await Promise.all([
        api.getNotifications(),
        api.getInboxUnreadCount().catch(() => ({ unread_count: 0 })),
      ]);
      setNotifications(notifs);
      setInboxUnreadCount(unreadRes.unread_count ?? 0);

      // Batch brand-new unread INBOX notifications into a single toast to avoid flooding the screen
      if (firstPollDoneRef.current) {
        const newInboxNotifs = notifs.filter(
          (n) => !n.is_read && !seenNotifIdsRef.current.has(n.id) && n.category === 'INBOX'
        );
        if (newInboxNotifs.length === 1) {
          triggerToast(newInboxNotifs[0].title, 'success');
        } else if (newInboxNotifs.length > 1) {
          triggerToast(`${newInboxNotifs.length} new WhatsApp replies received`, 'success');
        }
      }
      for (const n of notifs) {
        seenNotifIdsRef.current.add(n.id);
      }
      firstPollDoneRef.current = true;
    } catch {
      // Quietly handle transient polling errors
    }
  }, [isAuthenticated, triggerToast]);

  useEffect(() => {
    if (!isAuthenticated) {
      firstPollDoneRef.current = false;
      seenNotifIdsRef.current.clear();
      return;
    }
    const t = setTimeout(() => {
      void fetchNotificationsAndUnread();
    }, 0);
    const interval = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void fetchNotificationsAndUnread();
      }
    }, 7000);
    return () => {
      clearTimeout(t);
      clearInterval(interval);
    };
  }, [isAuthenticated, fetchNotificationsAndUnread]);

  const handleMarkNotifRead = async (id: number) => {
    try {
      await api.markNotificationRead(id);
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, is_read: true } : n))
      );
    } catch {
      // ignore
    }
  };

  const handleSelectNotification = (n: SystemNotification) => {
    if (!n.is_read) {
      void handleMarkNotifRead(n.id);
    }
    setIsNotifOpen(false);
    if (n.link && n.link.startsWith('/inbox')) {
      const m = n.link.match(/conversation=(\d+)/);
      setInboxFilter('all');
      setInboxConversationId(m ? Number(m[1]) : null);
      navigateTo('inbox');
    } else if (n.link && n.link.includes('added_by_balaji=true')) {
      setCustomersCategoryFilter('');
      setCustomersBalajiOnly(true);
      navigateTo('customers');
    }
  };

  const handleSelectDayForCompose = (day: BatchDay) => {
    setSelectedDay(day);
    setComposerMode('BATCH');
    navigateTo('compose');
  };

  const handleOpenCampaignProgress = (campaignId: number) => {
    navigateTo('progress', campaignId);
  };

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-900">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-blue-500 border-t-transparent" />
      </div>
    );
  }

  if (!isAuthenticated) {
    if (publicRoute === 'login') {
      return <Login onBackToHome={() => navigatePublic('/')} />;
    }
    if (publicRoute === 'privacy') {
      return <PrivacyPolicy onNavigate={navigatePublic} />;
    }
    return <LandingPage onNavigate={navigatePublic} />;
  }

  const renderContent = () => {
    if (currentTab === 'progress' && activeCampaignId !== null) {
      return (
        <CampaignProgressView
          campaignId={activeCampaignId}
          onBack={() => navigateTo('history')}
          triggerToast={triggerToast}
        />
      );
    }

    switch (currentTab) {
      case 'dashboard':
        return (
          <DashboardOverview
            onNavigateTab={(tab) => navigateTo(tab)}
            onOpenInboxFilter={(filter, convId) => {
              setInboxFilter(filter);
              setInboxConversationId(convId ?? null);
              navigateTo('inbox');
            }}
            onOpenReportsTab={(statusTab) => {
              setReportsStatusTab(statusTab);
              navigateTo('reports');
            }}
            onOpenCustomersFilter={(opts) => {
              setCustomersCategoryFilter('');
              setCustomersBalajiOnly(Boolean(opts?.addedByBalaji));
              navigateTo('customers');
            }}
            onViewCampaignProgress={handleOpenCampaignProgress}
            notifications={notifications}
            onSelectNotification={handleSelectNotification}
            triggerToast={triggerToast}
          />
        );
      case 'inbox':
        return (
          <WhatsAppInboxView
            key={`${inboxFilter}-${inboxConversationId ?? 'none'}`}
            initialFilter={inboxFilter}
            initialConversationId={inboxConversationId}
            onUnreadCountChange={setInboxUnreadCount}
            triggerToast={triggerToast}
          />
        );
      case 'customers':
        return (
          <CustomersManagementView
            key={`${customersCategoryFilter}-${customersBalajiOnly}`}
            initialCategoryFilter={customersCategoryFilter}
            initialAddedByBalaji={customersBalajiOnly}
            onOpenConversation={(convId) => {
              setInboxFilter('all');
              setInboxConversationId(convId);
              navigateTo('inbox');
            }}
            onOpenLegacyBatches={isSuperAdmin ? () => navigateTo('legacy_customers') : undefined}
            triggerToast={triggerToast}
          />
        );
      case 'categories':
        return (
          <CategoriesView
            onViewCategoryCustomers={(catFilter) => {
              setCustomersBalajiOnly(false);
              setCustomersCategoryFilter(catFilter);
              navigateTo('customers');
            }}
            onLaunchCategoryCampaign={
              isSuperAdmin
                ? (catId) => {
                  setComposerCategoryId(catId);
                  setComposerMode('CATEGORY');
                  navigateTo('compose');
                }
                : undefined
            }
            triggerToast={triggerToast}
          />
        );
      case 'compose':
        return isSuperAdmin ? (
          <CampaignComposer
            key={`${composerMode}-${composerCategoryId ?? 'none'}`}
            selectedDay={selectedDay}
            onChangeDay={setSelectedDay}
            initialTargetingMode={composerMode}
            initialCategoryId={composerCategoryId}
            onBackToDashboard={() => navigateTo('dashboard')}
            onCampaignStarted={handleOpenCampaignProgress}
            triggerToast={triggerToast}
          />
        ) : (
          <CampaignHistoryView onViewCampaignProgress={handleOpenCampaignProgress} />
        );
      case 'batches':
        return isSuperAdmin ? (
          <BatchDashboard
            onSelectDayForCompose={handleSelectDayForCompose}
            onViewCampaignProgress={handleOpenCampaignProgress}
            triggerToast={triggerToast}
          />
        ) : (
          <BalajiCampaignsView
            onViewCampaignProgress={handleOpenCampaignProgress}
            triggerToast={triggerToast}
          />
        );
      case 'legacy_customers':
        return isSuperAdmin ? (
          <CustomersView triggerToast={triggerToast} />
        ) : (
          <CustomersManagementView triggerToast={triggerToast} />
        );
      case 'history':
        return <CampaignHistoryView onViewCampaignProgress={handleOpenCampaignProgress} />;
      case 'reports':
        return (
          <MessageReportsView
            key={reportsStatusTab}
            initialStatusTab={reportsStatusTab}
            triggerToast={triggerToast}
          />
        );
      case 'settings':
        return isSuperAdmin ? (
          <SettingsView triggerToast={triggerToast} />
        ) : (
          <OwnerAccountView triggerToast={triggerToast} />
        );
      default:
        return (
          <DashboardOverview
            onNavigateTab={(tab) => navigateTo(tab)}
            onOpenInboxFilter={(filter, convId) => {
              setInboxFilter(filter);
              setInboxConversationId(convId ?? null);
              navigateTo('inbox');
            }}
            onOpenReportsTab={(statusTab) => {
              setReportsStatusTab(statusTab);
              navigateTo('reports');
            }}
            onOpenCustomersFilter={(opts) => {
              setCustomersCategoryFilter('');
              setCustomersBalajiOnly(Boolean(opts?.addedByBalaji));
              navigateTo('customers');
            }}
            notifications={notifications}
            onSelectNotification={handleSelectNotification}
            triggerToast={triggerToast}
          />
        );
    }
  };

  const pageTitle = PAGE_TITLES[currentTab] || 'Dashboard Overview';

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex overflow-x-hidden">
      {/* Toast Notifications (max 3 visible, click to dismiss) */}
      <div className="fixed bottom-5 right-5 z-50 flex flex-col gap-2 pointer-events-none max-w-[90vw] sm:max-w-sm">
        {toasts.map((t) => (
          <div
            key={t.id}
            onClick={() => setToasts((prev) => prev.filter((item) => item.id !== t.id))}
            title="Click to dismiss"
            className={`pointer-events-auto cursor-pointer flex items-center justify-between gap-3 rounded-xl px-4 py-2.5 text-xs font-semibold shadow-lg transition ${t.type === 'success'
              ? 'bg-emerald-600 text-white shadow-emerald-600/20'
              : 'bg-rose-600 text-white shadow-rose-600/20'
              }`}
          >
            <span className="truncate">{t.message}</span>
            <span className="text-white/80 hover:text-white text-sm leading-none shrink-0">&times;</span>
          </div>
        ))}
      </div>

      {/* Responsive Sidebar + Mobile Drawer */}
      <Sidebar
        currentTab={currentTab}
        inboxUnreadCount={inboxUnreadCount}
        onSelectTab={(tab) => {
          if (tab === 'compose') {
            setComposerMode('CATEGORY');
          }
          if (tab === 'customers') {
            setCustomersBalajiOnly(false);
            setCustomersCategoryFilter('');
          }
          if (tab === 'inbox') {
            setInboxFilter('all');
          }
          navigateTo(tab);
        }}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      {/* Main Content */}
      <div className="flex-1 flex flex-col md:pl-64 min-h-screen w-full min-w-0">
        <Navbar
          pageTitle={pageTitle}
          notifications={notifications}
          onRefresh={() => {
            invalidateBatchCache();
            void fetchNotificationsAndUnread();
            setRefreshTick((t) => t + 1);
          }}
          onOpenNotifications={() => setIsNotifOpen(true)}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
        />

        <main className="flex-1 overflow-y-auto p-3 sm:p-6">
          <div key={refreshTick} className="max-w-7xl mx-auto w-full">
            {renderContent()}
          </div>
        </main>

        <footer className="border-t border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/80 px-6 py-3 text-center text-[11px] text-slate-500 dark:text-slate-400">
          &copy; 2026 Powered and Developed by{' '}
          <span className="font-semibold text-slate-700 dark:text-slate-200">Nexus Solutions</span>
          {' '}&bull; Balaji Traders WhatsApp CRM &amp; Campaign Portal
        </footer>
      </div>

      <NotificationDrawer
        isOpen={isNotifOpen}
        onClose={() => setIsNotifOpen(false)}
        notifications={notifications}
        onMarkRead={handleMarkNotifRead}
        onSelectNotification={handleSelectNotification}
      />
    </div>
  );
};

export default function App() {
  return (
    <AuthProvider>
      <MainApp />
    </AuthProvider>
  );
}