import React from 'react';
import { X, Check, Bell, AlertTriangle, Info, MessageSquare, UserPlus } from 'lucide-react';
import { SystemNotification } from '../types';

interface NotificationDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  notifications: SystemNotification[];
  onMarkRead: (id: number) => void;
  onSelectNotification?: (notification: SystemNotification) => void;
}

export const NotificationDrawer: React.FC<NotificationDrawerProps> = ({
  isOpen,
  onClose,
  notifications,
  onMarkRead,
  onSelectNotification,
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 overflow-hidden">
      <div
        className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs transition-opacity"
        onClick={onClose}
      />
      <div className="fixed inset-y-0 right-0 flex max-w-full pl-10">
        <div className="w-screen max-w-md border-l border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
          <div className="flex h-16 items-center justify-between border-b border-slate-200 px-6 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <Bell className="h-5 w-5 text-blue-600 dark:text-blue-400" />
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Notifications
              </h3>
            </div>
            <button
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="h-[calc(100vh-4rem)] overflow-y-auto p-4 space-y-3">
            {notifications.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-400">
                No notifications right now.
              </div>
            ) : (
              notifications.map((n) => (
                <div
                  key={n.id}
                  onClick={() => {
                    if (onSelectNotification) {
                      onSelectNotification(n);
                    }
                  }}
                  className={`relative rounded-xl border p-4 transition ${
                    onSelectNotification ? 'cursor-pointer hover:border-blue-400' : ''
                  } ${
                    n.is_read
                      ? 'border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-900/40 opacity-80'
                      : 'border-blue-200 bg-blue-50/40 dark:border-blue-900/60 dark:bg-blue-950/20'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {n.category === 'INBOX' ? (
                        <MessageSquare className="h-4 w-4 text-emerald-500 shrink-0" />
                      ) : n.category === 'CUSTOMER_SYNC' ? (
                        <UserPlus className="h-4 w-4 text-indigo-500 shrink-0" />
                      ) : n.category === 'AUTOMATION' ? (
                        <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0" />
                      ) : (
                        <Info className="h-4 w-4 text-blue-500 shrink-0" />
                      )}
                      <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                        {n.title}
                      </h4>
                    </div>
                    {!n.is_read && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onMarkRead(n.id);
                        }}
                        title="Mark as read"
                        className="rounded p-1 text-slate-400 hover:text-blue-600 transition dark:hover:text-blue-400"
                      >
                        <Check className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {n.message}
                  </p>
                  <div className="mt-2 flex items-center justify-between text-[10px] text-slate-400">
                    <span>
                      {new Date(n.created_at).toLocaleString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    {n.link && (
                      <span className="font-semibold text-blue-600 dark:text-blue-400">
                        Open &rarr;
                      </span>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
