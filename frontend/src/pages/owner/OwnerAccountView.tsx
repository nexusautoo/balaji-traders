import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { PortalReadonlySettings } from '../../types';
import { Building2, Lock, Radio, CheckCircle2, AlertTriangle } from 'lucide-react';

interface OwnerAccountViewProps {
  triggerToast?: (msg: string, type?: 'success' | 'error') => void;
}

export const OwnerAccountView: React.FC<OwnerAccountViewProps> = () => {
  const [portal, setPortal] = useState<PortalReadonlySettings | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const res = await api.getPortalSettings();
        setPortal(res);
      } catch {
        // fallback cleanly to static display
      }
    })();
  }, []);

  return (
    <div className="space-y-6 max-w-3xl">
      {/* Business Profile Details */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2 mb-4 border-b border-slate-100 pb-3 dark:border-slate-800">
          <Building2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Portal &amp; Business Information (Read-Only)
          </h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div>
            <span className="text-slate-400 block font-medium">Business Entity:</span>
            <span className="font-bold text-slate-900 dark:text-white mt-0.5 block text-sm">
              {portal?.client_name || 'BALAJI TRADERS'}
            </span>
          </div>

          <div>
            <span className="text-slate-400 block font-medium">Business Owner:</span>
            <span className="font-bold text-slate-900 dark:text-white mt-0.5 block text-sm">
              {portal?.client_owner || 'MUKESH KANODIA'}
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
              {portal ? `${portal.vendor_name} (${portal.vendor_contact})` : 'Nexus Solutions (P. Vishruth)'}
            </span>
          </div>
        </div>
      </div>

      {/* WhatsApp Portal Status (Read-Only, Zero Secrets) */}
      {portal && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <Radio className="h-5 w-5 text-blue-600 dark:text-blue-400" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                WhatsApp Cloud API Status (Read-Only)
              </h3>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                portal.effective_provider === 'meta'
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
              }`}
            >
              {portal.effective_provider === 'meta' ? 'LIVE META API' : 'SANDBOX / TEST MODE'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
              <span className="text-slate-400 block">Text Template ({portal.text_template_name})</span>
              <span className="mt-1 inline-flex items-center gap-1 font-bold">
                {portal.text_template_approved ? (
                  <><CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Approved</>
                ) : (
                  <><AlertTriangle className="h-3.5 w-3.5 text-amber-600" /> Pending Meta Approval</>
                )}
              </span>
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
              <span className="text-slate-400 block">Image Template ({portal.image_template_name})</span>
              <span className="mt-1 inline-flex items-center gap-1 font-bold">
                {portal.image_template_approved ? (
                  <><CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Approved</>
                ) : (
                  <><AlertTriangle className="h-3.5 w-3.5 text-amber-600" /> Pending Meta Approval</>
                )}
              </span>
            </div>
          </div>

          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            API tokens, Meta webhook secrets, and bulk campaign send controls are managed exclusively by Nexus Solutions for security.
          </p>
        </div>
      )}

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
