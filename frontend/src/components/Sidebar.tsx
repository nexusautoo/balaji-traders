import React from 'react';
import { useAuth } from '../contexts/useAuth';
import {
  LayoutGrid, Send, History, Users, Settings, Radio, X
} from 'lucide-react';

interface SidebarProps {
  currentTab: string;
  onSelectTab: (tab: string) => void;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentTab,
  onSelectTab,
  mobileOpen = false,
  onCloseMobile,
}) => {
  const { user } = useAuth();
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';

  const adminNav = [
    { id: 'dashboard', label: '6-Day Batches',      icon: LayoutGrid, highlight: true },
    { id: 'compose',   label: 'Compose & Send',     icon: Send },
    { id: 'history',   label: 'Campaign History',   icon: History },
    { id: 'customers', label: 'Customer Batches',   icon: Users },
    { id: 'settings',  label: 'WhatsApp & Admin',   icon: Settings },
  ];

  const ownerNav = [
    { id: 'dashboard', label: '6-Day Batches',      icon: LayoutGrid, highlight: true },
    { id: 'history',   label: 'Campaign History',   icon: History },
    { id: 'account',   label: 'Account',            icon: Settings },
  ];

  const items = isSuperAdmin ? adminNav : ownerNav;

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
                {isSuperAdmin ? 'Nexus Admin' : 'Campaign Portal'}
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
            WhatsApp Campaigns
          </p>
          {items.map((item) => {
            const Icon = item.icon;
            const isActive = currentTab === item.id;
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
                <div className="flex items-center gap-3">
                  <Icon
                    className={`h-4 w-4 shrink-0 transition-colors ${
                      isActive ? 'text-white' : 'text-slate-500 group-hover:text-slate-200'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </div>
                {item.highlight && !isActive && (
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-blue-400" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Footer */}
        <div className="border-t border-slate-800 p-4">
          <div className="rounded-xl bg-slate-800/60 border border-slate-700/50 px-3 py-2.5">
            <div className="text-[11px] font-semibold text-slate-300 truncate">
              {isSuperAdmin ? 'Manual Batch Sending' : 'Read-Only Campaign Portal'}
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5 truncate">
              Mon–Sat &bull; 150 Customers/Day
            </div>
            <div className="mt-2 flex items-center gap-1.5 text-[10px] text-emerald-400 font-medium">
              <Radio className="h-3 w-3 shrink-0" />
              {isSuperAdmin ? 'Super Admin Send Control' : 'Live Task & Delivery Status'}
            </div>
          </div>
        </div>
      </aside>
    </>
  );
};
