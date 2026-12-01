import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { AdminAnalytics } from '../../types';
import { MetricCard } from '../../components/MetricCard';
import {
  Users, IndianRupee, FileText, Send, CheckCircle2,
  AlertTriangle, Clock, Play, ArrowRight, ShieldCheck,
  Calendar, Layers, Radio
} from 'lucide-react';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer,
  CartesianGrid, Legend
} from 'recharts';

interface AdminOverviewProps {
  onNavigate: (tab: string) => void;
  triggerToast: (msg: string, type?: 'success' | 'error') => void;
}

export const AdminOverview: React.FC<AdminOverviewProps> = ({ onNavigate, triggerToast }) => {
  const [data, setData] = useState<AdminAnalytics | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isTriggering, setIsTriggering] = useState(false);

  const fetchAnalytics = async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await api.getAdminAnalytics();
      setData(res);
    } catch (e: any) {
      console.error(e);
      setLoadError(e.message || 'Failed to load dashboard overview');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchAnalytics();
  }, []);

  const handleRunDryRun = async () => {
    setIsTriggering(true);
    try {
      const res = await api.triggerMonday(true, false);
      triggerToast(`Dry-run completed! ${res.success_count} statements evaluated.`, 'success');
      fetchAnalytics();
    } catch (e: any) {
      triggerToast(e.message || 'Dry run failed', 'error');
    } finally {
      setIsTriggering(false);
    }
  };

  const handleRunLiveStatements = async () => {
    if (!window.confirm('Are you sure you want to trigger weekly statements for all eligible customers now?')) return;
    setIsTriggering(true);
    try {
      const res = await api.triggerMonday(false, true); // force=True for manual trigger
      triggerToast(`Weekly statements sent! ${res.success_count} messages dispatched.`, 'success');
      fetchAnalytics();
    } catch (e: any) {
      triggerToast(e.message || 'Execution failed', 'error');
    } finally {
      setIsTriggering(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex h-96 items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-600 border-t-transparent" />
      </div>
    );
  }

  if (loadError || !data) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-center dark:border-rose-900/50 dark:bg-rose-950/30">
        <p className="text-sm font-semibold text-rose-700 dark:text-rose-300">
          {loadError || 'Unable to load overview analytics.'}
        </p>
        <button
          onClick={fetchAnalytics}
          className="mt-3 rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-500"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* WhatsApp Provider Status Pill & Quick Alert Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-3">
          <div className="rounded-lg bg-emerald-50 p-2 text-emerald-600 dark:bg-emerald-950 dark:text-emerald-400">
            <Radio className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-slate-900 dark:text-white">
                WhatsApp Dispatch Provider:
              </span>
              <span className="inline-flex items-center rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200">
                {data.whatsapp_provider_status}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {data.whatsapp_provider_status === 'MOCK_SIMULATION'
                ? 'Simulation active: Safe local test mode. Real WhatsApp messages will not be sent.'
                : 'Meta Cloud API connected to official WhatsApp Business Account.'}
            </p>
          </div>
        </div>

        {/* Quick Actions */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => onNavigate('tally')}
            className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-blue-500 transition"
          >
            <span>Upload Tally</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={handleRunDryRun}
            disabled={isTriggering}
            className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50 transition dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <Clock className="h-3.5 w-3.5 text-blue-500" />
            <span>Simulate Dry-Run</span>
          </button>
          <button
            onClick={handleRunLiveStatements}
            disabled={isTriggering}
            className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-500 transition"
          >
            <Play className="h-3.5 w-3.5" />
            <span>Run Statements Now</span>
          </button>
        </div>
      </div>

      {/* Primary KPI Metrics */}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          title="Total Customers"
          value={data.total_customers.toLocaleString('en-IN')}
          subtitle={`${data.active_customers} Active &bull; ${data.customers_with_outstanding} with balance`}
          icon={Users}
          color="blue"
        />
        <MetricCard
          title="Total Outstanding"
          value={`₹${data.total_outstanding_amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`}
          subtitle={`Across ${data.total_invoices} total accounting vouchers`}
          icon={IndianRupee}
          color="rose"
        />
        <MetricCard
          title="Monthly Messages"
          value={data.messages_sent_this_month.toLocaleString('en-IN')}
          subtitle={`${data.delivery_rate_percent}% delivery rate &bull; ${data.messages_failed_this_month} failed`}
          icon={Send}
          color="emerald"
        />
        <MetricCard
          title="Campaigns Used"
          value={`${data.campaigns_used_this_month} / ${data.campaigns_allowed_this_month ?? 2}`}
          subtitle={`${data.campaigns_remaining_this_month} campaign(s) remaining this month`}
          icon={Layers}
          color="indigo"
        />
      </div>

      {/* Operational Highlights */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Tally Data Freshness
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                data.is_data_stale
                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                  : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
              }`}
            >
              {data.is_data_stale ? 'Stale' : 'Up to Date'}
            </span>
          </div>
          <div className="mt-4 space-y-2 text-xs">
            <div className="flex justify-between text-slate-600 dark:text-slate-400">
              <span>Last Synchronized:</span>
              <span className="font-semibold text-slate-900 dark:text-white">
                {data.last_tally_import_date
                  ? new Date(data.last_tally_import_date).toLocaleDateString('en-IN', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                    })
                  : 'Never'}
              </span>
            </div>
            <div className="flex justify-between text-slate-600 dark:text-slate-400">
              <span>Days Elapsed:</span>
              <span className="font-semibold text-slate-900 dark:text-white">
                {data.data_freshness_days} day(s)
              </span>
            </div>
            <p className="mt-2 text-[11px] text-slate-500 leading-relaxed">
              Auto-safety rule: If Tally data exceeds 7 days old, automated Monday sending blocks to avoid sending outdated balances.
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Monday Weekly Schedule
            </span>
            <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-semibold text-blue-800 dark:bg-blue-950 dark:text-blue-300">
              {data.scheduler_status}
            </span>
          </div>
          <div className="mt-4 space-y-2 text-xs">
            <div className="flex justify-between text-slate-600 dark:text-slate-400">
              <span>Next Execution:</span>
              <span className="font-semibold text-slate-900 dark:text-white">
                {new Date(data.next_monday_execution).toLocaleDateString('en-IN', {
                  weekday: 'short',
                  day: 'numeric',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            </div>
            <div className="flex justify-between text-slate-600 dark:text-slate-400">
              <span>Timezone:</span>
              <span className="font-semibold text-slate-900 dark:text-white">
                Asia/Kolkata (IST)
              </span>
            </div>
            <p className="mt-2 text-[11px] text-slate-500 leading-relaxed">
              Automatically iterates customers with outstanding invoices &gt; ₹0 and dispatches approved statement template.
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Commercial Contract
            </span>
            <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-xs font-semibold text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300">
              Active SaaS
            </span>
          </div>
          <div className="mt-4 space-y-2 text-xs">
            <div className="flex justify-between text-slate-600 dark:text-slate-400">
              <span>Setup Fee:</span>
              <span className="font-semibold text-slate-900 dark:text-white">₹30,000</span>
            </div>
            <div className="flex justify-between text-slate-600 dark:text-slate-400">
              <span>Monthly Subscription:</span>
              <span className="font-semibold text-slate-900 dark:text-white">₹6,000 / month</span>
            </div>
            <div className="flex justify-between text-slate-600 dark:text-slate-400">
              <span>On-Site Support:</span>
              <span className="font-semibold text-slate-900 dark:text-white">₹3,000 (2 visits included)</span>
            </div>
          </div>
        </div>
      </div>

      {/* Visual Analytics Charts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* 7-Day Message Volume */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-4">
            Recent Message Activity (Last 7 Days)
          </h3>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.monthly_message_volume}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.15} />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend />
                <Bar dataKey="sent" fill="#3b82f6" name="Messages Sent" radius={[4, 4, 0, 0]} />
                <Bar dataKey="delivered" fill="#10b981" name="Delivered" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Outstanding Distribution */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-4">
            Customer Outstanding Distribution
          </h3>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.outstanding_distribution} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" opacity={0.15} />
                <XAxis type="number" tick={{ fontSize: 11 }} />
                <YAxis dataKey="range" type="category" tick={{ fontSize: 10 }} width={110} />
                <Tooltip />
                <Bar dataKey="count" fill="#6366f1" name="Number of Parties" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
};
