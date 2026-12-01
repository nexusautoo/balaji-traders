import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { AutomationJob } from '../../types';
import {
  CalendarClock, Play, Clock, CheckCircle2, AlertTriangle,
  RefreshCw, ShieldAlert, Cpu
} from 'lucide-react';

interface AutomationViewProps {
  triggerToast: (msg: string, type?: 'success' | 'error') => void;
}

export const AutomationView: React.FC<AutomationViewProps> = ({ triggerToast }) => {
  const [statusInfo, setStatusInfo] = useState<any | null>(null);
  const [jobs, setJobs] = useState<AutomationJob[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isExecuting, setIsExecuting] = useState(false);

  const fetchData = async () => {
    setIsLoading(true);
    try {
      const [sRes, jRes] = await Promise.all([
        api.getAutomationStatus(),
        api.getAutomationJobs(),
      ]);
      setStatusInfo(sRes);
      setJobs(jRes);
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleTrigger = async (dryRun: boolean, force: boolean) => {
    setIsExecuting(true);
    try {
      const res = await api.triggerMonday(dryRun, force);
      triggerToast(
        dryRun
          ? `Dry run simulated successfully: ${res.total_targets} parties targeted.`
          : `Live statements dispatched: ${res.success_count} sent successfully.`,
        'success'
      );
      fetchData();
    } catch (err: any) {
      triggerToast(err.message || 'Execution failed', 'error');
    } finally {
      setIsExecuting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Scheduler Status Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-5 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="rounded-lg bg-blue-50 p-2.5 text-blue-600 dark:bg-blue-950 dark:text-blue-400">
              <Cpu className="h-6 w-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  APScheduler Automation Engine
                </h3>
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                  {statusInfo?.scheduler?.is_running ? 'Active & Running' : 'Stopped'}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Configured Timezone: {statusInfo?.timezone} (Asia/Kolkata) &bull; Recurring execution: Every Monday at {statusInfo?.monday_execution_time} AM
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => handleTrigger(true, false)}
              disabled={isExecuting}
              className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 disabled:opacity-50"
            >
              <Clock className="h-3.5 w-3.5 text-blue-500" />
              <span>Dry-Run Simulation</span>
            </button>
            <button
              onClick={() => handleTrigger(false, true)}
              disabled={isExecuting}
              className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-500 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              <span>Force Live Run Now</span>
            </button>
          </div>
        </div>

        {/* Safeguard Conditions */}
        <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40">
            <span className="font-semibold text-slate-700 dark:text-slate-300">Idempotency Guard:</span>
            <p className="text-slate-500 mt-1">Prevents duplicate sending in the same calendar week even across server restarts.</p>
          </div>
          <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40">
            <span className="font-semibold text-slate-700 dark:text-slate-300">Data Freshness Guard:</span>
            <p className="text-slate-500 mt-1">
              Blocks dispatch if Tally data is older than 7 days ({statusInfo?.freshness?.days_since_import ?? 0} days elapsed).
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40">
            <span className="font-semibold text-slate-700 dark:text-slate-300">Opt-Out Protection:</span>
            <p className="text-slate-500 mt-1">Parties with WhatsApp opt-out are strictly excluded from automated batches.</p>
          </div>
        </div>
      </div>

      {/* Execution Jobs History Table */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-4">
          Job Execution History & Audit
        </h4>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
              <tr>
                <th className="px-4 py-3 font-semibold">Job ID / Tag</th>
                <th className="px-4 py-3 font-semibold">Job Type</th>
                <th className="px-4 py-3 font-semibold">Targets</th>
                <th className="px-4 py-3 font-semibold">Success</th>
                <th className="px-4 py-3 font-semibold">Failed</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Started At</th>
                <th className="px-4 py-3 font-semibold">Completed At</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
              {jobs.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400">
                    No scheduled jobs executed yet.
                  </td>
                </tr>
              ) : (
                jobs.map((j) => (
                  <tr key={j.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-mono font-medium text-slate-900 dark:text-white">
                      {j.job_name}
                    </td>
                    <td className="px-4 py-3 font-medium">{j.job_type}</td>
                    <td className="px-4 py-3">{j.total_targets}</td>
                    <td className="px-4 py-3 font-semibold text-emerald-600">{j.success_count}</td>
                    <td className="px-4 py-3 font-semibold text-rose-600">{j.fail_count}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          j.status === 'COMPLETED'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                            : j.status === 'RUNNING'
                            ? 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                        }`}
                      >
                        {j.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-400">
                      {j.started_at ? new Date(j.started_at).toLocaleString('en-IN') : 'N/A'}
                    </td>
                    <td className="px-4 py-3 text-slate-400">
                      {j.completed_at ? new Date(j.completed_at).toLocaleString('en-IN') : 'N/A'}
                    </td>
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
