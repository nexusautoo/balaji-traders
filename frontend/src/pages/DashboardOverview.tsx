import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../services/api';
import { useAuth } from '../contexts/useAuth';
import {
  BatchCard,
  BatchesOverviewResponse,
  CampaignReadiness,
  DashboardSummaryKPIs,
  ReportStatusTab,
  SystemNotification,
} from '../types';
import {
  Users,
  MessageSquare,
  MailWarning,
  Clock,
  Lock,
  Send,
  CheckCheck,
  Eye,
  XCircle,
  BellRing,
  Sparkles,
  ArrowRight,
  Tags,
  FileSpreadsheet,
  Radio,
  CheckCircle2,
  ShieldAlert,
  CalendarCheck2,
  Wallet,
  PlusCircle,
  Trash2,
} from 'lucide-react';

interface DashboardOverviewProps {
  onNavigateTab: (tab: string) => void;
  onOpenInboxFilter: (filter: 'all' | 'unread' | 'active_window' | 'expired_window', conversationId?: number) => void;
  onOpenReportsTab: (statusTab: ReportStatusTab) => void;
  onOpenCustomersFilter: (opts?: { addedByBalaji?: boolean }) => void;
  onViewCampaignProgress?: (campaignId: number) => void;
  notifications: SystemNotification[];
  onSelectNotification: (n: SystemNotification) => void;
  triggerToast: (msg: string, type?: 'success' | 'error') => void;
}

export const DashboardOverview: React.FC<DashboardOverviewProps> = ({
  onNavigateTab,
  onOpenInboxFilter,
  onOpenReportsTab,
  onOpenCustomersFilter,
  onViewCampaignProgress,
  notifications,
  onSelectNotification,
  triggerToast,
}) => {
  const { user } = useAuth();
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';
  const [summary, setSummary] = useState<DashboardSummaryKPIs | null>(null);
  const [readiness, setReadiness] = useState<CampaignReadiness | null>(null);
  const [batchesOverview, setBatchesOverview] = useState<BatchesOverviewResponse | null>(null);
  const [credits, setCredits] = useState<any | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Super Admin Top-up & Margin Calculator state
  const [topupAmount, setTopupAmount] = useState('1500');
  const [topupNote, setTopupNote] = useState('');
  const [editClientRate, setEditClientRate] = useState('1.50');
  const [editMetaCost, setEditMetaCost] = useState('1.03');
  const [isSavingTopup, setIsSavingTopup] = useState(false);
  const [isSavingRates, setIsSavingRates] = useState(false);
  const [showTopupHistory, setShowTopupHistory] = useState(false);

  const loadDashboard = useCallback(async () => {
    try {
      const [sumRes, rRes, bRes, cRes] = await Promise.all([
        api.getDashboardSummary(),
        api.getCampaignReadiness(false).catch(() => null),
        api.getBatchesOverview(false).catch(() => null),
        api.getMessageCredits().catch(() => null),
      ]);
      setSummary(sumRes);
      setReadiness(rRes);
      setBatchesOverview(bRes);
      if (cRes) {
        setCredits(cRes);
        setEditClientRate((prev) => (prev === '1.50' && cRes.client_rate_per_msg ? String(cRes.client_rate_per_msg) : prev));
        if (cRes.meta_cost_per_msg) {
          setEditMetaCost((prev) => (prev === '1.03' ? String(cRes.meta_cost_per_msg) : prev));
        }
      }
    } catch (err: any) {
      triggerToast(err?.message || 'Failed to load dashboard overview', 'error');
    } finally {
      setIsLoading(false);
    }
  }, [triggerToast]);

  const handleAddTopup = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(topupAmount);
    if (!amt || amt <= 0) {
      triggerToast('Enter a valid amount in ₹', 'error');
      return;
    }
    setIsSavingTopup(true);
    try {
      const updated = await api.addMessageCreditTopup({
        amount_inr: amt,
        note: topupNote.trim() || undefined,
        client_rate_per_msg: parseFloat(editClientRate) || undefined,
        meta_cost_per_msg: parseFloat(editMetaCost) || undefined,
      });
      setCredits(updated);
      setTopupNote('');
      triggerToast(`Added ₹${amt.toLocaleString('en-IN')} top-up cleanly!`, 'success');
    } catch (err: any) {
      triggerToast(err?.message || 'Failed to record top-up', 'error');
    } finally {
      setIsSavingTopup(false);
    }
  };

  const handleSaveRates = async () => {
    const cRate = parseFloat(editClientRate);
    const mRate = parseFloat(editMetaCost);
    if (!cRate || cRate <= 0 || !mRate || mRate <= 0) {
      triggerToast('Enter valid positive rates', 'error');
      return;
    }
    setIsSavingRates(true);
    try {
      const updated = await api.updateMessageCreditRates({
        client_rate_per_msg: cRate,
        meta_cost_per_msg: mRate,
      });
      setCredits(updated);
      triggerToast('Saved message pricing rates', 'success');
    } catch (err: any) {
      triggerToast(err?.message || 'Failed to save rates', 'error');
    } finally {
      setIsSavingRates(false);
    }
  };

  const handleDeleteTopup = async (topupId: string) => {
    if (!window.confirm('Delete this top-up entry?')) return;
    try {
      const updated = await api.deleteMessageCreditTopup(topupId);
      setCredits(updated);
      triggerToast('Top-up entry deleted', 'success');
    } catch (err: any) {
      triggerToast(err?.message || 'Failed to delete top-up', 'error');
    }
  };

  useEffect(() => {
    let active = true;
    const initialTimer = setTimeout(() => {
      if (active) void loadDashboard();
    }, 0);
    const timer = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void loadDashboard();
      }
    }, 10000);
    return () => {
      active = false;
      clearTimeout(initialTimer);
      clearInterval(timer);
    };
  }, [loadDashboard]);

  if (isLoading || !summary) {
    return (
      <div className="flex h-72 items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-600 border-t-transparent" />
      </div>
    );
  }

  const inboxNotifications = notifications.filter((n) => n.category === 'INBOX').slice(0, 6);

  const kpiCards = [
    {
      title: 'Total Customers',
      value: summary.total_customers.toLocaleString('en-IN'),
      subtitle: 'Active CRM contacts',
      icon: Users,
      tone: 'text-blue-600 bg-blue-50 dark:bg-blue-950/60 dark:text-blue-400',
      border: 'hover:border-blue-400',
      onClick: () => (isSuperAdmin ? onOpenCustomersFilter() : onNavigateTab('categories')),
    },
    {
      title: 'Total Incoming Messages',
      value: summary.total_incoming_messages.toLocaleString('en-IN'),
      subtitle: 'Customer replies via WhatsApp',
      icon: MessageSquare,
      tone: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/60 dark:text-emerald-400',
      border: 'hover:border-emerald-400',
      onClick: () => onOpenInboxFilter('all'),
    },
    {
      title: 'Unread Messages',
      value: summary.unread_messages.toLocaleString('en-IN'),
      subtitle: 'Awaiting team review',
      icon: MailWarning,
      tone: 'text-amber-600 bg-amber-50 dark:bg-amber-950/60 dark:text-amber-400',
      border: 'hover:border-amber-400',
      onClick: () => onOpenInboxFilter('unread'),
    },
    {
      title: 'Active 24-Hour Reply Windows',
      value: summary.active_24h_windows.toLocaleString('en-IN'),
      subtitle: 'Free-form replies unlocked',
      icon: Clock,
      tone: 'text-teal-600 bg-teal-50 dark:bg-teal-950/60 dark:text-teal-400',
      border: 'hover:border-teal-400',
      onClick: () => onOpenInboxFilter('active_window'),
    },
    {
      title: 'Expired Reply Windows',
      value: summary.expired_24h_windows.toLocaleString('en-IN'),
      subtitle: 'Requires approved template',
      icon: Lock,
      tone: 'text-slate-600 bg-slate-100 dark:bg-slate-800 dark:text-slate-300',
      border: 'hover:border-slate-400',
      onClick: () => onOpenInboxFilter('expired_window'),
    },
    {
      title: 'Total Messages Sent',
      value: summary.total_messages_sent.toLocaleString('en-IN'),
      subtitle: `${summary.sent_only_count} awaiting delivery`,
      icon: Send,
      tone: 'text-indigo-600 bg-indigo-50 dark:bg-indigo-950/60 dark:text-indigo-400',
      border: 'hover:border-indigo-400',
      onClick: () => onOpenReportsTab('ALL'),
    },
    {
      title: 'Delivered Messages',
      value: summary.delivered_cumulative.toLocaleString('en-IN'),
      subtitle: `${summary.delivered_messages.toLocaleString('en-IN')} unread delivered • ${summary.read_messages.toLocaleString('en-IN')} read`,
      icon: CheckCheck,
      tone: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/60 dark:text-emerald-400',
      border: 'hover:border-emerald-400',
      onClick: () => onOpenReportsTab('DELIVERED'),
    },
    {
      title: 'Read Messages',
      value: summary.read_messages.toLocaleString('en-IN'),
      subtitle: 'Blue-tick confirmed reads',
      icon: Eye,
      tone: 'text-cyan-600 bg-cyan-50 dark:bg-cyan-950/60 dark:text-cyan-400',
      border: 'hover:border-cyan-400',
      onClick: () => onOpenReportsTab('READ'),
    },
    {
      title: 'Failed Messages',
      value: summary.failed_messages.toLocaleString('en-IN'),
      subtitle: 'Latest campaign delivery failures',
      icon: XCircle,
      tone: 'text-rose-600 bg-rose-50 dark:bg-rose-950/60 dark:text-rose-400',
      border: 'hover:border-rose-400',
      onClick: () => onOpenReportsTab('FAILED'),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Top Status & Sync Indicator */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-blue-50 p-2.5 text-blue-600 dark:bg-blue-950 dark:text-blue-400">
            <Radio className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                Balaji Traders &bull; WhatsApp CRM &amp; Campaign Hub
              </h2>
              <span
                className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-bold ${readiness?.effective_provider === 'meta'
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                    : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                  }`}
              >
                {readiness?.effective_provider === 'meta' ? 'LIVE META CLOUD API' : 'SANDBOX / MOCK MODE'}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {isSuperAdmin
                ? 'Full Admin access: customer updates from Balaji Traders sync instantly into category campaigns.'
                : 'Manage customers & categories, reply in WhatsApp Inbox, and download real Meta delivery reports.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isSuperAdmin && summary.balaji_added_customers > 0 && (
            <button
              type="button"
              onClick={() => onOpenCustomersFilter({ addedByBalaji: true })}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-bold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-300 transition"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{summary.balaji_added_customers} New (Added by Balaji)</span>
            </button>
          )}
          {isSuperAdmin && (
            <button
              type="button"
              onClick={() => onNavigateTab('compose')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-blue-500 transition"
            >
              <Send className="h-3.5 w-3.5" />
              <span>Send Category Campaign</span>
            </button>
          )}
        </div>
      </div>

      {/* Missing Meta App Secret Alert */}
      {readiness?.effective_provider === 'meta' && readiness?.meta_app_secret_configured === false && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
            <div>
              <strong>Incoming WhatsApp Replies Disabled (Missing Meta App Secret):</strong>{' '}
              {isSuperAdmin
                ? 'Paste your Meta App Secret (WHATSAPP_APP_SECRET) in Settings so Meta webhook replies and delivery statuses are accepted instead of returning 403.'
                : 'Ask Nexus Admin to configure the Meta App Secret in Settings so incoming customer replies appear here live.'}
            </div>
          </div>
          {isSuperAdmin && (
            <button
              type="button"
              onClick={() => onNavigateTab('settings')}
              className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-500 shrink-0"
            >
              Fix in Settings
            </button>
          )}
        </div>
      )}

      {/* Message Balance & Credits Card (Client sees Remaining Credits; Super Admin also sees Meta Load & Profit) */}
      {credits && (() => {
        const previewAmt = Math.max(0, parseFloat(topupAmount) || 0);
        const previewClientRate = Math.max(0.01, parseFloat(editClientRate) || credits.client_rate_per_msg || 1.5);
        const previewMetaRate = Math.max(0.01, parseFloat(editMetaCost) || credits.meta_cost_per_msg || 1.03);
        const previewMsgs = Math.floor(previewAmt / previewClientRate + 1e-9);
        const previewMetaLoad = Math.round(previewMsgs * previewMetaRate * 100) / 100;
        const previewProfit = Math.round((previewAmt - previewMetaLoad) * 100) / 100;

        return (
          <div
            className={`rounded-2xl border p-4 sm:p-5 shadow-xs space-y-4 ${
              credits.low_balance
                ? 'border-amber-300 bg-amber-50/40 dark:border-amber-800 dark:bg-amber-950/20'
                : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="rounded-xl bg-emerald-50 p-2.5 text-emerald-600 dark:bg-emerald-950 dark:text-emerald-400">
                  <Wallet className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                      Message Balance &amp; Credits
                    </h3>
                    {credits.low_balance && (
                      <span className="inline-flex items-center rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                        Low Balance &mdash; Add Funds Soon
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Calculated at &#8377;{Number(credits.client_rate_per_msg).toFixed(2)} per delivered WhatsApp message
                  </p>
                </div>
              </div>

              <div className="text-right">
                <div
                  className={`text-2xl sm:text-3xl font-extrabold ${
                    credits.remaining_messages <= 150
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {Number(credits.remaining_messages).toLocaleString('en-IN')}{' '}
                  <span className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    messages left
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Balance value: &#8377;{Number(credits.remaining_value_inr).toLocaleString('en-IN')}
                </p>
              </div>
            </div>

            {/* Client Balance Breakdown */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Total Paid</div>
                <div className="mt-1 text-lg font-extrabold text-slate-900 dark:text-white">
                  &#8377;{Number(credits.total_amount_paid_inr).toLocaleString('en-IN')}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Total Purchased</div>
                <div className="mt-1 text-lg font-extrabold text-blue-600 dark:text-blue-400">
                  {Number(credits.total_messages_purchased).toLocaleString('en-IN')} msgs
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Delivered / Used</div>
                <div className="mt-1 text-lg font-extrabold text-indigo-600 dark:text-indigo-400">
                  {Number(credits.messages_delivered_used).toLocaleString('en-IN')} msgs
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Remaining Left</div>
                <div className="mt-1 text-lg font-extrabold text-emerald-600 dark:text-emerald-400">
                  {Number(credits.remaining_messages).toLocaleString('en-IN')} msgs
                </div>
              </div>
            </div>

            {/* Progress Bar */}
            {credits.total_messages_purchased > 0 && (
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  <span>Used: {credits.used_percent}%</span>
                  <span>
                    {Number(credits.messages_delivered_used).toLocaleString('en-IN')} /{' '}
                    {Number(credits.total_messages_purchased).toLocaleString('en-IN')} messages delivered
                  </span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      credits.used_percent >= 85
                        ? 'bg-amber-500'
                        : 'bg-emerald-500'
                    }`}
                    style={{ width: `${Math.min(100, credits.used_percent)}%` }}
                  />
                </div>
              </div>
            )}

            {/* SUPER ADMIN ONLY: Meta Wallet Split, Profit Margin & Add Top-Up */}
            {isSuperAdmin && (
              <div className="rounded-xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/50 dark:bg-indigo-950/20 p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                      Nexus Admin Only &bull; Meta Top-Up &amp; Profit Margin
                    </span>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400">
                      Hidden from Balaji. Shows exact Meta load vs. your retained margin.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <label className="flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-300">
                      <span>Client &#8377;/msg:</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0.1"
                        value={editClientRate}
                        onChange={(e) => setEditClientRate(e.target.value)}
                        className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-mono dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                      />
                    </label>
                    <label className="flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-300">
                      <span>Meta &#8377;/msg:</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0.1"
                        value={editMetaCost}
                        onChange={(e) => setEditMetaCost(e.target.value)}
                        className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-mono dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={handleSaveRates}
                      disabled={isSavingRates}
                      className="rounded-lg border border-indigo-300 bg-white px-2.5 py-1 text-[11px] font-bold text-indigo-700 hover:bg-indigo-50 dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-300"
                    >
                      {isSavingRates ? 'Saving...' : 'Save Rates'}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="rounded-lg bg-white dark:bg-slate-900 border border-indigo-100 dark:border-indigo-900/60 p-3">
                    <div className="text-[10px] font-bold uppercase text-slate-500">Total Received from Balaji</div>
                    <div className="mt-0.5 text-base font-extrabold text-slate-900 dark:text-white">
                      &#8377;{Number(credits.total_amount_paid_inr).toLocaleString('en-IN')}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white dark:bg-slate-900 border border-indigo-100 dark:border-indigo-900/60 p-3">
                    <div className="text-[10px] font-bold uppercase text-blue-600">Load into Meta Wallet</div>
                    <div className="mt-0.5 text-base font-extrabold text-blue-700 dark:text-blue-400">
                      &#8377;{Number(credits.total_meta_load_inr ?? 0).toLocaleString('en-IN')}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      @ &#8377;{Number(credits.meta_cost_per_msg ?? 1.03).toFixed(2)}/msg
                    </div>
                  </div>
                  <div className="rounded-lg bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-900/60 p-3">
                    <div className="text-[10px] font-bold uppercase text-emerald-600">Your Retained Profit</div>
                    <div className="mt-0.5 text-base font-extrabold text-emerald-700 dark:text-emerald-400">
                      &#8377;{Number(credits.total_profit_retained_inr ?? 0).toLocaleString('en-IN')}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      &#8377;{Number(credits.margin_per_msg ?? 0.47).toFixed(2)}/msg margin
                    </div>
                  </div>
                </div>

                {/* Record New Client Payment + Instant Split Preview */}
                <form onSubmit={handleAddTopup} className="space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="number"
                      step="1"
                      min="1"
                      required
                      value={topupAmount}
                      onChange={(e) => setTopupAmount(e.target.value)}
                      placeholder="Amount received (₹)"
                      className="w-40 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                    <input
                      type="text"
                      value={topupNote}
                      onChange={(e) => setTopupNote(e.target.value)}
                      placeholder="Note (e.g. UPI Dec 26)"
                      className="flex-1 min-w-[160px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                    <button
                      type="submit"
                      disabled={isSavingTopup}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-indigo-500 disabled:opacity-50"
                    >
                      <PlusCircle className="h-3.5 w-3.5" />
                      <span>{isSavingTopup ? 'Adding...' : 'Record Payment'}</span>
                    </button>
                  </div>
                  {previewAmt > 0 && (
                    <div className="rounded-lg bg-white/90 dark:bg-slate-900/80 border border-indigo-200/80 dark:border-indigo-900 px-3 py-2 text-[11px] text-slate-700 dark:text-slate-300 flex flex-wrap items-center gap-x-4 gap-y-1">
                      <span>
                        <strong>Balaji gets:</strong> {previewMsgs.toLocaleString('en-IN')} messages
                      </span>
                      <span className="text-blue-700 dark:text-blue-400">
                        <strong>Add to Meta:</strong> &#8377;{previewMetaLoad.toLocaleString('en-IN')}
                      </span>
                      <span className="text-emerald-700 dark:text-emerald-400">
                        <strong>You keep:</strong> &#8377;{previewProfit.toLocaleString('en-IN')}
                      </span>
                    </div>
                  )}
                </form>
              </div>
            )}

            {/* Collapsible Top-up History */}
            {credits.topups && credits.topups.length > 0 && (
              <div>
                <button
                  type="button"
                  onClick={() => setShowTopupHistory((v) => !v)}
                  className="text-[11px] font-bold text-blue-600 hover:underline dark:text-blue-400"
                >
                  {showTopupHistory ? 'Hide Payment History' : `View Payment History (${credits.topups.length})`}
                </button>
                {showTopupHistory && (
                  <div className="mt-2 divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30">
                    {credits.topups.map((t: any) => (
                      <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                        <div>
                          <span className="font-bold text-slate-900 dark:text-white">
                            &#8377;{Number(t.amount_inr).toLocaleString('en-IN')}
                          </span>{' '}
                          <span className="text-emerald-600 font-semibold">
                            (+{Number(t.messages_credited).toLocaleString('en-IN')} msgs)
                          </span>
                          {t.note && <span className="ml-2 text-slate-500">&bull; {t.note}</span>}
                          {isSuperAdmin && t.meta_topup_inr !== undefined && (
                            <span className="ml-2 text-[11px] text-indigo-600 dark:text-indigo-400">
                              [Meta: &#8377;{Number(t.meta_topup_inr).toLocaleString('en-IN')} | Profit: &#8377;{Number(t.profit_inr).toLocaleString('en-IN')}]
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 text-[11px] text-slate-400">
                          <span>
                            {t.created_at
                              ? new Date(t.created_at).toLocaleDateString('en-IN', {
                                  day: 'numeric',
                                  month: 'short',
                                  year: 'numeric',
                                })
                              : ''}
                          </span>
                          {isSuperAdmin && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteTopup(t.id)}
                              title="Delete entry"
                              className="text-rose-500 hover:text-rose-700"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })()}

      {/* 9 Clickable KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.title}
              type="button"
              onClick={card.onClick}
              className={`group text-left rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition hover:shadow-md dark:border-slate-800 dark:bg-slate-900 ${card.border}`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {card.title}
                </span>
                <div className={`rounded-xl p-2.5 ${card.tone}`}>
                  <Icon className="h-4 w-4" />
                </div>
              </div>
              <div className="mt-3 flex items-baseline justify-between gap-2">
                <span className="text-2xl font-extrabold text-slate-900 dark:text-white">
                  {card.value}
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 opacity-0 group-hover:opacity-100 transition dark:text-blue-400">
                  Open <ArrowRight className="h-3 w-3" />
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{card.subtitle}</p>
            </button>
          );
        })}
      </div>

      {/* Monday to Saturday Weekly Batch Cards (Always clear & visible for Balaji Traders!) */}
      {batchesOverview && batchesOverview.batches && batchesOverview.batches.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <CalendarCheck2 className="h-4 w-4 text-blue-600" />
                <span>Monday &ndash; Saturday Sent Status ({batchesOverview.current_week_key})</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isSuperAdmin
                  ? 'Weekly delivery status across the 6 weekday customer batches.'
                  : 'Clear weekly summary of your Monday to Saturday campaigns. Click View Report on any day for recipient details.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('batches')}
              className="text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
            >
              Open Full Mon&ndash;Sat View &rarr;
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
            {batchesOverview.batches.map((card: BatchCard) => {
              const latest = card.latest_campaign;
              return (
                <div
                  key={card.batch_day}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 p-4 flex flex-col justify-between gap-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                        Batch {card.batch_number} &bull; {card.customer_range}
                      </span>
                      <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
                        {card.batch_day} ({card.total_customers})
                      </h4>
                    </div>
                    {card.sent_this_week ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 shrink-0">
                        <CheckCircle2 className="h-3 w-3" /> Sent This Week
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-slate-200/80 px-2 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-700 dark:text-slate-300 shrink-0">
                        <Clock className="h-3 w-3" /> Pending
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-4 gap-1.5 text-center rounded-lg bg-white dark:bg-slate-900 p-2 border border-slate-200/70 dark:border-slate-800">
                    <div>
                      <div className="text-[9px] font-bold uppercase text-slate-400">Sent</div>
                      <div className="text-sm font-extrabold text-blue-600">{latest ? latest.submitted_count : 0}</div>
                    </div>
                    <div>
                      <div className="text-[9px] font-bold uppercase text-slate-400">Delivered</div>
                      <div className="text-sm font-extrabold text-emerald-600">{latest ? latest.delivered_count : 0}</div>
                    </div>
                    <div>
                      <div className="text-[9px] font-bold uppercase text-slate-400">Read</div>
                      <div className="text-sm font-extrabold text-teal-600">{latest ? (latest.read_count ?? 0) : 0}</div>
                    </div>
                    <div>
                      <div className="text-[9px] font-bold uppercase text-slate-400">Failed</div>
                      <div className="text-sm font-extrabold text-rose-600">{latest ? latest.failed_count : 0}</div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="truncate text-slate-500 dark:text-slate-400">
                      {latest ? `Latest: ${latest.name}` : 'No campaign sent yet'}
                    </span>
                    {latest && onViewCampaignProgress && (
                      <button
                        type="button"
                        onClick={() => onViewCampaignProgress(latest.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] font-bold text-blue-600 hover:bg-blue-50 dark:text-blue-400 shrink-0"
                      >
                        <Eye className="h-3 w-3" />
                        <span>View Report</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Lower Split: Real Incoming Notifications + Quick Workflows */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <BellRing className="h-4 w-4 text-emerald-600" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Recent Real WhatsApp Reply Alerts
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onOpenInboxFilter('all')}
              className="text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
            >
              Open WhatsApp Inbox &rarr;
            </button>
          </div>

          {inboxNotifications.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 p-5 text-center text-xs text-slate-500 space-y-1.5">
              <p className="font-semibold text-slate-700 dark:text-slate-200">
                No incoming WhatsApp messages synced yet.
              </p>
              <p className="text-[11px] leading-relaxed">
                New customer replies &amp; WhatsApp Business App echoes appear here automatically once Meta sends live webhooks (<code className="font-mono">messages</code> &amp; <code className="font-mono">smb_message_echoes</code>). Messages received on mobile before upgrading cannot be fetched retroactively by Meta.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {inboxNotifications.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => onSelectNotification(n)}
                  className={`w-full text-left flex items-start justify-between gap-3 rounded-xl border p-3 transition hover:border-blue-400 ${n.is_read
                      ? 'border-slate-200 bg-slate-50/40 dark:border-slate-800 dark:bg-slate-800/30'
                      : 'border-emerald-200 bg-emerald-50/50 dark:border-emerald-900/60 dark:bg-emerald-950/20'
                    }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      {!n.is_read && <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" />}
                      <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {n.title}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300 truncate">
                      {n.message}
                    </p>
                  </div>
                  <span className="text-[10px] text-slate-400 shrink-0">
                    {new Date(n.created_at).toLocaleTimeString('en-IN', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Quick Workflows</h3>

          <button
            type="button"
            onClick={() => onNavigateTab('inbox')}
            className="w-full flex items-center justify-between rounded-xl border border-slate-200 p-3 text-left text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <span className="flex items-center gap-2.5">
              <MessageSquare className="h-4 w-4 text-emerald-600" />
              WhatsApp Inbox (24h Window)
            </span>
            <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
          </button>

          {isSuperAdmin && (
            <button
              type="button"
              onClick={() => onNavigateTab('customers')}
              className="w-full flex items-center justify-between rounded-xl border border-slate-200 p-3 text-left text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <span className="flex items-center gap-2.5">
                <Users className="h-4 w-4 text-blue-600" />
                Add &amp; Categorize Customers
              </span>
              <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
            </button>
          )}

          <button
            type="button"
            onClick={() => onNavigateTab('categories')}
            className="w-full flex items-center justify-between rounded-xl border border-slate-200 p-3 text-left text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <span className="flex items-center gap-2.5">
              <Tags className="h-4 w-4 text-indigo-600" />
              Manage Customer Categories
            </span>
            <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
          </button>

          <button
            type="button"
            onClick={() => onOpenReportsTab('ALL')}
            className="w-full flex items-center justify-between rounded-xl border border-slate-200 p-3 text-left text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <span className="flex items-center gap-2.5">
              <FileSpreadsheet className="h-4 w-4 text-teal-600" />
              Message Reports &amp; Excel Export
            </span>
            <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
          </button>

          {isSuperAdmin && (
            <button
              type="button"
              onClick={() => onNavigateTab('batches')}
              className="w-full flex items-center justify-between rounded-xl border border-slate-200 p-3 text-left text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <span className="flex items-center gap-2.5">
                <Radio className="h-4 w-4 text-amber-600" />
                Legacy 6-Day Batches View
              </span>
              <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};