import React, { useEffect, useState } from 'react';
import { api } from '../services/api';
import { CampaignSummary } from '../types';
import { AuthImage } from '../components/AuthImage';
import { useAuth } from '../contexts/useAuth';
import { Archive, Eye, History } from 'lucide-react';

interface CampaignHistoryViewProps {
  onViewCampaignProgress: (campaignId: number) => void;
}

export const CampaignHistoryView: React.FC<CampaignHistoryViewProps> = ({
  onViewCampaignProgress,
}) => {
  const { user } = useAuth();
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';
  const [campaigns, setCampaigns] = useState<CampaignSummary[]>([]);
  const [dayFilter, setDayFilter] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [archivingId, setArchivingId] = useState<number | null>(null);

  const handleArchiveCampaign = async (campaignId: number) => {
    setArchivingId(campaignId);
    try {
      const updated = await api.archiveCampaign(campaignId);
      setCampaigns((prev) => prev.map((c) => (c.id === campaignId ? updated : c)));
    } catch {
      // handled gracefully
    } finally {
      setArchivingId(null);
    }
  };

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await api.getCampaignHistory(dayFilter || undefined);
        if (active) setCampaigns(res);
      } catch {
        // handled gracefully
      } finally {
        if (active) setIsLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [dayFilter]);

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <History className="h-4 w-4 text-blue-600" />
            Manual Campaign History
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Track which promotional campaign was sent to each weekday batch and inspect recipient-level delivery reports.
          </p>
        </div>

        <select
          value={dayFilter}
          onChange={(e) => {
            setIsLoading(true);
            setDayFilter(e.target.value);
          }}
          className="w-full sm:w-auto rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
        >
          <option value="">All Weekday Batches</option>
          <option value="MONDAY">Monday Batch</option>
          <option value="TUESDAY">Tuesday Batch</option>
          <option value="WEDNESDAY">Wednesday Batch</option>
          <option value="THURSDAY">Thursday Batch</option>
          <option value="FRIDAY">Friday Batch</option>
          <option value="SATURDAY">Saturday Batch</option>
        </select>
      </div>

      {/* Table */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden dark:border-slate-800 dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
              <tr>
                <th className="px-4 py-3 font-semibold">Audience / Category</th>
                <th className="px-4 py-3 font-semibold">Campaign & Message</th>
                <th className="px-4 py-3 font-semibold">Media</th>
                <th className="px-4 py-3 font-semibold">Targets</th>
                <th className="px-4 py-3 font-semibold">Submitted</th>
                <th className="px-4 py-3 font-semibold">Delivered</th>
                <th className="px-4 py-3 font-semibold">Read</th>
                <th className="px-4 py-3 font-semibold">Failed</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Sent On</th>
                <th className="px-4 py-3 font-semibold text-right">Report</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
              {isLoading ? (
                <tr>
                  <td colSpan={11} className="py-12 text-center text-slate-400">
                    Loading campaign history...
                  </td>
                </tr>
              ) : campaigns.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-12 text-center text-slate-400">
                    No campaigns sent yet. Select any weekday batch from the dashboard to send your first campaign.
                  </td>
                </tr>
              ) : (
                campaigns.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3">
                      <span className="rounded bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 px-2 py-0.5 text-[10px] font-bold">
                        {c.category_name || c.batch_day}
                      </span>
                    </td>
                    <td className="px-4 py-3 max-w-xs">
                      <div className="font-bold text-slate-900 dark:text-white truncate">{c.name}</div>
                      <div className="text-[11px] text-slate-500 truncate">{c.message_text}</div>
                    </td>
                    <td className="px-4 py-3">
                      {c.image_preview_url ? (
                        <AuthImage
                          src={c.image_preview_url}
                          alt={c.image_filename || 'Image'}
                          className="h-9 w-9 rounded object-cover border border-slate-200 dark:border-slate-700"
                        />
                      ) : (
                        <span className="text-slate-400 text-[11px]">Text Only</span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-semibold">{c.target_count}</td>
                    <td className="px-4 py-3 font-semibold text-blue-600">{c.submitted_count}</td>
                    <td className="px-4 py-3 font-semibold text-emerald-600">{c.delivered_count}</td>
                    <td className="px-4 py-3 font-semibold text-teal-600">{c.read_count ?? 0}</td>
                    <td className="px-4 py-3 font-semibold text-rose-600">{c.failed_count}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          c.status === 'COMPLETED'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                            : c.status === 'PARTIAL'
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                            : c.status === 'FAILED'
                            ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                            : c.status === 'CANCELLED'
                            ? 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                            : 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300'
                        }`}
                      >
                        {c.status === 'CANCELLED' ? 'ARCHIVED' : c.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-400 whitespace-nowrap">
                      {new Date(c.created_at).toLocaleString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {isSuperAdmin && c.status !== 'CANCELLED' && (
                          <button
                            type="button"
                            disabled={archivingId === c.id}
                            onClick={() => void handleArchiveCampaign(c.id)}
                            title="Archive superseded/old run from active Dashboard & default Reports"
                            className="inline-flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 px-2 py-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-rose-50 hover:text-rose-600 transition disabled:opacity-50"
                          >
                            <Archive className="h-3.5 w-3.5" />
                            <span>Archive</span>
                          </button>
                        )}
                        <button
                          onClick={() => onViewCampaignProgress(c.id)}
                          className="inline-flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-blue-50 hover:text-blue-600 transition"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>Report</span>
                        </button>
                      </div>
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
