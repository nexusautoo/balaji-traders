import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../services/api';
import {
  BatchDay, BatchRecipientItem, BatchTabDay, BatchesOverviewResponse
} from '../../types';
import {
  UploadCloud, Users, CheckCircle2, XCircle, Search, CopyCheck,
  Edit3, ArrowLeftRight, Check, X, Ban, RotateCcw
} from 'lucide-react';

const DAYS: BatchDay[] = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];

interface CustomersViewProps {
  triggerToast: (msg: string, type?: 'success' | 'error') => void;
}

export const CustomersView: React.FC<CustomersViewProps> = ({ triggerToast }) => {
  const [selectedDay, setSelectedDay] = useState<BatchTabDay>('MONDAY');
  const [overview, setOverview] = useState<BatchesOverviewResponse | null>(null);
  const [recipients, setRecipients] = useState<BatchRecipientItem[]>([]);
  const [overflowRecipients, setOverflowRecipients] = useState<BatchRecipientItem[]>([]);
  const [issueRecipients, setIssueRecipients] = useState<BatchRecipientItem[]>([]);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'VALID' | 'DUPLICATE' | 'INVALID_PHONE' | 'OPTED_OUT'>('ALL');
  const [search, setSearch] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editMobile, setEditMobile] = useState('');
  const [swappingId, setSwappingId] = useState<number | null>(null);

  const loadBatchData = useCallback(async (day: BatchTabDay, forceRefresh: boolean = false) => {
    try {
      const [ov, rec, overflowRes, issuesRes] = await Promise.all([
        api.getBatchesOverview(forceRefresh),
        api.getBatchRecipients(day, { forceRefresh }),
        api.getBatchRecipients('UNASSIGNED', { forceRefresh }).catch(() => ({ recipients: [] })),
        api.getBatchRecipients('ISSUES', { forceRefresh }).catch(() => ({ recipients: [] })),
      ]);
      setOverview(ov);
      setRecipients(rec.recipients || []);
      setOverflowRecipients(overflowRes.recipients || []);
      setIssueRecipients(issuesRes.recipients || []);
    } catch (err: any) {
      triggerToast(err?.message || 'Failed to load batch data', 'error');
    } finally {
      setIsLoading(false);
    }
  }, [triggerToast]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [ov, rec, overflowRes, issuesRes] = await Promise.all([
          api.getBatchesOverview(),
          api.getBatchRecipients(selectedDay),
          api.getBatchRecipients('UNASSIGNED').catch(() => ({ recipients: [] })),
          api.getBatchRecipients('ISSUES').catch(() => ({ recipients: [] })),
        ]);
        if (!active) return;
        setOverview(ov);
        setRecipients(rec.recipients || []);
        setOverflowRecipients(overflowRes.recipients || []);
        setIssueRecipients(issuesRes.recipients || []);
      } catch (err: any) {
        if (active) {
          triggerToast(err?.message || 'Failed to load batch data', 'error');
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
  }, [selectedDay, triggerToast]);

  const handleSelectTab = (day: BatchTabDay) => {
    if (day === selectedDay) return;
    setIsLoading(true);
    setSelectedDay(day);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    const file = e.target.files[0];
    setIsUploading(true);
    const formData = new FormData();
    formData.append('file', file);
    try {
      const res = await api.importBatchCustomers(formData);
      triggerToast(
        `Imported ${res.imported_count} new customer(s), ${res.skipped_duplicates} duplicate(s) skipped. Total in DB: ${res.total_customers_in_db}.`,
        'success'
      );
      setIsLoading(true);
      await loadBatchData(selectedDay, true);
    } catch (err: any) {
      triggerToast(err?.message || 'Customer import failed', 'error');
    } finally {
      setIsUploading(false);
      e.target.value = '';
    }
  };

  const handleSaveMobile = async (custId: number) => {
    if (!editMobile.trim()) return;
    try {
      const res = await api.updateCustomerContact(custId, { mobile: editMobile.trim() });
      triggerToast(res.message || 'Mobile updated!', 'success');
      setEditingId(null);
      setEditMobile('');
      setIsLoading(true);
      await loadBatchData(selectedDay, true);
    } catch (err: any) {
      triggerToast(err?.message || 'Failed to update mobile number', 'error');
    }
  };

  const handleToggleOptOut = async (cust: BatchRecipientItem) => {
    try {
      const nextOptOut = !cust.opt_out;
      const res = await api.updateCustomerContact(cust.id, { opt_out: nextOptOut });
      triggerToast(res.message || (nextOptOut ? 'Customer marked opted-out' : 'Customer re-enabled'), 'success');
      setIsLoading(true);
      await loadBatchData(selectedDay, true);
    } catch (err: any) {
      triggerToast(err?.message || 'Failed to update opt-out status', 'error');
    }
  };

  const handleSwapWithOverflow = async (targetCustomerId: number, overflowCustomerId: number) => {
    if (!overflowCustomerId) return;
    setSwappingId(targetCustomerId);
    try {
      const res = await api.swapOverflowCustomer({
        target_customer_id: targetCustomerId,
        overflow_customer_id: overflowCustomerId,
      });
      triggerToast(res.message || 'Customer swapped with overflow slot!', 'success');
      setIsLoading(true);
      await loadBatchData(selectedDay, true);
    } catch (err: any) {
      triggerToast(err?.message || 'Failed to swap customer slot', 'error');
    } finally {
      setSwappingId(null);
    }
  };

  const validOverflowChoices = overflowRecipients.filter(
    (o) => o.is_phone_valid && !o.opt_out && o.validation_status === 'VALID'
  );
  const replaceableBatchSlots = issueRecipients.filter(
    (s) => s.validation_status === 'INVALID_PHONE' || s.validation_status === 'DUPLICATE'
  );
  const totalIssuesCount = (overview?.total_duplicate_customers ?? 0) + (overview?.total_invalid_customers ?? 0);

  const filtered = recipients.filter((r) => {
    if (statusFilter !== 'ALL' && r.validation_status !== statusFilter) return false;
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      r.customer_name.toLowerCase().includes(q) ||
      r.original_mobile.toLowerCase().includes(q) ||
      r.normalized_phone.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      {/* Header + Safe Import */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex flex-wrap items-center gap-2">
            <Users className="h-4 w-4 text-blue-600 shrink-0" />
            <span>Customer Batches ({overview?.total_customers_in_db ?? 0} Total Records)</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            6 permanent weekday batches (150 slots each). Duplicate phones within or across batches &amp; invalid numbers are automatically excluded from campaign billing.
            {overview && overview.unassigned_customers > 0 && (
              <span className="ml-1 text-amber-600 font-semibold">
                ({overview.unassigned_customers} Overflow record(s) beyond 900 preserved safely.)
              </span>
            )}
          </p>
        </div>

        <label className="inline-flex shrink-0 whitespace-nowrap cursor-pointer items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-blue-500 transition">
          <UploadCloud className="h-4 w-4 shrink-0" />
          <span>{isUploading ? 'Importing...' : 'Import Customers (Excel/CSV)'}</span>
          <input
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={handleImportFile}
            disabled={isUploading}
            className="hidden"
          />
        </label>
      </div>

      {/* Day Tabs + Overflow Tab + Cleanup Review Tab + Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {DAYS.map((day, idx) => (
            <button
              key={day}
              onClick={() => handleSelectTab(day)}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                selectedDay === day
                  ? 'bg-blue-600 text-white'
                  : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-800'
              }`}
            >
              Batch {idx + 1}: {day}
            </button>
          ))}
          <button
            onClick={() => handleSelectTab('ISSUES')}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              selectedDay === 'ISSUES'
                ? 'bg-rose-600 text-white'
                : 'bg-rose-50 text-rose-800 border border-rose-200 hover:bg-rose-100 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-900'
            }`}
          >
            Needs Cleanup ({totalIssuesCount || issueRecipients.length})
          </button>
          <button
            onClick={() => handleSelectTab('UNASSIGNED')}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              selectedDay === 'UNASSIGNED'
                ? 'bg-amber-600 text-white'
                : 'bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900'
            }`}
          >
            Overflow / Unassigned ({overview?.unassigned_customers ?? overflowRecipients.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            className="w-full sm:w-auto rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          >
            <option value="ALL">All Statuses</option>
            <option value="VALID">Valid Only</option>
            <option value="DUPLICATE">Duplicate Phone</option>
            <option value="INVALID_PHONE">Invalid Phone</option>
            <option value="OPTED_OUT">Opted Out</option>
          </select>

          <div className="relative w-full sm:w-56">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name or phone..."
              className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden dark:border-slate-800 dark:bg-slate-900">
        <div className="overflow-x-auto max-h-[550px]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300 sticky top-0">
              <tr>
                <th className="px-4 py-3 font-semibold">#</th>
                <th className="px-4 py-3 font-semibold">Customer Name</th>
                <th className="px-4 py-3 font-semibold">First Mobile Number</th>
                <th className="px-4 py-3 font-semibold">WhatsApp Normalized</th>
                <th className="px-4 py-3 font-semibold">Validation Status</th>
                <th className="px-4 py-3 font-semibold text-right">Cleanup Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400">
                    Loading customers...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400">
                    No matching customers in this view.
                  </td>
                </tr>
              ) : (
                filtered.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-2.5 font-mono text-slate-400 whitespace-nowrap">
                      #{r.global_position || r.batch_position}
                      {selectedDay === 'ISSUES' && r.batch_day && (
                        <span className="ml-1.5 rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 dark:text-slate-300">
                          {r.batch_day.slice(0, 3)}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-white">
                      <div>{r.customer_name}</div>
                      {r.duplicate_reason && (
                        <div className="text-[10px] font-normal text-amber-600 dark:text-amber-400">
                          {r.duplicate_reason}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 font-mono">
                      {editingId === r.id ? (
                        <div className="flex items-center gap-1">
                          <input
                            type="text"
                            value={editMobile}
                            onChange={(e) => setEditMobile(e.target.value)}
                            className="w-28 rounded border border-blue-400 px-2 py-1 text-xs font-mono text-slate-900 dark:bg-slate-800 dark:text-white"
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveMobile(r.id)}
                            className="rounded bg-emerald-600 p-1 text-white"
                            title="Save number"
                          >
                            <Check className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="rounded bg-slate-200 p-1 text-slate-700 dark:bg-slate-700 dark:text-slate-200"
                            title="Cancel"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      ) : (
                        r.original_mobile
                      )}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-slate-500">{r.normalized_phone}</td>
                    <td className="px-4 py-2.5">
                      {r.validation_status === 'VALID' ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 border border-emerald-200 dark:bg-emerald-950 dark:border-emerald-800 dark:text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" /> VALID
                        </span>
                      ) : r.validation_status === 'DUPLICATE' ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700 border border-amber-200 dark:bg-amber-950 dark:border-amber-800 dark:text-amber-300">
                          <CopyCheck className="h-3 w-3" /> DUPLICATE
                        </span>
                      ) : r.validation_status === 'OPTED_OUT' ? (
                        <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          OPTED OUT
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700 border border-rose-200 dark:bg-rose-950 dark:border-rose-800 dark:text-rose-300">
                          <XCircle className="h-3 w-3" /> INVALID PHONE
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(r.id);
                            setEditMobile(r.original_mobile);
                          }}
                          title="Fix mobile number"
                          className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                        >
                          <Edit3 className="h-3 w-3" />
                          <span>Edit</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleToggleOptOut(r)}
                          title={r.opt_out ? 'Re-enable for campaigns' : 'Exclude (mark opted out)'}
                          className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                        >
                          {r.opt_out ? <RotateCcw className="h-3 w-3 text-emerald-600" /> : <Ban className="h-3 w-3 text-slate-400" />}
                          <span>{r.opt_out ? 'Enable' : 'Exclude'}</span>
                        </button>

                        {selectedDay !== 'UNASSIGNED' &&
                          (r.validation_status === 'INVALID_PHONE' || r.validation_status === 'DUPLICATE') &&
                          validOverflowChoices.length > 0 && (
                            <div className="inline-flex items-center gap-1">
                              <ArrowLeftRight className="h-3 w-3 text-amber-600" />
                              <select
                                disabled={swappingId === r.id}
                                defaultValue=""
                                onChange={(e) => {
                                  const oid = Number(e.target.value);
                                  if (oid) handleSwapWithOverflow(r.id, oid);
                                }}
                                className="max-w-[160px] rounded border border-amber-300 bg-amber-50 px-1.5 py-1 text-[10px] font-semibold text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200"
                              >
                                <option value="">Swap Overflow...</option>
                                {validOverflowChoices.map((ovItem) => (
                                  <option key={ovItem.id} value={ovItem.id}>
                                    #{ovItem.global_position} {ovItem.customer_name.slice(0, 22)}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}

                        {selectedDay === 'UNASSIGNED' &&
                          r.validation_status === 'VALID' &&
                          replaceableBatchSlots.length > 0 && (
                            <div className="inline-flex items-center gap-1">
                              <ArrowLeftRight className="h-3 w-3 text-amber-600" />
                              <select
                                disabled={swappingId === r.id}
                                defaultValue=""
                                onChange={(e) => {
                                  const targetId = Number(e.target.value);
                                  if (targetId) handleSwapWithOverflow(targetId, r.id);
                                }}
                                className="max-w-[180px] rounded border border-amber-300 bg-amber-50 px-1.5 py-1 text-[10px] font-semibold text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200"
                              >
                                <option value="">Assign to Invalid/Dup Slot...</option>
                                {replaceableBatchSlots.map((slot) => (
                                  <option key={slot.id} value={slot.id}>
                                    {(slot.batch_day || '').slice(0, 3)} #{slot.global_position} ({slot.validation_status === 'DUPLICATE' ? 'Dup' : 'Inv'})
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}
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
