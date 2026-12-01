import React, { useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import {
  Bell, Sun, Moon, LogOut, ShieldCheck, UserCheck, RefreshCw,
  Building2, CheckCircle2, AlertTriangle
} from 'lucide-react';
import { SystemNotification } from '../types';

interface NavbarProps {
  pageTitle: string;
  notifications: SystemNotification[];
  onRefresh: () => void;
  onOpenNotifications: () => void;
  isDataStale?: boolean;
}

export const Navbar: React.FC<NavbarProps> = ({
  pageTitle,
  notifications,
  onRefresh,
  onOpenNotifications,
  isDataStale = false,
}) => {
  const { user, logout, theme, toggleTheme } = useAuth();
  const unreadCount = notifications.filter((n) => !n.is_read).length;

  return (
    <header className="sticky top-0 z-30 flex h-16 w-full items-center justify-between border-b border-slate-200 bg-white/95 px-6 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
      <div className="flex items-center space-x-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
            {pageTitle}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            BALAJI TRADERS &bull; Managed by Nexus Solutions
          </p>
        </div>

        {isDataStale && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-700 border border-amber-200 dark:bg-amber-950/50 dark:border-amber-800 dark:text-amber-300">
            <AlertTriangle className="h-3.5 w-3.5" />
            Tally Data Stale (&gt;7 Days)
          </span>
        )}
      </div>

      <div className="flex items-center space-x-3">
        {/* Refresh Action */}
        <button
          onClick={onRefresh}
          title="Refresh Data"
          className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-700 transition dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
        >
          <RefreshCw className="h-4 w-4" />
        </button>

        {/* Theme Toggle */}
        <button
          onClick={toggleTheme}
          title="Toggle Light/Dark Theme"
          className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-700 transition dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
        >
          {theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
        </button>

        {/* Notification Bell */}
        <button
          onClick={onOpenNotifications}
          className="relative rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-700 transition dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
        >
          <Bell className="h-5 w-5" />
          {unreadCount > 0 && (
            <span className="absolute top-1.5 right-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-rose-500 text-[10px] font-bold text-white ring-2 ring-white dark:ring-slate-900">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}
        </button>

        <div className="h-6 w-px bg-slate-200 dark:bg-slate-800" />

        {/* User Role Badge & Profile */}
        <div className="flex items-center space-x-3">
          <div className="flex flex-col text-right">
            <span className="text-sm font-semibold text-slate-900 dark:text-white">
              {user?.full_name}
            </span>
            <div className="flex items-center justify-end gap-1">
              {user?.role === 'SUPER_ADMIN' ? (
                <span className="inline-flex items-center gap-1 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 border border-indigo-200 dark:bg-indigo-950 dark:border-indigo-800 dark:text-indigo-300">
                  <ShieldCheck className="h-3 w-3" /> NEXUS ADMIN
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 border border-emerald-200 dark:bg-emerald-950 dark:border-emerald-800 dark:text-emerald-300">
                  <Building2 className="h-3 w-3" /> BALAJI TRADERS
                </span>
              )}
            </div>
          </div>

          <button
            onClick={logout}
            title="Sign Out"
            className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-sm hover:bg-slate-50 hover:text-rose-600 transition dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-rose-400"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Logout</span>
          </button>
        </div>
      </div>
    </header>
  );
};
