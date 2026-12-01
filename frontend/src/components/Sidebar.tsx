import React from 'react';
import { useAuth } from '../contexts/AuthContext';
import {
  LayoutDashboard, Users, UploadCloud, IndianRupee,
  MessageSquare, Send, Sparkles, CalendarClock,
  CreditCard, ShieldAlert, Settings
} from 'lucide-react';

interface SidebarProps {
  currentTab: string;
  onSelectTab: (tab: string) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ currentTab, onSelectTab }) => {
  const { user } = useAuth();
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';

  // Admin: 11 items — clean, no duplicates
  const adminNav = [
    { id: 'overview',     label: 'Overview',         icon: LayoutDashboard },
    { id: 'tally',        label: 'Tally Import',     icon: UploadCloud, highlight: true },
    { id: 'customers',    label: 'Customers',        icon: Users },
    { id: 'outstanding',  label: 'Outstanding',      icon: IndianRupee },
    { id: 'messages',     label: 'Messages',         icon: MessageSquare },
    { id: 'campaigns',    label: 'Campaigns',        icon: Send },
    { id: 'festivals',    label: 'Festivals',        icon: Sparkles },
    { id: 'automation',   label: 'Automation',       icon: CalendarClock },
    { id: 'billing',      label: 'Billing',          icon: CreditCard },
    { id: 'audit',        label: 'Audit Logs',       icon: ShieldAlert },
    { id: 'settings',     label: 'Settings',         icon: Settings },
  ];

  // Owner: 5 items
  const ownerNav = [
    { id: 'dashboard',    label: 'Dashboard',        icon: LayoutDashboard },
    { id: 'outstanding',  label: 'Outstanding',      icon: IndianRupee, highlight: true },
    { id: 'campaigns',    label: 'Campaigns',        icon: Send },
    { id: 'messages',     label: 'Messages',         icon: MessageSquare },
    { id: 'account',      label: 'Account',          icon: Settings },
  ];

  const items = isSuperAdmin ? adminNav : ownerNav;

  return (
    <aside className="fixed inset-y-0 left-0 z-40 flex w-64 flex-col bg-slate-900 text-slate-300 border-r border-slate-800">
      {/* Brand Header */}
      <div className="flex h-16 items-center gap-3 border-b border-slate-800 px-5">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white font-black text-sm shadow-lg shadow-blue-500/30">
          BT
        </div>
        <div className="min-w-0">
          <div className="text-sm font-bold text-white tracking-wide truncate">
            BALAJI TRADERS
          </div>
          <div className="text-[10px] text-blue-400 font-semibold uppercase tracking-widest truncate">
            {isSuperAdmin ? 'Nexus Admin Console' : 'Business Portal'}
          </div>
        </div>
      </div>

      {/* Navigation List */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-0.5">
        <p className="px-3 pb-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
          Navigation
        </p>
        {items.map((item) => {
          const Icon = item.icon;
          const isActive = currentTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onSelectTab(item.id)}
              className={`group flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-xs font-medium transition-all duration-150 ${
                isActive
                  ? 'bg-blue-600 text-white shadow-sm shadow-blue-600/40 font-semibold'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <div className="flex items-center gap-3">
                <Icon
                  className={`h-4 w-4 shrink-0 transition-colors ${
                    isActive ? 'text-white' : 'text-slate-500 group-hover:text-slate-200'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </div>
              {item.highlight && !isActive && (
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-blue-400 animate-pulse" />
              )}
            </button>
          );
        })}
      </nav>

      {/* Footer */}
      <div className="border-t border-slate-800 p-4">
        <div className="rounded-xl bg-slate-800/60 border border-slate-700/50 px-3 py-2.5">
          <div className="text-[11px] font-semibold text-slate-300 truncate">
            Nexus Solutions Auto-Engine
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5 truncate">
            Hyderabad, Telangana
          </div>
          <div className="mt-2 flex items-center gap-1.5 text-[10px] text-emerald-400 font-medium">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400 animate-pulse" />
            APScheduler Active
          </div>
        </div>
      </div>
    </aside>
  );
};
