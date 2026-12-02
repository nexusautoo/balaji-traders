import React, { useEffect, useState } from 'react';
import { api } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { BatchCard, BatchDay, BatchesOverviewResponse, CampaignReadiness } from '../types';
import {
  Send, Users, CheckCircle2, Clock, Radio,
  AlertTriangle, Eye, CalendarCheck2
} from 'lucide-react';

interface BatchDashboardProps {
  onSelectDayForCompose: (day: BatchDay) => void;
  onViewCampaignProgress: (campaignId: number) => void;
  triggerToast: (msg: string, type?: 'success' | 'error') => void;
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

  const loadData = async () => {
    setIsLoading(true);
    try {
      const [bRes, rRes] = await Promise.all([
        api.getBatchesOverview(),
        api.getCampaignReadiness(false),
      ]);
      setOverview(bRes);
      setReadiness(rRes);
    } catch (err: any) {
      triggerToast(err?.message || 'Failed to load batch overview', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  if (isLoading || !overview) {
    return (
      <div className="flex h-72 items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-600 border-t-transparent" />
      </div>
    );
  }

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
                {readiness?.effective_provider === 'meta' ? 'META CLOUD API' : 'MOCK SIMULATION MODE'}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {isSuperAdmin
                ? 'Select any weekday batch below to auto-load its 150 customers, optionally attach an image, and click SEND. No messages are sent automatically.'
                : 'Live read-only status of your Monday–Saturday customer batches. Campaigns are launched manually by Nexus Solutions (Super Admin).'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700">
          <CalendarCheck2 className="h-4 w-4 text-blue-500" />
          <span>Week: {overview.current_week_key}</span>
        </div>
      </div>

      {/* Empty DB Notice if 0 customers */}
      {overview.total_customers_in_db === 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200 flex items-start gap-3">
          <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600" />
          <div>
            <p className="font-bold text-sm">No customer records loaded in this database yet.</p>
            <p className="mt-1">
              Log in as Super Admin and upload your customer Excel/CSV in <strong>Customer Batches</strong> (or run the customer import script) to populate the 6 weekday batches of 150 customers each.
            </p>
          </div>
        </div>
      )}

      {/* 6 Weekday Batch Cards Grid */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
        {overview.batches.map((card: BatchCard) => {
          const latest = card.latest_campaign;
          const sentDisplay = latest ? latest.submitted_count : 0;
          const deliveredDisplay = latest ? latest.delivered_count : 0;
          const failedDisplay = latest ? latest.failed_count : 0;

          return (
            <div
              key={card.batch_day}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-xs transition hover:shadow-md hover:border-blue-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-800"
            >
              <div>
                {/* Header */}
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-[11px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                      Batch {card.batch_number} &bull; {card.customer_range}
                    </span>
                    <h2 className="mt-1 text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">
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

                {/* Batch Composition Summary */}
                <div className="mt-4 flex items-center gap-3 text-xs text-slate-600 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1">
                    <Users className="h-3.5 w-3.5 text-slate-400" />
                    <strong className="text-slate-900 dark:text-white">{card.valid_customers}</strong> Valid
                  </span>
                  {card.invalid_customers > 0 && (
                    <span className="text-amber-600 dark:text-amber-400 font-medium">
                      &bull; {card.invalid_customers} Invalid Phone
                    </span>
                  )}
                  {card.opted_out_customers > 0 && (
                    <span className="text-slate-500">
                      &bull; {card.opted_out_customers} Opted Out
                    </span>
                  )}
                </div>

                {/* Current / Latest Campaign Stats */}
                <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-3 border border-slate-100 dark:bg-slate-800/60 dark:border-slate-800">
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
                    No campaign sent to {card.batch_day.toLowerCase()} batch yet.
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
    </div>
  );
};
