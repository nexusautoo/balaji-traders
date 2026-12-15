import React, { useCallback, useEffect, useState } from 'react';
import { AuthProvider } from './contexts/AuthContext';
import { useAuth } from './contexts/useAuth';
import { Login } from './pages/Login';
import { LandingPage } from './pages/LandingPage';
import { PrivacyPolicy } from './pages/PrivacyPolicy';
import { Sidebar } from './components/Sidebar';
import { Navbar } from './components/Navbar';
import { NotificationDrawer } from './components/NotificationDrawer';
import { BatchDay, SystemNotification } from './types';
import { api, invalidateBatchCache } from './services/api';

import { BatchDashboard } from './pages/BatchDashboard';
import { CampaignComposer } from './pages/CampaignComposer';
import { CampaignProgressView } from './pages/CampaignProgressView';
import { CampaignHistoryView } from './pages/CampaignHistoryView';
import { CustomersView } from './pages/admin/CustomersView';
import { SettingsView } from './pages/admin/SettingsView';
import { OwnerAccountView } from './pages/owner/OwnerAccountView';

interface Toast {
  id: string;
  message: string;
  type: 'success' | 'error';
}

const PAGE_TITLES: Record<string, string> = {
  dashboard: '6-Day Customer Batches',
  compose:   'Compose & Send Campaign',
  progress:  'Live Sending Progress & Report',
  history:   'Campaign History',
  customers: 'Customer Batch Directory',
  settings:  'WhatsApp API & Admin Settings',
  account:   'Account Details',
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
  if (p === '/compose') return { tab: 'compose', campaignId: null };
  if (p === '/history') return { tab: 'history', campaignId: null };
  if (p === '/customers') return { tab: 'customers', campaignId: null };
  if (p === '/admin' || p === '/settings') return { tab: 'settings', campaignId: null };
  if (p === '/account') return { tab: 'account', campaignId: null };
  const progMatch = p.match(/^\/progress\/(\d+)$/);
  if (progMatch) return { tab: 'progress', campaignId: Number(progMatch[1]) };
  return { tab: 'dashboard', campaignId: null };
}

function pathForTab(tab: string, campaignId: number | null = null): string {
  switch (tab) {
    case 'compose':   return '/compose';
    case 'history':   return '/history';
    case 'customers': return '/customers';
    case 'settings':  return '/admin';
    case 'account':   return '/account';
    case 'progress':  return campaignId ? `/progress/${campaignId}` : '/history';
    default:          return '/dashboard';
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
  const [activeCampaignId, setActiveCampaignId] = useState<number | null>(initialRoute.campaignId);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [notifications, setNotifications] = useState<SystemNotification[]>([]);
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [refreshTick, setRefreshTick] = useState(0);

  const isSuperAdmin = user?.role === 'SUPER_ADMIN';

  const navigateTo = useCallback((tab: string, campaignId: number | null = null, replace: boolean = false) => {
    const safeTab =
      !isSuperAdmin && (tab === 'compose' || tab === 'customers' || tab === 'settings')
        ? 'dashboard'
        : tab;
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

  // Enforce client-side URL route guards & browser back/forward navigation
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
        const nextPublic = parsePublicRoute(currentPath);
        setPublicRoute(nextPublic);
        const allowed =
          currentPath === '/' ||
          currentPath === '/login' ||
          currentPath === '/privacy-policy' ||
          currentPath === '/privacy';
        if (!allowed) {
          window.history.replaceState(null, '', '/');
        }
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

  const fetchNotifications = useCallback(async () => {
    if (!isAuthenticated) return;
    try {
      const res = await api.getNotifications();
      setNotifications(res);
    } catch {
      // Quietly handle transient polling errors
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated) return;
    const t = setTimeout(() => {
      void fetchNotifications();
    }, 0);
    const interval = setInterval(() => {
      void fetchNotifications();
    }, 20000);
    return () => {
      clearTimeout(t);
      clearInterval(interval);
    };
  }, [isAuthenticated, fetchNotifications]);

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

  const triggerToast = (message: string, type: 'success' | 'error' = 'success') => {
    const id = Math.random().toString(36).substring(2, 9);
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  };

  const handleSelectDayForCompose = (day: BatchDay) => {
    setSelectedDay(day);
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
          onBack={() => navigateTo('dashboard')}
          triggerToast={triggerToast}
        />
      );
    }

    switch (currentTab) {
      case 'dashboard':
        return (
          <BatchDashboard
            onSelectDayForCompose={handleSelectDayForCompose}
            onViewCampaignProgress={handleOpenCampaignProgress}
            triggerToast={triggerToast}
          />
        );
      case 'compose':
        return isSuperAdmin ? (
          <CampaignComposer
            selectedDay={selectedDay}
            onChangeDay={setSelectedDay}
            onBackToDashboard={() => navigateTo('dashboard')}
            onCampaignStarted={handleOpenCampaignProgress}
            triggerToast={triggerToast}
          />
        ) : (
          <BatchDashboard
            onSelectDayForCompose={handleSelectDayForCompose}
            onViewCampaignProgress={handleOpenCampaignProgress}
            triggerToast={triggerToast}
          />
        );
      case 'history':
        return <CampaignHistoryView onViewCampaignProgress={handleOpenCampaignProgress} />;
      case 'customers':
        return isSuperAdmin ? (
          <CustomersView triggerToast={triggerToast} />
        ) : (
          <BatchDashboard
            onSelectDayForCompose={handleSelectDayForCompose}
            onViewCampaignProgress={handleOpenCampaignProgress}
            triggerToast={triggerToast}
          />
        );
      case 'settings':
        return isSuperAdmin ? (
          <SettingsView triggerToast={triggerToast} />
        ) : (
          <BatchDashboard
            onSelectDayForCompose={handleSelectDayForCompose}
            onViewCampaignProgress={handleOpenCampaignProgress}
            triggerToast={triggerToast}
          />
        );
      case 'account':
        return <OwnerAccountView />;
      default:
        return (
          <BatchDashboard
            onSelectDayForCompose={handleSelectDayForCompose}
            onViewCampaignProgress={handleOpenCampaignProgress}
            triggerToast={triggerToast}
          />
        );
    }
  };

  const pageTitle = PAGE_TITLES[currentTab] || '6-Day Customer Batches';

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex overflow-x-hidden">
      {/* Toast Notifications */}
      <div className="fixed bottom-5 right-5 z-50 flex flex-col gap-2 pointer-events-none max-w-[90vw]">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold shadow-lg ${
              t.type === 'success'
                ? 'bg-emerald-600 text-white shadow-emerald-600/20'
                : 'bg-rose-600 text-white shadow-rose-600/20'
            }`}
          >
            <span>{t.message}</span>
          </div>
        ))}
      </div>

      {/* Responsive Sidebar + Mobile Drawer */}
      <Sidebar
        currentTab={currentTab}
        onSelectTab={(tab) => navigateTo(tab)}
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
            void fetchNotifications();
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
          {' '}&bull; Balaji Traders WhatsApp Campaign System
        </footer>
      </div>

      <NotificationDrawer
        isOpen={isNotifOpen}
        onClose={() => setIsNotifOpen(false)}
        notifications={notifications}
        onMarkRead={handleMarkNotifRead}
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
