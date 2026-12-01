import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { OwnerAnalytics } from '../../types';
import { MetricCard } from '../../components/MetricCard';
import {
  Users, IndianRupee, FileText, Send, CheckCircle2,
  AlertTriangle, Clock, Sparkles, ArrowRight, Building2
} from 'lucide-react';

interface OwnerDashboardProps {
  onNavigate: (tab: string) => void;
  triggerToast: (msg: string, type?: 'success' | 'error') => void;
}

export const OwnerDashboard: React.FC<OwnerDashboardProps> = ({ onNavigate, triggerToast }) => {
  const [data, setData] = useState<OwnerAnalytics | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const fetchAnalytics = async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await api.getOwnerAnalytics();
      setData(res);
    } catch (e: any) {
      console.error(e);
      setLoadError(e.message || 'Failed to load business overview');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchAnalytics();
  }, []);

  if (isLoading) {
    return (
      <div className="flex h-96 items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-emerald-600 border-t-transparent" />
      </div>
    );
  }

  if (loadError || !data) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-center dark:border-rose-900/50 dark:bg-rose-950/30">
        <p className="text-sm font-semibold text-rose-700 dark:text-rose-300">
          {loadError || 'Unable to load dashboard overview.'}
        </p>
        <button
          onClick={fetchAnalytics}
          className="mt-3 rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Welcome Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-emerald-200 bg-gradient-to-r from-emerald-50 to-teal-50/40 p-6 shadow-xs dark:border-emerald-900/60 dark:from-emerald-950/30 dark:to-teal-950/10">
        <div>
          <div className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Welcome back, Mukesh Kanodia!
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
            Balaji Traders WhatsApp Automation & Receivables Overview &bull; Hyderabad
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={() => onNavigate('outstanding')}
            className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-500 transition"
          >
            <span>View Outstanding Parties</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          title="Total Receivables"
          value={`₹${data.total_outstanding_amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`}
          subtitle={`${data.pending_customers_count} parties have pending payments`}
          icon={IndianRupee}
          color="rose"
        />
        <MetricCard
          title="Pending Invoices"
          value={data.pending_invoices_count.toLocaleString('en-IN')}
          subtitle={`Across ${data.total_customers} registered parties`}
          icon={FileText}
          color="blue"
        />
        <MetricCard
          title="WhatsApp Sent"
          value={data.messages_sent_this_month.toLocaleString('en-IN')}
          subtitle={`${data.messages_delivered_this_month} delivered successfully`}
          icon={Send}
          color="emerald"
        />
        <MetricCard
          title="Campaigns Remaining"
          value={`${data.campaigns_remaining_this_month} / ${data.campaigns_allowed_this_month ?? 2}`}
          subtitle={`${data.campaigns_used_this_month} promotional campaign(s) used`}
          icon={Sparkles}
          color="purple"
        />
      </div>

      {/* Status Highlights */}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-3">
            Tally Accounting Synchronization
          </h4>
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-600 dark:text-slate-400">Last Data Update:</span>
            <span className="font-semibold text-slate-900 dark:text-white">
              {data.last_tally_import_date
                ? new Date(data.last_tally_import_date).toLocaleDateString('en-IN', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })
                : 'Initial Setup'}
            </span>
          </div>
          <p className="mt-3 text-[11px] text-slate-500">
            Nexus Solutions team imports updated ledger files from your Tally export periodically.
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-3">
            Next Weekly Statement Execution
          </h4>
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-600 dark:text-slate-400">Scheduled Time:</span>
            <span className="font-semibold text-emerald-600 dark:text-emerald-400">
              {new Date(data.next_monday_execution).toLocaleDateString('en-IN', {
                weekday: 'short',
                day: 'numeric',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
          </div>
          <p className="mt-3 text-[11px] text-slate-500">
            Automated WhatsApp statements are sent directly to all parties with pending balances every Monday at 10:00 AM IST.
          </p>
        </div>
      </div>

      {/* Recent Statements Table */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between mb-4">
          <h4 className="text-sm font-bold text-slate-900 dark:text-white">
            Recent Statement Dispatches
          </h4>
          <button
            onClick={() => onNavigate('messages')}
            className="text-xs font-semibold text-blue-600 hover:text-blue-500"
          >
            View All History &rarr;
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
              <tr>
                <th className="px-4 py-3 font-semibold">Customer / Party Name</th>
                <th className="px-4 py-3 font-semibold">Phone Number</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Dispatched At</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
              {data.recent_statements.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-6 text-center text-slate-400">
                    No statements dispatched yet. Statements will begin automatically on Monday.
                  </td>
                </tr>
              ) : (
                data.recent_statements.map((st) => (
                  <tr key={st.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">
                      {st.customer_name}
                    </td>
                    <td className="px-4 py-3 font-mono">{st.phone}</td>
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 border border-emerald-200 dark:bg-emerald-950 dark:border-emerald-800 dark:text-emerald-300">
                        {st.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-400">{st.sent_at}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
