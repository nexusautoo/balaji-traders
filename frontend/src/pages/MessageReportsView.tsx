import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../services/api';
import {
  CampaignSummary,
  CustomerCategory,
  MessageReportsResponse,
  ReportStatusTab,
} from '../types';
import {
  FileBarChart2,
  Download,
  Search,
  Check,
  CheckCheck,
  Eye,
  XCircle,
  Clock,
  ChevronLeft,
  ChevronRight,
  Loader2,
} from 'lucide-react';

interface MessageReportsViewProps {
  initialStatusTab?: ReportStatusTab;
  triggerToast: (msg: string, type?: 'success' | 'error') => void;
}

const TABS: Array<{ key: ReportStatusTab; label: string; exportLabel: string }> = [
  { key: 'SENT', label: 'Sent', exportLabel: 'Download Sent Messages' },
  { key: 'DELIVERED', label: 'Delivered', exportLabel: 'Download Delivered Messages' },
  { key: 'READ', label: 'Read', exportLabel: 'Download Read Messages' },
  { key: 'FAILED', label: 'Failed', exportLabel: 'Download Failed Messages' },
  { key: 'ALL', label: 'All Messages', exportLabel: 'Download All Messages' },
];

function formatIst(iso?: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso.endsWith('Z') ? iso : `${iso}Z`);
  return d.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  });
}

export const MessageReportsView: React.FC<MessageReportsViewProps> = ({
  initialStatusTab = 'ALL',
  triggerToast,
}) => {
  const [activeTab, setActiveTab] = useState<ReportStatusTab>(initialStatusTab);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [campaignId, setCampaignId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [search, setSearch] = useState('');
  const [includeSuperseded, setIncludeSuperseded] = useState(false);
  const [page, setPage] = useState(1);

  const [report, setReport] = useState<MessageReportsResponse | null>(null);
  const [campaigns, setCampaigns] = useState<CampaignSummary[]>([]);
  const [categories, setCategories] = useState<CustomerCategory[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [exportingTab, setExportingTab] = useState<ReportStatusTab | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [campRes, catRes] = await Promise.all([
          api.getCampaignHistory().catch(() => []),
          api.getCategories().catch(() => ({ categories: [] })),
        ]);
        if (!active) return;
        setCampaigns(campRes);
        setCategories(catRes.categories || []);
      } catch {
        // ignore
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const loadReports = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await api.getMessageReports({
        status_tab: activeTab,
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
        campaign_id: campaignId ? Number(campaignId) : undefined,
        category_id: categoryId ? Number(categoryId) : undefined,
        search: search.trim() || undefined,
        include_superseded: includeSuperseded,
        page,
        page_size: 50,
      });
      setReport(res);
    } catch (err: any) {
      triggerToast(err?.message || 'Failed to load message reports', 'error');
    } finally {
      setIsLoading(false);
    }
  }, [activeTab, dateFrom, dateTo, campaignId, categoryId, search, includeSuperseded, page, triggerToast]);

  useEffect(() => {
    let active = true;
    const t = setTimeout(() => {
      if (active) void loadReports();
    }, 0);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [loadReports]);

  const handleDownloadExcel = async (tabKey: ReportStatusTab) => {
    setExportingTab(tabKey);
    try {
      const filename = await api.downloadMessageReportsExcel({
        status_tab: tabKey,
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
        campaign_id: campaignId ? Number(campaignId) : undefined,
        category_id: categoryId ? Number(categoryId) : undefined,
        search: search.trim() || undefined,
        include_superseded: includeSuperseded,
      });
      triggerToast(`Downloaded ${filename}`, 'success');
    } catch (err: any) {
      triggerToast(err?.message || 'Excel export failed', 'error');
    } finally {
      setExportingTab(null);
    }
  };

  const activeTabInfo = TABS.find((t) => t.key === activeTab) || TABS[4];

  return (
    <div className="space-y-5">
      {/* Header + Dedicated Export Buttons */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <FileBarChart2 className="h-4 w-4 text-blue-600" />
              <span>Message Reports &amp; Delivery Analytics</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Powered strictly by official Meta WhatsApp status webhooks. Each status tab filters exclusively by each message&apos;s current latest status.
            </p>
          </div>

          <button
            type="button"
            onClick={() => handleDownloadExcel(activeTab)}
            disabled={exportingTab !== null}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-500 disabled:opacity-50 transition"
          >
            {exportingTab === activeTab ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            <span>{activeTabInfo.exportLabel} (.xlsx)</span>
          </button>
        </div>

        {/* All 5 Dedicated Excel Downloads Quick Strip */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mr-1">
            Excel Exports:
          </span>
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => handleDownloadExcel(t.key)}
              disabled={exportingTab !== null}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 transition disabled:opacity-50"
            >
              <Download className="h-3 w-3" />
              <span>{t.exportLabel}</span>
            </button>
          ))}
        </div>
      </div>

      {/* 5 Mutually Exclusive Status Tabs */}
      <div className="flex flex-wrap gap-2">
        {TABS.map((t) => {
          const isActive = activeTab === t.key;
          const cnt = report?.tab_counts?.[t.key] ?? 0;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => {
                setActiveTab(t.key);
                setPage(1);
              }}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold border transition ${isActive
                  ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-800'
                }`}
            >
              <span>{t.label}</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${isActive
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                  }`}
              >
                {cnt}
              </span>
            </button>
          );
        })}
      </div>

      {/* Filters Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder="Search customer, phone, wamid..."
            className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
        </div>

        <input
          type="date"
          value={dateFrom}
          onChange={(e) => { setDateFrom(e.target.value); setPage(1); }}
          title="From Date (IST)"
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
        />

        <input
          type="date"
          value={dateTo}
          onChange={(e) => { setDateTo(e.target.value); setPage(1); }}
          title="To Date (IST)"
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
        />

        <select
          value={campaignId}
          onChange={(e) => { setCampaignId(e.target.value); setPage(1); }}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
        >
          <option value="">All Campaigns</option>
          {campaigns.map((c) => (
            <option key={c.id} value={String(c.id)}>
              {c.name}
            </option>
          ))}
        </select>

        <select
          value={categoryId}
          onChange={(e) => { setCategoryId(e.target.value); setPage(1); }}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
        >
          <option value="">All Categories</option>
          {categories.map((c) => (
            <option key={c.id} value={String(c.id)}>
              {c.name}
            </option>
          ))}
        </select>

        <label className="sm:col-span-2 lg:col-span-5 inline-flex items-center gap-2 text-[11px] font-medium text-slate-600 dark:text-slate-300 cursor-pointer pt-1">
          <input
            type="checkbox"
            checked={includeSuperseded}
            onChange={(e) => {
              setIncludeSuperseded(e.target.checked);
              setPage(1);
            }}
            className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
          />
          <span>Include superseded 0-sent failed runs &amp; archived campaigns in table/export</span>
        </label>
      </div>

      {/* Failure Reason Breakdown when viewing Failed tab */}
      {activeTab === 'FAILED' && report?.failure_breakdown && report.failure_breakdown.length > 0 && (
        <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-3.5 dark:border-rose-900/60 dark:bg-rose-950/20 space-y-2">
          <div className="text-xs font-bold text-rose-800 dark:text-rose-300">
            Why Messages Failed ({report.tab_counts?.FAILED ?? 0} total)
          </div>
          <div className="flex flex-wrap gap-2">
            {report.failure_breakdown.map((fb) => (
              <span
                key={fb.reason}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] text-rose-700 dark:border-rose-900 dark:bg-slate-900 dark:text-rose-300"
              >
                <span className="font-extrabold">{fb.count}</span>
                <span className="truncate max-w-md">{fb.reason}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Report Table */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden dark:border-slate-800 dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
              <tr>
                <th className="px-4 py-3 font-semibold">Customer Name</th>
                <th className="px-4 py-3 font-semibold">Phone Number</th>
                <th className="px-4 py-3 font-semibold">Message / Template</th>
                <th className="px-4 py-3 font-semibold">Campaign Name</th>
                <th className="px-4 py-3 font-semibold">Date &amp; Time (IST)</th>
                <th className="px-4 py-3 font-semibold">Message ID (wamid)</th>
                <th className="px-4 py-3 font-semibold">Actual Status</th>
                {(activeTab === 'FAILED' || activeTab === 'ALL') && (
                  <th className="px-4 py-3 font-semibold">Failure Reason</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
              {isLoading ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400">
                    Loading message reports...
                  </td>
                </tr>
              ) : !report || report.items.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400">
                    No messages found in the <strong>{activeTabInfo.label}</strong> view for these filters.
                  </td>
                </tr>
              ) : (
                report.items.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-white">
                      {row.customer_name}
                    </td>
                    <td className="px-4 py-2.5 font-mono whitespace-nowrap">
                      {row.phone_number}
                    </td>
                    <td className="px-4 py-2.5 max-w-xs">
                      {row.template_name && (
                        <div className="text-[10px] font-mono font-bold text-indigo-600 dark:text-indigo-400">
                          {row.template_name}
                        </div>
                      )}
                      <div className="truncate text-slate-600 dark:text-slate-300" title={row.message_content}>
                        {row.message_content}
                      </div>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-slate-800 dark:text-slate-200">
                        {row.campaign_name}
                      </div>
                      {row.category_name && (
                        <div className="text-[10px] text-slate-400">{row.category_name}</div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap text-[11px] text-slate-500">
                      {formatIst(row.timestamp)}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[10px] text-slate-400 max-w-[160px] truncate" title={row.wamid}>
                      {row.wamid || '-'}
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${row.status === 'READ'
                            ? 'bg-cyan-100 text-cyan-800 dark:bg-cyan-950 dark:text-cyan-300'
                            : row.status === 'DELIVERED'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                              : row.status === 'SENT'
                                ? 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300'
                                : row.status === 'FAILED'
                                  ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                                  : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                      >
                        {row.status === 'READ' ? (
                          <Eye className="h-3 w-3" />
                        ) : row.status === 'DELIVERED' ? (
                          <CheckCheck className="h-3 w-3" />
                        ) : row.status === 'SENT' ? (
                          <Check className="h-3 w-3" />
                        ) : row.status === 'FAILED' ? (
                          <XCircle className="h-3 w-3" />
                        ) : (
                          <Clock className="h-3 w-3" />
                        )}
                        {row.status}
                      </span>
                    </td>
                    {(activeTab === 'FAILED' || activeTab === 'ALL') && (
                      <td className="px-4 py-2.5 text-[11px] text-rose-600 dark:text-rose-400 max-w-xs">
                        {row.failure_reason || '-'}
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {report && report.total_pages > 1 && (
          <div className="flex items-center justify-between border-t border-slate-200 dark:border-slate-800 px-4 py-3 text-xs text-slate-500">
            <span>
              Page <strong>{report.page}</strong> of <strong>{report.total_pages}</strong> ({report.total} rows — Excel exports all matching rows)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-lg border border-slate-200 dark:border-slate-700 p-1.5 disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={page >= report.total_pages}
                onClick={() => setPage((p) => p + 1)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 p-1.5 disabled:opacity-40"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};