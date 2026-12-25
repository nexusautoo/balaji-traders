import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { MessageTemplate, WebhookEventLogItem } from '../../types';
import {
  Radio, Save, Lock, HardDrive, ShieldAlert,
  FileText, RefreshCw, Send, PlugZap, Activity
} from 'lucide-react';

interface SettingsViewProps {
  triggerToast: (msg: string, type?: 'success' | 'error') => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({ triggerToast }) => {
  const [settingsData, setSettingsData] = useState<Record<string, string>>({});
  const [apiTokenInput, setApiTokenInput] = useState('');
  const [appSecretInput, setAppSecretInput] = useState('');
  const [diagnostics, setDiagnostics] = useState<any>(null);
  const [templates, setTemplates] = useState<MessageTemplate[]>([]);
  const [webhookLogs, setWebhookLogs] = useState<WebhookEventLogItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isTestingMeta, setIsTestingMeta] = useState(false);
  const [isSyncingTemplates, setIsSyncingTemplates] = useState(false);
  const [isBackingUp, setIsBackingUp] = useState(false);

  const [testPhone, setTestPhone] = useState('');
  const [testMsg, setTestMsg] = useState('Balaji Traders wholesale offer test message.');
  const [isSendingTest, setIsSendingTest] = useState(false);

  const [currPassword, setCurrPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isChangingPass, setIsChangingPass] = useState(false);

  const [ownerResetPassword, setOwnerResetPassword] = useState('');
  const [isResettingOwner, setIsResettingOwner] = useState(false);

  const fetchSettings = async () => {
    setIsLoading(true);
    try {
      const [res, diag, tmpls, wLogs] = await Promise.all([
        api.getSettings(),
        api.getSettingsDiagnostics().catch(() => null),
        api.getTemplates().catch(() => []),
        api.getWebhookLogs().catch(() => []),
      ]);
      setSettingsData(res);
      setDiagnostics(diag);
      setTemplates(tmpls);
      setWebhookLogs(wLogs);
    } catch {
      // handled cleanly
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [res, diag, tmpls, wLogs] = await Promise.all([
          api.getSettings(),
          api.getSettingsDiagnostics().catch(() => null),
          api.getTemplates().catch(() => []),
          api.getWebhookLogs().catch(() => []),
        ]);
        if (!active) return;
        setSettingsData(res);
        setDiagnostics(diag);
        setTemplates(tmpls);
        setWebhookLogs(wLogs);
      } catch {
        // handled cleanly
      } finally {
        if (active) setIsLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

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

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      const payload: Record<string, string> = { ...settingsData };
      if (apiTokenInput.trim()) {
        payload.whatsapp_api_token = apiTokenInput.trim();
      }
      if (appSecretInput.trim()) {
        payload.whatsapp_app_secret = appSecretInput.trim();
      }
      await api.updateSettings(payload);
      setApiTokenInput('');
      setAppSecretInput('');
      triggerToast('WhatsApp API settings saved securely!', 'success');
      fetchSettings();
    } catch (err: any) {
      triggerToast(err.message || 'Failed to update settings', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleTestMetaConnection = async () => {
    setIsTestingMeta(true);
    try {
      const res = await api.testMetaConnection();
      triggerToast(res.message || 'Connection test finished', res.success ? 'success' : 'error');
    } catch (err: any) {
      triggerToast(err?.message || 'Meta connection test failed', 'error');
    } finally {
      setIsTestingMeta(false);
    }
  };

  const handleSyncMetaTemplates = async () => {
    setIsSyncingTemplates(true);
    try {
      const res = await api.syncMetaTemplates();
      triggerToast(res.message || 'Templates synced from Meta!', 'success');
      fetchSettings();
    } catch (err: any) {
      triggerToast(err?.message || 'Failed to sync Meta templates', 'error');
    } finally {
      setIsSyncingTemplates(false);
    }
  };

  const handleSendSingleTest = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSendingTest(true);
    try {
      const res = await api.sendSingleTestMessage({
        phone_number: testPhone.trim(),
        message_text: testMsg.trim(),
      });
      triggerToast(res.message || '1 test message sent!', 'success');
    } catch (err: any) {
      triggerToast(err?.message || 'Single test send failed', 'error');
    } finally {
      setIsSendingTest(false);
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
                {diagnostics.effective_provider === 'meta' ? 'LIVE META API' : 'PRE-LAUNCH TEST MODE'}
              </span>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                DB: {diagnostics.database_backend?.toUpperCase()}
              </span>
            </div>

            {diagnostics.database_backend === 'sqlite' && (
              <button
                type="button"
                onClick={handleManualBackup}
                disabled={isBackingUp}
                className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <HardDrive className="h-3.5 w-3.5" />
                <span>{isBackingUp ? 'Backing up...' : 'Backup DB Now'}</span>
              </button>
            )}
          </div>

          <div className="mt-3 grid grid-cols-2 sm:grid-cols-6 gap-2 text-[11px]">
            <div className={`rounded-lg px-2.5 py-1.5 border ${diagnostics.meta_token_configured ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/30 dark:border-emerald-900 dark:text-emerald-300' : 'border-slate-200 bg-slate-50 text-slate-600 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-400'}`}>
              Token: <strong>{diagnostics.meta_token_configured ? 'Ready' : 'Missing'}</strong>
            </div>
            <div className={`rounded-lg px-2.5 py-1.5 border ${diagnostics.meta_app_secret_configured ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/30 dark:border-emerald-900 dark:text-emerald-300' : 'border-rose-200 bg-rose-50 text-rose-800 dark:bg-rose-950/30 dark:border-rose-900 dark:text-rose-300'}`}>
              App Secret: <strong>{diagnostics.meta_app_secret_configured ? 'Ready' : 'Missing'}</strong>
            </div>
            <div className={`rounded-lg px-2.5 py-1.5 border ${diagnostics.phone_number_id_configured ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/30 dark:border-emerald-900 dark:text-emerald-300' : 'border-slate-200 bg-slate-50 text-slate-600 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-400'}`}>
              Phone ID: <strong>{diagnostics.phone_number_id_configured ? 'Ready' : 'Missing'}</strong>
            </div>
            <div className={`rounded-lg px-2.5 py-1.5 border ${diagnostics.waba_id_configured ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/30 dark:border-emerald-900 dark:text-emerald-300' : 'border-slate-200 bg-slate-50 text-slate-600 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-400'}`}>
              WABA ID: <strong>{diagnostics.waba_id_configured ? 'Ready' : 'Missing'}</strong>
            </div>
            <div className={`rounded-lg px-2.5 py-1.5 border ${diagnostics.text_template_approved ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/30 dark:border-emerald-900 dark:text-emerald-300' : 'border-amber-200 bg-amber-50 text-amber-800 dark:bg-amber-950/30 dark:border-amber-900 dark:text-amber-300'}`}>
              Text Template: <strong>{diagnostics.text_template_approved ? 'Approved' : 'Pending'}</strong>
            </div>
            <div className={`rounded-lg px-2.5 py-1.5 border ${diagnostics.image_template_approved ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/30 dark:border-emerald-900 dark:text-emerald-300' : 'border-amber-200 bg-amber-50 text-amber-800 dark:bg-amber-950/30 dark:border-amber-900 dark:text-amber-300'}`}>
              Image Template: <strong>{diagnostics.image_template_approved ? 'Approved' : 'Pending'}</strong>
            </div>
          </div>

          {diagnostics.requested_provider === 'meta' && !diagnostics.meta_app_secret_configured && (
            <div className="mt-3 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
              <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
              <span>
                <strong>Incoming WhatsApp Replies Blocked (HTTP 403):</strong> Meta App Secret (<code className="font-mono font-bold">WHATSAPP_APP_SECRET</code>) is missing. Paste your App Secret from Meta App Dashboard &rarr; App Settings &rarr; Basic below so incoming customer replies and delivery statuses are accepted!
              </span>
            </div>
          )}

          {diagnostics.requested_provider === 'meta' && !diagnostics.meta_token_configured && (
            <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
              <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
              <span>
                Live Meta mode is selected, but the Meta Access Token is not saved yet. Enter it below or set <code className="font-mono font-bold">WHATSAPP_API_TOKEN</code> on Render.
              </span>
            </div>
          )}
        </div>
      )}

      {/* WhatsApp Meta Cloud API Settings */}
      <form onSubmit={handleSave} className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Radio className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Official Meta WhatsApp Cloud API Credentials
            </h3>
          </div>
          <span className="text-[11px] text-slate-400 font-mono">
            Webhook: /api/webhooks/whatsapp
          </span>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
            Active Messaging Mode
          </label>
          <select
            value={settingsData.whatsapp_provider || 'mock'}
            onChange={(e) => setSettingsData({ ...settingsData, whatsapp_provider: e.target.value })}
            className="mt-1 w-full rounded-md border border-slate-300 p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          >
            <option value="mock">SANDBOX TEST MODE (Pre-Launch — No Real WhatsApp Charges)</option>
            <option value="worker">EXTERNAL PLAYWRIGHT WORKER (Local Windows Script Sync)</option>
            <option value="meta">LIVE META WHATSAPP CLOUD API (Production Sending)</option>
          </select>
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
              placeholder="Paste Meta Phone Number ID"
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
              placeholder="Paste Meta WABA ID"
              className="mt-1 w-full rounded-md border border-slate-300 p-2 text-xs font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Meta System User Access Token (Write-Only)
            </label>
            <input
              type="password"
              value={apiTokenInput}
              onChange={(e) => setApiTokenInput(e.target.value)}
              placeholder={diagnostics?.meta_token_configured ? 'Saved on server (leave blank to keep)' : 'Paste permanent EAAG... access token'}
              className="mt-1 w-full rounded-md border border-slate-300 p-2 text-xs font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Meta App Secret for Webhooks (Write-Only)
            </label>
            <input
              type="password"
              value={appSecretInput}
              onChange={(e) => setAppSecretInput(e.target.value)}
              placeholder={diagnostics?.meta_app_secret_configured ? 'Saved on server (leave blank to keep)' : 'Paste Meta App Secret'}
              className="mt-1 w-full rounded-md border border-slate-300 p-2 text-xs font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Text Promo Template Name
            </label>
            <input
              type="text"
              value={settingsData.promo_text_template_name || 'balaji_promo_text'}
              onChange={(e) => setSettingsData({ ...settingsData, promo_text_template_name: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 p-2 text-xs font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Image Promo Template Name
            </label>
            <input
              type="text"
              value={settingsData.promo_image_template_name || 'balaji_promo_image'}
              onChange={(e) => setSettingsData({ ...settingsData, promo_image_template_name: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 p-2 text-xs font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Template Language Code
            </label>
            <input
              type="text"
              value={settingsData.promo_template_language || 'en'}
              onChange={(e) => setSettingsData({ ...settingsData, promo_template_language: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 p-2 text-xs font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={handleTestMetaConnection}
            disabled={isTestingMeta || isLoading}
            className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <PlugZap className="h-4 w-4 text-emerald-600" />
            <span>{isTestingMeta ? 'Checking...' : 'Verify Meta Connection (Free)'}</span>
          </button>
          <button
            type="button"
            onClick={handleSyncMetaTemplates}
            disabled={isSyncingTemplates || isLoading}
            className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <RefreshCw className={`h-4 w-4 text-blue-600 ${isSyncingTemplates ? 'animate-spin' : ''}`} />
            <span>{isSyncingTemplates ? 'Syncing...' : 'Sync Meta Templates'}</span>
          </button>
          <button
            type="submit"
            disabled={isSaving || isLoading}
            className="flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-blue-500 disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            <span>{isSaving ? 'Saving...' : 'Save WhatsApp Settings'}</span>
          </button>
        </div>
      </form>

      {/* Send 1 Test Message Before Sending to 150 Customers */}
      <form onSubmit={handleSendSingleTest} className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-4">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
          <Send className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Safe 1-Phone Live Test (Verify Before Sending to 150 Customers)
          </h3>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Sends <strong>only 1 message</strong> to your own WhatsApp number using the active mode (
          {isLoading || !diagnostics
            ? 'Loading mode...'
            : diagnostics.effective_provider === 'meta'
            ? 'LIVE META API'
            : 'SANDBOX / MOCK MODE'}
          ) so you can confirm template formatting without billing 150 contacts.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">Your Test Mobile Number *</label>
            <input
              type="text"
              required
              value={testPhone}
              onChange={(e) => setTestPhone(e.target.value)}
              placeholder="e.g. 9876543210"
              className="mt-1 w-full rounded-md border border-slate-300 p-2 text-xs font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">Test Promo Message *</label>
            <input
              type="text"
              required
              value={testMsg}
              onChange={(e) => setTestMsg(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={isSendingTest}
            className="flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-500 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            <span>{isSendingTest ? 'Sending 1 Test...' : 'Send 1 Test Message'}</span>
          </button>
        </div>
      </form>

      {/* Meta Approved Marketing Templates */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-blue-600 dark:text-blue-400" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Meta Marketing Templates Status
            </h3>
          </div>
          <button
            type="button"
            onClick={handleSyncMetaTemplates}
            disabled={isSyncingTemplates || isLoading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-100 disabled:opacity-50 dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-300"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isSyncingTemplates ? 'animate-spin' : ''}`} />
            <span>{isSyncingTemplates ? 'Syncing from Meta...' : 'Sync Templates from Meta'}</span>
          </button>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Template approval status comes directly from your Meta WhatsApp Business Account via <strong>Sync Templates from Meta</strong>. Live sends are blocked unless the selected template is <strong className="text-emerald-600">APPROVED</strong> by Meta.
        </p>

        <div className="space-y-3">
          {templates.map((t) => (
            <div
              key={t.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800"
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                    {t.template_name}
                  </span>
                  <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold">
                    {t.header_type === 'IMAGE' ? 'IMAGE + TEXT' : 'TEXT ONLY'}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      t.approval_status === 'APPROVED'
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                    }`}
                  >
                    {t.approval_status}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 mt-1 whitespace-pre-line">{t.body_text}</p>
              </div>
              {t.meta_template_id && (
                <span className="text-[10px] font-mono text-slate-400">
                  Meta ID: {t.meta_template_id}
                </span>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Recent Webhook Deliveries Diagnostic */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Activity className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Recent Meta Webhook Deliveries (Diagnostics)
            </h3>
          </div>
          <button
            type="button"
            onClick={fetchSettings}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
          >
            <RefreshCw className="h-3 w-3" />
            <span>Refresh</span>
          </button>
        </div>

        {webhookLogs.length === 0 ? (
          <div className="space-y-2 text-xs text-slate-600 dark:text-slate-300">
            <p>
              No webhook events logged yet since this upgrade went live. Once configured, every incoming customer reply and WhatsApp delivery status from today/tomorrow onward will log here automatically.
            </p>
            <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-3 text-[11px] text-blue-950 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-200 space-y-1">
              <p className="font-bold">Where to check on Meta (not Meta Business Suite — use Meta Developers):</p>
              <p>1. Open <code className="font-mono">developers.facebook.com/apps</code> &rarr; your App &rarr; <strong>WhatsApp &rarr; Configuration &rarr; Webhook</strong>.</p>
              <p>2. Callback URL: <code className="font-mono font-semibold">https://balaji-traders-cr2r.onrender.com/api/webhooks/whatsapp</code> (note: opening this URL in Chrome shows ready status — only Meta sends verification/webhook params).</p>
              <p>3. Under <strong>Webhook fields &rarr; Manage</strong>, subscribe to <code className="font-mono font-semibold">messages</code> (and <code className="font-mono font-semibold">smb_message_echoes</code> / <code className="font-mono font-semibold">history</code> if WhatsApp Business App Coexistence is connected).</p>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto max-h-60 rounded-lg border border-slate-200 dark:border-slate-800">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="px-3 py-2 font-semibold">Time (IST)</th>
                  <th className="px-3 py-2 font-semibold">HTTP</th>
                  <th className="px-3 py-2 font-semibold">HMAC</th>
                  <th className="px-3 py-2 font-semibold">Summary</th>
                  <th className="px-3 py-2 font-semibold">Error</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {webhookLogs.map((w) => (
                  <tr key={w.id}>
                    <td className="px-3 py-1.5 whitespace-nowrap text-slate-500">
                      {new Date(w.received_at.endsWith('Z') ? w.received_at : `${w.received_at}Z`).toLocaleString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                        timeZone: 'Asia/Kolkata',
                      })}
                    </td>
                    <td className="px-3 py-1.5 font-mono font-bold">
                      <span className={w.http_status === 200 ? 'text-emerald-600' : 'text-rose-600'}>
                        {w.http_status}
                      </span>
                    </td>
                    <td className="px-3 py-1.5">
                      {w.signature_valid === true ? 'Valid' : w.signature_valid === false ? 'Failed' : '-'}
                    </td>
                    <td className="px-3 py-1.5">{w.event_summary || '-'}</td>
                    <td className="px-3 py-1.5 text-rose-600">{w.error_detail || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Super Admin Password */}
      <form onSubmit={handlePasswordChange} className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-4">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
          <Lock className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Super Admin Security — Change Password
          </h3>
        </div>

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
