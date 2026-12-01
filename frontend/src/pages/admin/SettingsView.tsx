import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { Radio, Save, Clock, Lock, HardDrive, ShieldAlert } from 'lucide-react';

interface SettingsViewProps {
  triggerToast: (msg: string, type?: 'success' | 'error') => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({ triggerToast }) => {
  const [settingsData, setSettingsData] = useState<Record<string, string>>({});
  const [diagnostics, setDiagnostics] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isBackingUp, setIsBackingUp] = useState(false);

  const [currPassword, setCurrPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isChangingPass, setIsChangingPass] = useState(false);

  const [ownerResetPassword, setOwnerResetPassword] = useState('');
  const [isResettingOwner, setIsResettingOwner] = useState(false);

  const fetchSettings = async () => {
    setIsLoading(true);
    try {
      const [res, diag] = await Promise.all([
        api.getSettings(),
        api.getSettingsDiagnostics().catch(() => null),
      ]);
      setSettingsData(res);
      setDiagnostics(diag);
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoading(false);
    }
  };

  const handleManualBackup = async () => {
    setIsBackingUp(true);
    try {
      const res = await api.createDatabaseBackup();
      triggerToast(res.message || 'Backup created!', res.success ? 'success' : 'error');
    } catch (err: any) {
      triggerToast(err.message || 'Backup failed', 'error');
    } finally {
      setIsBackingUp(false);
    }
  };

  useEffect(() => {
    fetchSettings();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      await api.updateSettings(settingsData);
      triggerToast('System settings updated successfully!', 'success');
      fetchSettings();
    } catch (err: any) {
      triggerToast(err.message || 'Failed to update settings', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      triggerToast('New passwords do not match!', 'error');
      return;
    }
    setIsChangingPass(true);
    try {
      await api.changePassword({
        current_password: currPassword,
        new_password: newPassword,
      });
      triggerToast('Super Admin password updated successfully!', 'success');
      setCurrPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err: any) {
      triggerToast(err.message || 'Failed to update password', 'error');
    } finally {
      setIsChangingPass(false);
    }
  };

  const handleResetOwnerPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsResettingOwner(true);
    try {
      const res = await api.resetOwnerPassword(ownerResetPassword);
      triggerToast(res.message || 'Business Owner password reset!', 'success');
      setOwnerResetPassword('');
    } catch (err: any) {
      triggerToast(err.message || 'Failed to reset client password', 'error');
    } finally {
      setIsResettingOwner(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      {diagnostics && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="font-bold text-slate-800 dark:text-white">Runtime Status:</span>
              <span
                className={`rounded-full px-2.5 py-0.5 font-semibold ${
                  diagnostics.effective_provider === 'meta'
                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                    : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                }`}
              >
                Active: {diagnostics.effective_provider.toUpperCase()}
              </span>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                DB: {diagnostics.database_backend?.toUpperCase()}
              </span>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                Mode: {diagnostics.frontend_bundled ? 'Single-Process Light' : 'Dev Split'}
              </span>
            </div>

            {diagnostics.database_backend === 'sqlite' && (
              <button
                type="button"
                onClick={handleManualBackup}
                disabled={isBackingUp}
                className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <HardDrive className="h-3.5 w-3.5" />
                <span>{isBackingUp ? 'Backing up...' : 'Backup DB Now'}</span>
              </button>
            )}
          </div>

          {diagnostics.requested_provider === 'meta' && !diagnostics.meta_token_configured && (
            <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
              <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
              <span>
                Meta provider is selected, but <code className="font-mono font-bold">WHATSAPP_API_TOKEN</code> is not set in <code className="font-mono">.env</code>. Running safely in Mock mode until your Meta API token is added.
              </span>
            </div>
          )}
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-6">
        {/* WhatsApp Meta Cloud API Settings */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2 mb-4 border-b border-slate-100 pb-3 dark:border-slate-800">
            <Radio className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Official WhatsApp Business Cloud API Configuration
            </h3>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Active Messaging Provider
              </label>
              <select
                value={settingsData.whatsapp_provider || 'mock'}
                onChange={(e) => setSettingsData({ ...settingsData, whatsapp_provider: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                <option value="mock">MOCK PROVIDER (Simulation & Testing Mode)</option>
                <option value="meta">META CLOUD API (Official WhatsApp Business Production Mode)</option>
              </select>
              <span className="text-[11px] text-slate-400 mt-0.5 block">
                In Mock mode, messages generate valid Meta WhatsApp IDs and update delivery statuses safely without live SMS charges.
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Phone Number ID
                </label>
                <input
                  type="text"
                  value={settingsData.whatsapp_phone_number_id || ''}
                  onChange={(e) => setSettingsData({ ...settingsData, whatsapp_phone_number_id: e.target.value })}
                  placeholder="e.g. 109876543210123"
                  className="mt-1 w-full rounded-md border border-slate-300 p-2 text-xs font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  WhatsApp Business Account (WABA) ID
                </label>
                <input
                  type="text"
                  value={settingsData.whatsapp_business_account_id || ''}
                  onChange={(e) => setSettingsData({ ...settingsData, whatsapp_business_account_id: e.target.value })}
                  placeholder="e.g. 987654321098765"
                  className="mt-1 w-full rounded-md border border-slate-300 p-2 text-xs font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Webhook Verification Token
              </label>
              <input
                type="text"
                value="nexus_balaji_verify_token_2026"
                readOnly
                className="mt-1 w-full rounded-md border border-slate-300 bg-slate-50 p-2 text-xs font-mono text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-400"
              />
              <span className="text-[11px] text-slate-400 mt-0.5 block">
                Provide this token in Meta App Dashboard &gt; WhatsApp &gt; Configuration &gt; Webhooks.
              </span>
            </div>
          </div>
        </div>

        {/* Operational Schedule Settings */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2 mb-4 border-b border-slate-100 pb-3 dark:border-slate-800">
            <Clock className="h-5 w-5 text-blue-600 dark:text-blue-400" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Automation & Staleness Safeguards
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Monday Execution Time (IST)
              </label>
              <input
                type="text"
                value={settingsData.monday_execution_time || '10:00'}
                onChange={(e) => setSettingsData({ ...settingsData, monday_execution_time: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 p-2 text-xs font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Tally Staleness Threshold (Days)
              </label>
              <input
                type="number"
                value={settingsData.staleness_threshold_days || '7'}
                onChange={(e) => setSettingsData({ ...settingsData, staleness_threshold_days: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 p-2 text-xs font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800">
            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Missed-Monday Catch-Up (Zero-Cost PC Mode)
                </span>
                <span className="block text-[11px] text-slate-400">
                  If the office PC or laptop is switched on after 10:00 AM on Monday, automatically catch up the weekly statement run once.
                </span>
              </div>
              <input
                type="checkbox"
                checked={(settingsData.monday_catchup_enabled ?? 'true').toLowerCase() !== 'false'}
                onChange={(e) =>
                  setSettingsData({ ...settingsData, monday_catchup_enabled: e.target.checked ? 'true' : 'false' })
                }
                className="h-4 w-4 rounded border-slate-300 text-blue-600"
              />
            </label>
          </div>
        </div>

        {/* Save Changes */}
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={isSaving || isLoading}
            className="flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-blue-500 disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            <span>{isSaving ? 'Saving...' : 'Save All Settings'}</span>
          </button>
        </div>
      </form>

      {/* Super Admin Security — Change Password */}
      <form onSubmit={handlePasswordChange} className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-4">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
          <Lock className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Super Admin Security — Change Password
          </h3>
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400">
          Update the Nexus Admin portal password immediately before deploying to production.
        </p>

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
            Current Password *
          </label>
          <input
            type="password"
            required
            value={currPassword}
            onChange={(e) => setCurrPassword(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              New Password *
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Confirm New Password *
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={isChangingPass}
            className="flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-500 disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            <span>{isChangingPass ? 'Updating...' : 'Update Admin Password'}</span>
          </button>
        </div>
      </form>

      {/* Client Support — Reset Business Owner Password */}
      <form onSubmit={handleResetOwnerPassword} className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-4">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
          <Lock className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Client Support — Reset Business Owner Password (balaji_owner)
          </h3>
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400">
          If Mukesh Kanodia forgets his password, set a new temporary password here and share it securely with him. Passwords are stored securely hashed and never logged in plaintext.
        </p>

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
            New Password for balaji_owner *
          </label>
          <input
            type="password"
            required
            minLength={6}
            value={ownerResetPassword}
            onChange={(e) => setOwnerResetPassword(e.target.value)}
            placeholder="Minimum 6 characters"
            className="mt-1 w-full rounded-md border border-slate-300 p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={isResettingOwner}
            className="flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-500 disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            <span>{isResettingOwner ? 'Resetting...' : 'Reset Client Password'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
