import React from 'react';
import { Building2, Lock } from 'lucide-react';

interface OwnerAccountViewProps {
  triggerToast?: (msg: string, type?: 'success' | 'error') => void;
}

export const OwnerAccountView: React.FC<OwnerAccountViewProps> = () => {
  return (
    <div className="space-y-6 max-w-3xl">
      {/* Business Profile Details */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2 mb-4 border-b border-slate-100 pb-3 dark:border-slate-800">
          <Building2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Client &amp; Account Information
          </h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div>
            <span className="text-slate-400 block font-medium">Business Entity:</span>
            <span className="font-bold text-slate-900 dark:text-white mt-0.5 block text-sm">
              BALAJI TRADERS
            </span>
          </div>

          <div>
            <span className="text-slate-400 block font-medium">Business Owner:</span>
            <span className="font-bold text-slate-900 dark:text-white mt-0.5 block text-sm">
              MUKESH KANODIA
            </span>
          </div>

          <div>
            <span className="text-slate-400 block font-medium">Location:</span>
            <span className="text-slate-800 dark:text-slate-200 mt-0.5 block">
              Hyderabad, Telangana, India
            </span>
          </div>

          <div>
            <span className="text-slate-400 block font-medium">Technology Automation Partner:</span>
            <span className="text-slate-800 dark:text-slate-200 mt-0.5 block">
              Nexus Solutions (P. Vishruth)
            </span>
          </div>
        </div>
      </div>

      {/* Password Managed by Super Admin */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2 mb-3 border-b border-slate-100 pb-3 dark:border-slate-800">
          <Lock className="h-5 w-5 text-blue-600 dark:text-blue-400" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Portal Security &amp; Access Control
          </h3>
        </div>

        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
          Account credentials and password resets are centrally managed by{' '}
          <span className="font-semibold text-slate-900 dark:text-white">Nexus Solutions</span>.
          If you ever need a password change or reset, please contact{' '}
          <span className="font-semibold text-slate-900 dark:text-white">P. Vishruth (Nexus Solutions)</span>{' '}
          and your updated password will be configured and shared directly with you.
        </p>
      </div>
    </div>
  );
};
