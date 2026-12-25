import React from 'react';
import { useAuth } from '../contexts/useAuth';
import {
  LayoutDashboard,
  MessageSquare,
  Users,
  Tags,
  Send,
  FileBarChart2,
  Settings,
  Radio,
  X,
  History,
} from 'lucide-react';

interface SidebarProps {
  currentTab: string;
  onSelectTab: (tab: string) => void;
  inboxUnreadCount?: number;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentTab,
  onSelectTab,
  inboxUnreadCount = 0,
  mobileOpen = false,
  onCloseMobile,
}) => {
  const { user } = useAuth();
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';

  const navItems = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'inbox', label: 'WhatsApp Inbox', icon: MessageSquare, badge: inboxUnreadCount },
    { id: 'customers', label: 'Customers', icon: Users },
    { id: 'categories', label: 'Customer Categories', icon: Tags },
    isSuperAdmin
      ? { id: 'compose', label: 'Campaigns', icon: Send }
      : { id: 'batches', label: 'Mon–Sat Campaigns', icon: History },
    { id: 'reports', label: 'Message Reports', icon: FileBarChart2 },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const handleNavClick = (id: string) => {
    onSelectTab(id);
    if (onCloseMobile) onCloseMobile();
  };

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-xs md:hidden"
          onClick={onCloseMobile}
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col bg-slate-900 text-slate-300 border-r border-slate-800 transition-transform duration-200 md:translate-x-0 md:z-40 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Brand Header */}
        <div className="flex h-16 items-center justify-between gap-2 border-b border-slate-800 px-5">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white font-black text-sm shadow-lg shadow-blue-500/30">
              BT
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-white tracking-wide truncate">
                BALAJI TRADERS
              </div>
              <div className="text-[10px] text-blue-400 font-semibold uppercase tracking-widest truncate">
                {isSuperAdmin ? 'Nexus Admin' : 'Client Portal'}
              </div>
            </div>
          </div>

          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation menu"
              className="md:hidden rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Navigation List */}
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          <p className="px-3 pb-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
            Portal Navigation
          </p>
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive =
              currentTab === item.id ||
              (item.id === 'compose' && (currentTab === 'batches' || currentTab === 'history' || currentTab === 'progress')) ||
              (item.id === 'batches' && (currentTab === 'history' || currentTab === 'progress'));

            return (
              <button
                key={item.id}
                onClick={() => handleNavClick(item.id)}
                className={`group flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-xs font-medium transition-all duration-150 ${
                  isActive
                    ? 'bg-blue-600 text-white shadow-sm shadow-blue-600/40 font-semibold'
                    : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Icon
                    className={`h-4 w-4 shrink-0 transition-colors ${
                      isActive ? 'text-white' : 'text-slate-500 group-hover:text-slate-200'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </div>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span
                    className={`inline-flex min-w-[20px] items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                      isActive ? 'bg-white text-blue-700' : 'bg-emerald-500 text-white'
                    }`}
                  >
                    {item.badge > 99 ? '99+' : item.badge}
                  </span>
                )}
              </button>
            );
          })}

          {isSuperAdmin && (
            <div className="pt-4 mt-4 border-t border-slate-800/80 space-y-1">
              <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-widest text-slate-500">
                Campaign Operations
              </p>
              <button
                onClick={() => handleNavClick('batches')}
                className={`group flex w-full items-center gap-3 rounded-lg px-3 py-2 text-xs font-medium transition ${
                  currentTab === 'batches'
                    ? 'bg-slate-800 text-white font-semibold'
                    : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Radio className="h-3.5 w-3.5 text-slate-500 group-hover:text-slate-200" />
                <span className="truncate">6-Day Batches (Legacy)</span>
              </button>
              <button
                onClick={() => handleNavClick('history')}
                className={`group flex w-full items-center gap-3 rounded-lg px-3 py-2 text-xs font-medium transition ${
                  currentTab === 'history'
                    ? 'bg-slate-800 text-white font-semibold'
                    : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <History className="h-3.5 w-3.5 text-slate-500 group-hover:text-slate-200" />
                <span className="truncate">Campaign History</span>
              </button>
            </div>
          )}
        </nav>

        {/* Footer */}
        <div className="border-t border-slate-800 p-4">
          <div className="rounded-xl bg-slate-800/60 border border-slate-700/50 px-3 py-2.5">
            <div className="text-[11px] font-semibold text-slate-300 truncate">
              {isSuperAdmin ? 'Admin & Campaign Control' : 'Client CRM & Inbox Portal'}
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5 truncate">
              Shared Live Database &bull; Instant Sync
            </div>
            <div className="mt-2 flex items-center gap-1.5 text-[10px] text-emerald-400 font-medium">
              <Radio className="h-3 w-3 shrink-0" />
              {isSuperAdmin ? 'Bulk Send & Templates Enabled' : '24h Inbox, CRM & Reports'}
            </div>
          </div>
        </div>
      </aside>
    </>
  );
};
