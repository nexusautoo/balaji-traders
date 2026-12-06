import React, { useCallback, useEffect, useState } from 'react';
import { api, invalidateBatchCache } from '../services/api';
import { useAuth } from '../contexts/useAuth';
import { AuthImage } from '../components/AuthImage';
import { CampaignProgressDetail, CampaignReadiness } from '../types';
import {
  ArrowLeft, RefreshCw, RotateCcw, CheckCheck,
  XCircle, Clock, Send, Search, Radio, AlertTriangle
} from 'lucide-react';

interface CampaignProgressViewProps {
  campaignId: number;
  onBack: () => void;
  triggerToast: (msg: string, type?: 'success' | 'error') => void;
}

export const CampaignProgressView: React.FC<CampaignProgressViewProps> = ({
  campaignId,
  onBack,
  triggerToast,
}) => {
  const { user } = useAuth();
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';
  const [detail, setDetail] = useState<CampaignProgressDetail | null>(null);
  const [readiness, setReadiness] = useState<CampaignReadiness | null>(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isRetrying, setIsRetrying] = useState(false);
  const [isSimulating, setIsSimulating] = useState(false);

  const loadProgress = useCallback(async () => {
    try {
      const [pRes, rRes] = await Promise.all([
        api.getCampaignProgress(campaignId, statusFilter || undefined, search || undefined),
        api.getCampaignReadiness(false),
      ]);
      setDetail(pRes);
      setReadiness(rRes);
      if (pRes.campaign.pending_count === 0) {
        invalidateBatchCache();
      }
    } catch (err: any) {
      triggerToast(err?.message || 'Failed to load campaign progress', 'error');
    } finally {
      setIsLoading(false);
    }
  }, [campaignId, statusFilter, search, triggerToast]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [pRes, rRes] = await Promise.all([
          api.getCampaignProgress(campaignId, statusFilter || undefined, search || undefined),
          api.getCampaignReadiness(false),
        ]);
        if (!active) return;
        setDetail(pRes);
        setReadiness(rRes);
      } catch (err: any) {
        if (active) {
          triggerToast(err?.message || 'Failed to load campaign progress', 'error');
        }
      } finally {
        if (active) setIsLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [campaignId, statusFilter, search, triggerToast]);

  // Auto-poll every 1.5s while sending or queued
  const campaignStatus = detail?.campaign.status;
  useEffect(() => {
    if (campaignStatus === 'QUEUED' || campaignStatus === 'SENDING') {
      const timer = setInterval(() => {
        void loadProgress();
      }, 1500);
      return () => clearInterval(timer);
    }
  }, [campaignStatus, loadProgress]);

  const handleRetryFailed = async () => {
    setIsRetrying(true);
    try {
      const res = await api.retryFailedCampaign(campaignId);
      triggerToast(res.message || 'Retrying failed recipients...', 'success');
      await loadProgress();
    } catch (err: any) {
      triggerToast(err?.message || 'No eligible failed messages to retry', 'error');
    } finally {
      setIsRetrying(false);
    }
  };

  const handleSimulateWebhooks = async () => {
    setIsSimulating(true);
    try {
      const res = await api.simulateMockWebhooks(campaignId);
      const failNote = res.simulated_failed > 0 ? `, ${res.simulated_failed} transient failed` : '';
      triggerToast(
        `Simulated delivery webhook: ${res.updated_delivered} delivered, ${res.updated_read} read${failNote}.`,
        'success'
      );
      void loadProgress();
    } catch (err: any) {
      triggerToast(err?.message || 'Failed to simulate webhooks', 'error');
    } finally {
      setIsSimulating(false);
    }
  };

  if (isLoading || !detail) {
    return (
      <div className="flex h-72 items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-600 border-t-transparent" />
      </div>
    );
  }

  const c = detail.campaign;
  const isMock = readiness?.effective_provider === 'mock';

  return (
    <div className="space-y-6">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {isSuperAdmin && isMock && c.pending_count === 0 && c.submitted_count > c.read_count && (
            <button
              onClick={handleSimulateWebhooks}
              disabled={isSimulating}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-300 disabled:opacity-50"
            >
              <Radio className="h-3.5 w-3.5" />
              <span>{isSimulating ? 'Simulating...' : 'Simulate Delivery Webhooks (Sandbox)'}</span>
            </button>
          )}

          {isSuperAdmin && c.failed_count > 0 && (
            <button
              onClick={handleRetryFailed}
              disabled={isRetrying}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-amber-500 disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{isRetrying ? 'Retrying...' : 'Retry Eligible Failed'}</span>
            </button>
          )}

          <button
            onClick={loadProgress}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Campaign Header + Progress Bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-[11px] font-bold text-blue-800 dark:bg-blue-950 dark:text-blue-300">
                {c.batch_day} BATCH
              </span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                  c.status === 'COMPLETED'
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                    : c.status === 'PARTIAL'
                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                    : c.status === 'FAILED'
                    ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                    : 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300'
                }`}
              >
                {c.status}
              </span>
            </div>
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">{c.name}</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 whitespace-pre-wrap max-w-2xl">
              {c.message_text}
            </p>
          </div>

          {c.image_preview_url && (
            <AuthImage
              src={c.image_preview_url}
              alt={c.image_filename || 'Campaign attachment'}
              className="h-20 w-20 rounded-xl object-cover border border-slate-200 dark:border-slate-700"
            />
          )}
        </div>

        {c.error_summary && (
          <div className="flex items-start gap-2 rounded-lg bg-rose-50 p-3 text-xs text-rose-800 border border-rose-200 dark:bg-rose-950/40 dark:border-rose-900 dark:text-rose-200">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{c.error_summary}</span>
          </div>
        )}

        {/* Progress Bar */}
        <div>
          <div className="flex items-center justify-between text-xs font-bold mb-1.5">
            <span className="text-slate-700 dark:text-slate-300">
              Sending Progress
            </span>
            <span className="text-blue-600 dark:text-blue-400">
              {c.progress_percent}%
            </span>
          </div>
          <div className="h-3 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className="h-full rounded-full bg-gradient-to-r from-blue-600 to-emerald-500 transition-all duration-300"
              style={{ width: `${c.progress_percent}%` }}
            />
          </div>
        </div>

        {/* 6 Stat Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40">
            <span className="text-[10px] font-bold uppercase text-slate-400">Total Recipients</span>
            <div className="mt-1 text-xl font-extrabold text-slate-900 dark:text-white">{c.target_count}</div>
          </div>
          <div className="rounded-xl border border-blue-200 p-3.5 dark:border-blue-900/60 bg-blue-50/40 dark:bg-blue-950/20">
            <span className="text-[10px] font-bold uppercase text-blue-600 dark:text-blue-400">Submitted</span>
            <div className="mt-1 text-xl font-extrabold text-blue-700 dark:text-blue-300">{c.submitted_count}</div>
          </div>
          <div className="rounded-xl border border-emerald-200 p-3.5 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20">
            <span className="text-[10px] font-bold uppercase text-emerald-600 dark:text-emerald-400">Delivered</span>
            <div className="mt-1 text-xl font-extrabold text-emerald-700 dark:text-emerald-300">{c.delivered_count}</div>
          </div>
          <div className="rounded-xl border border-teal-200 p-3.5 dark:border-teal-900/60 bg-teal-50/40 dark:bg-teal-950/20">
            <span className="text-[10px] font-bold uppercase text-teal-600 dark:text-teal-400">Read</span>
            <div className="mt-1 text-xl font-extrabold text-teal-700 dark:text-teal-300">{c.read_count}</div>
          </div>
          <div className="rounded-xl border border-rose-200 p-3.5 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/20">
            <span className="text-[10px] font-bold uppercase text-rose-600 dark:text-rose-400">Failed</span>
            <div className="mt-1 text-xl font-extrabold text-rose-700 dark:text-rose-300">{c.failed_count}</div>
          </div>
          <div className="rounded-xl border border-amber-200 p-3.5 dark:border-amber-900/60 bg-amber-50/40 dark:bg-amber-950/20">
            <span className="text-[10px] font-bold uppercase text-amber-600 dark:text-amber-400">Pending</span>
            <div className="mt-1 text-xl font-extrabold text-amber-700 dark:text-amber-300">{c.pending_count}</div>
          </div>
        </div>
      </div>

      {/* Recipient Report Table */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Individual Recipient Delivery Report ({detail.recipients.length})
          </h3>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <div className="relative w-full sm:w-auto">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search customer or phone..."
                className="w-full sm:w-48 rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full sm:w-auto rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            >
              <option value="">All Statuses</option>
              <option value="SUBMITTED">Submitted</option>
              <option value="SENT">Sent</option>
              <option value="DELIVERED">Delivered</option>
              <option value="READ">Read</option>
              <option value="FAILED">Failed</option>
              <option value="SKIPPED">Skipped</option>
              <option value="QUEUED">Queued</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 max-h-[500px]">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 dark:bg-slate-800 dark:text-slate-300 sticky top-0">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Customer Name</th>
                <th className="px-4 py-2.5 font-semibold">Phone</th>
                <th className="px-4 py-2.5 font-semibold">Status</th>
                <th className="px-4 py-2.5 font-semibold">WhatsApp Message ID</th>
                <th className="px-4 py-2.5 font-semibold">Failure / Skip Reason</th>
                <th className="px-4 py-2.5 font-semibold">Retries</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
              {detail.recipients.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-white">
                    {r.customer_name}
                  </td>
                  <td className="px-4 py-2.5 font-mono">{r.phone_number}</td>
                  <td className="px-4 py-2.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        r.status === 'DELIVERED' || r.status === 'READ'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                          : r.status === 'SUBMITTED' || r.status === 'SENT'
                          ? 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300'
                          : r.status === 'FAILED'
                          ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                          : r.status === 'SKIPPED'
                          ? 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                      }`}
                    >
                      {r.status === 'DELIVERED' || r.status === 'READ' ? (
                        <CheckCheck className="h-3 w-3" />
                      ) : r.status === 'FAILED' ? (
                        <XCircle className="h-3 w-3" />
                      ) : r.status === 'SUBMITTED' || r.status === 'SENT' ? (
                        <Send className="h-3 w-3" />
                      ) : (
                        <Clock className="h-3 w-3" />
                      )}
                      {r.status}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[10px] text-slate-400 max-w-[160px] truncate">
                    {r.whatsapp_message_id || '-'}
                  </td>
                  <td className="px-4 py-2.5 text-rose-600 dark:text-rose-400 text-[11px]">
                    {r.error_code && <span className="font-mono font-bold mr-1">[{r.error_code}]</span>}
                    {r.failure_reason || '-'}
                  </td>
                  <td className="px-4 py-2.5 font-mono">{r.retry_count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
