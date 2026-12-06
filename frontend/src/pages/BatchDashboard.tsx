import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../services/api';
import { useAuth } from '../contexts/useAuth';
import {
  BatchCard, BatchDay, BatchRecipientItem, BatchesOverviewResponse, CampaignReadiness
} from '../types';
import { Modal } from '../components/Modal';
import {
  Send, Users, CheckCircle2, Clock, Radio,
  AlertTriangle, Eye, CalendarCheck2, UploadCloud, List, XCircle, Search
} from 'lucide-react';

interface BatchDashboardProps {
  onSelectDayForCompose: (day: BatchDay) => void;
  onViewCampaignProgress: (campaignId: number) => void;
  triggerToast: (msg: string, type?: 'success' | 'error') => void;
}

function formatDayTitle(day: string): string {
  return day ? day.charAt(0).toUpperCase() + day.slice(1).toLowerCase() : '';
}

export const BatchDashboard: React.FC<BatchDashboardProps> = ({
  onSelectDayForCompose,
  onViewCampaignProgress,
  triggerToast,
}) => {
  const { user } = useAuth();
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';
  const [overview, setOverview] = useState<BatchesOverviewResponse | null>(null);
  const [readiness, setReadiness] = useState<CampaignReadiness | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isUploading, setIsUploading] = useState(false);

  const [inspectDay, setInspectDay] = useState<BatchDay | null>(null);
  const [inspectRecipients, setInspectRecipients] = useState<BatchRecipientItem[]>([]);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [inspectSearch, setInspectSearch] = useState('');

  const loadData = useCallback(async (forceRefresh: boolean = false) => {
    try {
      const [bRes, rRes] = await Promise.all([
        api.getBatchesOverview(forceRefresh),
        api.getCampaignReadiness(false),
      ]);
      setOverview(bRes);
      setReadiness(rRes);
    } catch (err: any) {
      triggerToast(err?.message || 'Failed to load batch overview', 'error');
    } finally {
      setIsLoading(false);
    }
  }, [triggerToast]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [bRes, rRes] = await Promise.all([
          api.getBatchesOverview(false),
          api.getCampaignReadiness(false),
        ]);
        if (!active) return;
        setOverview(bRes);
        setReadiness(rRes);
      } catch (err: any) {
        if (active) {
          triggerToast(err?.message || 'Failed to load batch overview', 'error');
        }
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [triggerToast]);

  const handleDirectImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    const file = e.target.files[0];
    setIsUploading(true);
    const formData = new FormData();
    formData.append('file', file);
    try {
      const res = await api.importBatchCustomers(formData);
      triggerToast(
        `Loaded ${res.total_customers_in_db} customer(s) across 6 weekday batches (${res.imported_count} newly imported).`,
        'success'
      );
      setIsLoading(true);
      await loadData(true);
    } catch (err: any) {
      triggerToast(err?.message || 'Customer import failed', 'error');
    } finally {
      setIsUploading(false);
      e.target.value = '';
    }
  };

  const openBatchModal = async (day: BatchDay) => {
    setInspectDay(day);
    setInspectSearch('');
    setInspectLoading(true);
    try {
      const res = await api.getBatchRecipients(day);
      setInspectRecipients(res.recipients || []);
    } catch (err: any) {
      triggerToast(err?.message || 'Failed to load batch recipients', 'error');
    } finally {
      setInspectLoading(false);
    }
  };

  if (isLoading || !overview) {
    return (
      <div className="flex h-72 items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-600 border-t-transparent" />
      </div>
    );
  }

  const monthlySent = overview.monthly_sent_count ?? 0;
  const monthlyQuota = overview.monthly_quota_limit ?? 3900;
  const monthlyPct = Math.min(100, Math.round((monthlySent / monthlyQuota) * 100));

  return (
    <div className="space-y-6">
      {/* Top Status Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-3">
          <div className="rounded-lg bg-blue-50 p-2.5 text-blue-600 dark:bg-blue-950 dark:text-blue-400">
            <Radio className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold text-slate-900 dark:text-white">
                Manual Promotional Batches ({overview.total_customers_in_db.toLocaleString('en-IN')} Customers)
              </span>
              <span
                className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                  readiness?.effective_provider === 'meta'
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                    : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                }`}
              >
                {readiness?.effective_provider === 'meta' ? 'LIVE META WHATSAPP API' : 'PRE-LAUNCH TEST MODE'}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {isSuperAdmin
                ? 'Select any weekday batch below to auto-load its 150 customers, optionally attach an image, and click SEND. No messages are sent automatically.'
                : 'Live read-only status of your Monday–Saturday customer batches. Campaigns are launched manually by Nexus Solutions (Super Admin).'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="min-w-[190px] rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 dark:border-slate-700 dark:bg-slate-800">
            <div className="flex items-center justify-between gap-2 text-[11px] font-bold">
              <span className="text-slate-700 dark:text-slate-200">
                {monthlySent.toLocaleString('en-IN')} / {monthlyQuota.toLocaleString('en-IN')} sent this month
              </span>
              {overview.monthly_billing_month && (
                <span className="text-[10px] font-medium text-slate-400">{overview.monthly_billing_month}</span>
              )}
            </div>
            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
              <div
                className={`h-full rounded-full transition-all ${
                  monthlyPct >= 100
                    ? 'bg-rose-500'
                    : monthlyPct >= 85
                    ? 'bg-amber-500'
                    : 'bg-blue-600'
                }`}
                style={{ width: `${monthlyPct}%` }}
              />
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700">
            <CalendarCheck2 className="h-4 w-4 text-blue-500" />
            <span>Week: {overview.current_week_key}</span>
          </div>
        </div>
      </div>

      {/* Empty DB Notice if 0 customers */}
      {overview.total_customers_in_db === 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600" />
            <div>
              <p className="font-bold text-sm">No customer records loaded in this database yet.</p>
              <p className="mt-1">
                {isSuperAdmin
                  ? 'Upload your balajidata.xlsx or CSV file right now to divide customers into the 6 weekday batches of 150 each.'
                  : 'Ask Nexus Solutions (Super Admin) to import the customer database into the 6 weekday batches.'}
              </p>
            </div>
          </div>

          {isSuperAdmin && (
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-amber-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-amber-500 transition">
              <UploadCloud className="h-4 w-4" />
              <span>{isUploading ? 'Importing...' : 'Upload balajidata.xlsx Now'}</span>
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleDirectImport}
                disabled={isUploading}
                className="hidden"
              />
            </label>
          )}
        </div>
      )}

      {/* 6 Weekday Batch Cards Grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 xl:grid-cols-3">
        {overview.batches.map((card: BatchCard) => {
          const latest = card.latest_campaign;
          const sentDisplay = latest ? latest.submitted_count : 0;
          const deliveredDisplay = latest ? latest.delivered_count : 0;
          const readDisplay = latest ? (latest.read_count ?? 0) : 0;
          const failedDisplay = latest ? latest.failed_count : 0;

          return (
            <div
              key={card.batch_day}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xs transition hover:shadow-md hover:border-blue-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-800"
            >
              <div>
                {/* Header */}
                <div className="flex items-start justify-between gap-2 min-h-[54px]">
                  <div className="min-w-0">
                    <span className="block text-[11px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400 truncate">
                      Batch {card.batch_number} &bull; {card.customer_range}
                    </span>
                    <h2 className="mt-1 text-base sm:text-lg font-extrabold tracking-tight text-slate-900 dark:text-white leading-snug">
                      {card.batch_day} &ndash; {card.total_customers} CUSTOMERS
                    </h2>
                  </div>

                  {card.sent_this_week ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-700 border border-emerald-200 dark:bg-emerald-950/60 dark:border-emerald-800 dark:text-emerald-300 shrink-0">
                      <CheckCircle2 className="h-3 w-3" />
                      {isSuperAdmin ? 'Sent This Week' : 'Task Done'}
                    </span>
                  ) : (
                    !isSuperAdmin && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-bold text-slate-600 border border-slate-200 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300 shrink-0">
                        <Clock className="h-3 w-3" />
                        Pending
                      </span>
                    )
                  )}
                </div>

                {/* Fixed-height aligned Batch Composition Summary */}
                <div className="mt-4 flex flex-col justify-between min-h-[46px] gap-1.5 text-xs text-slate-600 dark:text-slate-400">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 shrink-0 whitespace-nowrap">
                      <Users className="h-3.5 w-3.5 text-slate-400" />
                      <strong className="text-slate-900 dark:text-white">{card.valid_customers}</strong> Valid
                    </span>
                    {card.total_customers > 0 && (
                      <button
                        type="button"
                        onClick={() => openBatchModal(card.batch_day)}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-600 hover:underline dark:text-blue-400 shrink-0 whitespace-nowrap"
                      >
                        <List className="h-3 w-3" />
                        <span>View {card.total_customers} Data</span>
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 text-[11px] min-h-[18px]">
                    {(card.duplicate_customers ?? 0) > 0 && (
                      <span className="text-amber-600 dark:text-amber-400 font-medium whitespace-nowrap">
                        {card.duplicate_customers} Duplicate Excluded
                      </span>
                    )}
                    {card.invalid_customers > 0 && (
                      <span className="text-rose-600 dark:text-rose-400 font-medium whitespace-nowrap">
                        {card.invalid_customers} Invalid
                      </span>
                    )}
                    {card.opted_out_customers > 0 && (
                      <span className="text-slate-500 whitespace-nowrap">
                        {card.opted_out_customers} Opted Out
                      </span>
                    )}
                    {(card.duplicate_customers ?? 0) === 0 && card.invalid_customers === 0 && card.opted_out_customers === 0 && (
                      <span className="text-emerald-600 dark:text-emerald-400 font-medium">All numbers unique &amp; valid</span>
                    )}
                  </div>
                </div>

                {/* Live Loaded Data Preview on Card (Global # Index Ranges) */}
                {card.sample_recipients && card.sample_recipients.length > 0 && (
                  <div className="mt-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 text-[11px] dark:border-slate-800 dark:bg-slate-800/40 space-y-1">
                    <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      <span>Loaded Batch Preview</span>
                      <span>
                        #{card.global_start ?? (card.batch_number - 1) * 150 + 1}&ndash;#{card.global_end ?? card.batch_number * 150}
                      </span>
                    </div>
                    {card.sample_recipients.slice(0, 2).map((sr) => (
                      <div key={sr.batch_position} className="flex items-center justify-between gap-2 truncate">
                        <span className="truncate text-slate-700 dark:text-slate-200 font-medium">
                          <span className="text-slate-400 font-mono">#{sr.global_position || sr.batch_position}</span> {sr.customer_name}
                        </span>
                        <span className="font-mono text-[10px] text-slate-500 shrink-0">{sr.normalized_phone}</span>
                      </div>
                    ))}
                    {card.last_customer_name && (
                      <div className="text-[10px] text-slate-400 truncate pt-0.5 border-t border-slate-200/60 dark:border-slate-700/60">
                        Ends at #{card.global_end ?? card.batch_number * 150}:{' '}
                        <span className="font-semibold text-slate-600 dark:text-slate-300">{card.last_customer_name}</span>
                      </div>
                    )}
                  </div>
                )}

                {/* Current / Latest Campaign Stats */}
                <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-xl bg-slate-50 p-3 border border-slate-100 dark:bg-slate-800/60 dark:border-slate-800">
                  <div>
                    <span className="block text-[10px] font-semibold uppercase text-slate-400">
                      Submitted
                    </span>
                    <span className="mt-0.5 block text-base font-bold text-blue-600 dark:text-blue-400">
                      {sentDisplay}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] font-semibold uppercase text-slate-400">
                      Delivered
                    </span>
                    <span className="mt-0.5 block text-base font-bold text-emerald-600 dark:text-emerald-400">
                      {deliveredDisplay}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] font-semibold uppercase text-slate-400">
                      Read
                    </span>
                    <span className="mt-0.5 block text-base font-bold text-teal-600 dark:text-teal-400">
                      {readDisplay}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] font-semibold uppercase text-slate-400">
                      Failed
                    </span>
                    <span className="mt-0.5 block text-base font-bold text-rose-600 dark:text-rose-400">
                      {failedDisplay}
                    </span>
                  </div>
                </div>

                {latest ? (
                  <div className="mt-3 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="truncate max-w-[190px]" title={latest.name}>
                      Latest: <strong className="text-slate-700 dark:text-slate-200">{latest.name}</strong>
                    </span>
                    <span className="inline-flex items-center gap-1 rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold">
                      {latest.status}
                    </span>
                  </div>
                ) : (
                  <p className="mt-3 text-[11px] text-slate-400">
                    No campaign sent to {formatDayTitle(card.batch_day)} batch yet.
                  </p>
                )}
              </div>

              {/* Action Buttons */}
              <div className="mt-5 flex items-center gap-2 pt-4 border-t border-slate-100 dark:border-slate-800">
                {isSuperAdmin ? (
                  <>
                    <button
                      onClick={() => onSelectDayForCompose(card.batch_day)}
                      className="flex-1 flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm shadow-blue-600/20 hover:bg-blue-500 transition"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>SELECT / SEND CAMPAIGN</span>
                    </button>

                    {latest && (
                      <button
                        onClick={() => onViewCampaignProgress(latest.id)}
                        title="View Campaign Delivery Report"
                        className="rounded-xl border border-slate-200 bg-white p-2.5 text-slate-600 hover:bg-slate-50 hover:text-blue-600 transition dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:text-blue-400"
                      >
                        <Eye className="h-4 w-4" />
                      </button>
                    )}
                  </>
                ) : latest ? (
                  <button
                    onClick={() => onViewCampaignProgress(latest.id)}
                    className="flex-1 flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-200 transition dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:text-blue-400"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>VIEW DELIVERY REPORT</span>
                  </button>
                ) : (
                  <div className="flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-400 dark:bg-slate-800/50">
                    <Clock className="h-3.5 w-3.5" />
                    <span>Awaiting Nexus Admin Send</span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Inspect Loaded Batch Recipients Modal */}
      <Modal
        isOpen={inspectDay !== null}
        onClose={() => setInspectDay(null)}
        title={`${inspectDay || ''} Batch Customer List (${inspectRecipients.length} Loaded)`}
        subtitle="Verified database records assigned permanently to this weekday"
        maxWidth="3xl"
      >
        <div className="space-y-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={inspectSearch}
              onChange={(e) => setInspectSearch(e.target.value)}
              placeholder="Search customer name or phone..."
              className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div className="overflow-x-auto max-h-96 rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 dark:bg-slate-800 dark:text-slate-300 sticky top-0">
                <tr>
                  <th className="px-3 py-2 font-semibold">#</th>
                  <th className="px-3 py-2 font-semibold">Customer Name</th>
                  <th className="px-3 py-2 font-semibold">WhatsApp Number</th>
                  <th className="px-3 py-2 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
                {inspectLoading ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-slate-400">
                      Loading batch customers...
                    </td>
                  </tr>
                ) : (
                  inspectRecipients
                    .filter((r) => {
                      if (!inspectSearch.trim()) return true;
                      const q = inspectSearch.trim().toLowerCase();
                      return (
                        r.customer_name.toLowerCase().includes(q) ||
                        r.normalized_phone.toLowerCase().includes(q) ||
                        r.original_mobile.toLowerCase().includes(q)
                      );
                    })
                    .map((r) => (
                      <tr key={r.id}>
                        <td className="px-3 py-2 font-mono text-slate-400">#{r.global_position || r.batch_position}</td>
                        <td className="px-3 py-2 font-semibold text-slate-900 dark:text-white">
                          <div>{r.customer_name}</div>
                          {r.duplicate_reason && (
                            <div className="text-[10px] font-normal text-amber-600 dark:text-amber-400">
                              {r.duplicate_reason}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2 font-mono">{r.normalized_phone}</td>
                        <td className="px-3 py-2">
                          {r.validation_status === 'VALID' ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                              <CheckCircle2 className="h-3 w-3" /> VALID
                            </span>
                          ) : r.validation_status === 'DUPLICATE' ? (
                            <span className="inline-flex items-center rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:bg-amber-950 dark:text-amber-300">
                              DUPLICATE
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-950 dark:text-rose-300">
                              <XCircle className="h-3 w-3" /> {r.validation_status}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </Modal>
    </div>
  );
};
