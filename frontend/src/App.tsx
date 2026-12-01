import React, { useState, useEffect } from 'react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { Login } from './pages/Login';
import { Sidebar } from './components/Sidebar';
import { Navbar } from './components/Navbar';
import { NotificationDrawer } from './components/NotificationDrawer';
import { SystemNotification } from './types';
import { api } from './services/api';

// Admin views
import { AdminOverview } from './pages/admin/AdminOverview';
import { TallyImportView } from './pages/admin/TallyImportView';
import { CustomersView } from './pages/admin/CustomersView';
import { OutstandingView } from './pages/admin/OutstandingView';
import { MessagesView } from './pages/admin/MessagesView';
import { CampaignsView } from './pages/admin/CampaignsView';
import { FestivalsView } from './pages/admin/FestivalsView';
import { AutomationView } from './pages/admin/AutomationView';
import { BillingView } from './pages/admin/BillingView';
import { AuditLogsView } from './pages/admin/AuditLogsView';
import { SettingsView } from './pages/admin/SettingsView';

// Owner views
import { OwnerDashboard } from './pages/owner/OwnerDashboard';
import { OwnerOutstandingView } from './pages/owner/OwnerOutstandingView';
import { OwnerCampaignsView } from './pages/owner/OwnerCampaignsView';
import { OwnerAccountView } from './pages/owner/OwnerAccountView';

interface Toast {
  id: string;
  message: string;
  type: 'success' | 'error';
}

const PAGE_TITLES: Record<string, string> = {
  // Admin
  overview:    'Nexus Operational Console',
  tally:       'Tally Accounting Sync',
  customers:   'Customer Master Directory',
  outstanding: 'Outstanding Receivables',
  messages:    'WhatsApp Message Records',
  campaigns:   'Promotional Campaigns',
  festivals:   'Festival Greetings',
  automation:  'Monday Statement Automation',
  billing:     'Commercial Billing',
  audit:       'Security Audit Logs',
  settings:    'Platform Configuration',
  // Owner
  dashboard:   'Business Overview',
  account:     'Account Settings',
};

const MainApp: React.FC = () => {
  const { user, isAuthenticated, isLoading } = useAuth();
  const [currentTab, setCurrentTab] = useState<string>('overview');
  const [notifications, setNotifications] = useState<SystemNotification[]>([]);
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);

  const isSuperAdmin = user?.role === 'SUPER_ADMIN';

  // Set initial tab based on role
  useEffect(() => {
    if (user) {
      setCurrentTab(user.role === 'SUPER_ADMIN' ? 'overview' : 'dashboard');
    }
  }, [user]);

  const fetchNotifications = async () => {
    if (!isAuthenticated) return;
    try {
      const res = await api.getNotifications();
      setNotifications(res);
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => {
    fetchNotifications();
    const interval = setInterval(fetchNotifications, 15000);
    return () => clearInterval(interval);
  }, [isAuthenticated]);

  const handleMarkNotifRead = async (id: number) => {
    try {
      await api.markNotificationRead(id);
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, is_read: true } : n))
      );
    } catch (e) {
      console.error(e);
    }
  };

  const triggerToast = (message: string, type: 'success' | 'error' = 'success') => {
    const id = Math.random().toString(36).substring(2, 9);
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  };

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-900">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-blue-500 border-t-transparent" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Login />;
  }

  const renderContent = () => {
    if (isSuperAdmin) {
      switch (currentTab) {
        case 'overview':     return <AdminOverview onNavigate={setCurrentTab} triggerToast={triggerToast} />;
        case 'tally':        return <TallyImportView triggerToast={triggerToast} />;
        case 'customers':    return <CustomersView triggerToast={triggerToast} />;
        case 'outstanding':  return <OutstandingView triggerToast={triggerToast} />;
        case 'messages':     return <MessagesView />;
        case 'campaigns':    return <CampaignsView triggerToast={triggerToast} />;
        case 'festivals':    return <FestivalsView triggerToast={triggerToast} />;
        case 'automation':   return <AutomationView triggerToast={triggerToast} />;
        case 'billing':      return <BillingView triggerToast={triggerToast} />;
        case 'audit':        return <AuditLogsView />;
        case 'settings':     return <SettingsView triggerToast={triggerToast} />;
        default:             return <AdminOverview onNavigate={setCurrentTab} triggerToast={triggerToast} />;
      }
    } else {
      switch (currentTab) {
        case 'dashboard':    return <OwnerDashboard onNavigate={setCurrentTab} triggerToast={triggerToast} />;
        case 'outstanding':  return <OwnerOutstandingView triggerToast={triggerToast} />;
        case 'campaigns':    return <OwnerCampaignsView triggerToast={triggerToast} />;
        case 'messages':     return <MessagesView />;
        case 'account':      return <OwnerAccountView triggerToast={triggerToast} />;
        default:             return <OwnerDashboard onNavigate={setCurrentTab} triggerToast={triggerToast} />;
      }
    }
  };

  const pageTitle = PAGE_TITLES[currentTab] || 'Dashboard';

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex">
      {/* Toast Notifications */}
      <div className="fixed bottom-5 right-5 z-50 flex flex-col gap-2 pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold shadow-lg animate-in slide-in-from-right-5 duration-300 ${
              t.type === 'success'
                ? 'bg-emerald-600 text-white shadow-emerald-600/20'
                : 'bg-rose-600 text-white shadow-rose-600/20'
            }`}
          >
            <span>{t.message}</span>
          </div>
        ))}
      </div>

      {/* Fixed Sidebar */}
      <Sidebar currentTab={currentTab} onSelectTab={setCurrentTab} />

      {/* Main Content (offset by sidebar width) */}
      <div className="flex-1 flex flex-col pl-64 min-h-screen">
        <Navbar
          pageTitle={pageTitle}
          notifications={notifications}
          onRefresh={fetchNotifications}
          onOpenNotifications={() => setIsNotifOpen(true)}
        />

        <main className="flex-1 overflow-y-auto p-6">
          <div className="max-w-7xl mx-auto w-full">
            {renderContent()}
          </div>
        </main>

        <footer className="border-t border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/80 px-6 py-3 text-center text-[11px] text-slate-500 dark:text-slate-400">
          &copy; {new Date().getFullYear()} Powered and Developed by{' '}
          <span className="font-semibold text-slate-700 dark:text-slate-200">Nexus Solutions</span>
          {' '}&bull; Balaji Traders WhatsApp Business Automation &bull; All rights reserved
        </footer>
      </div>

      {/* Notification Drawer */}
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
