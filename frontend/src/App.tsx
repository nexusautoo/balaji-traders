import React, { useState, useEffect } from 'react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { Login } from './pages/Login';
import { Sidebar } from './components/Sidebar';
import { Navbar } from './components/Navbar';
import { NotificationDrawer } from './components/NotificationDrawer';
import { BatchDay, SystemNotification } from './types';
import { api } from './services/api';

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

const MainApp: React.FC = () => {
  const { user, isAuthenticated, isLoading } = useAuth();
  const [currentTab, setCurrentTab] = useState<string>('dashboard');
  const [selectedDay, setSelectedDay] = useState<BatchDay>('MONDAY');
  const [activeCampaignId, setActiveCampaignId] = useState<number | null>(null);

  const [notifications, setNotifications] = useState<SystemNotification[]>([]);
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [refreshTick, setRefreshTick] = useState(0);

  const isSuperAdmin = user?.role === 'SUPER_ADMIN';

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
    const interval = setInterval(fetchNotifications, 20000);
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
    }, 4500);
  };

  const handleSelectDayForCompose = (day: BatchDay) => {
    setSelectedDay(day);
    setCurrentTab('compose');
  };

  const handleOpenCampaignProgress = (campaignId: number) => {
    setActiveCampaignId(campaignId);
    setCurrentTab('progress');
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
    if (currentTab === 'progress' && activeCampaignId !== null) {
      return (
        <CampaignProgressView
          campaignId={activeCampaignId}
          onBack={() => setCurrentTab('dashboard')}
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
            onBackToDashboard={() => setCurrentTab('dashboard')}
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
          <OwnerAccountView />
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
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex">
      {/* Toast Notifications */}
      <div className="fixed bottom-5 right-5 z-50 flex flex-col gap-2 pointer-events-none">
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

      {/* Fixed Sidebar */}
      <Sidebar currentTab={currentTab} onSelectTab={setCurrentTab} />

      {/* Main Content */}
      <div className="flex-1 flex flex-col md:pl-64 min-h-screen w-full">
        <Navbar
          pageTitle={pageTitle}
          notifications={notifications}
          onRefresh={() => {
            fetchNotifications();
            setRefreshTick((t) => t + 1);
          }}
          onOpenNotifications={() => setIsNotifOpen(true)}
          currentTab={currentTab}
          onSelectTab={setCurrentTab}
        />

        <main className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div key={refreshTick} className="max-w-7xl mx-auto w-full">
            {renderContent()}
          </div>
        </main>

        <footer className="border-t border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/80 px-6 py-3 text-center text-[11px] text-slate-500 dark:text-slate-400">
          &copy; {new Date().getFullYear()} Powered and Developed by{' '}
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
