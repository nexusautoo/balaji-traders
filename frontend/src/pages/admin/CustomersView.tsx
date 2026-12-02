import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { BatchDay, BatchRecipientItem, BatchesOverviewResponse } from '../../types';
import { UploadCloud, Users, CheckCircle2, XCircle, Search } from 'lucide-react';

const DAYS: BatchDay[] = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];

interface CustomersViewProps {
  triggerToast: (msg: string, type?: 'success' | 'error') => void;
}

export const CustomersView: React.FC<CustomersViewProps> = ({ triggerToast }) => {
  const [selectedDay, setSelectedDay] = useState<BatchDay>('MONDAY');
  const [overview, setOverview] = useState<BatchesOverviewResponse | null>(null);
  const [recipients, setRecipients] = useState<BatchRecipientItem[]>([]);
  const [search, setSearch] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isUploading, setIsUploading] = useState(false);

  const loadBatchData = async (day: BatchDay) => {
    setIsLoading(true);
    try {
      const [ov, rec] = await Promise.all([
        api.getBatchesOverview(),
        api.getBatchRecipients(day),
      ]);
      setOverview(ov);
      setRecipients(rec.recipients || []);
    } catch (err: any) {
      triggerToast(err?.message || 'Failed to load batch data', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadBatchData(selectedDay);
  }, [selectedDay]);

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
      loadBatchData(selectedDay);
    } catch (err: any) {
      triggerToast(err?.message || 'Customer import failed', 'error');
    } finally {
      setIsUploading(false);
      e.target.value = '';
    }
  };

  const filtered = recipients.filter((r) => {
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
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Users className="h-4 w-4 text-blue-600" />
            Customer Batches ({overview?.total_customers_in_db ?? 0} Total Records)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            6 permanent weekday batches of 150 customers each. If a customer has 2 numbers, only the first number is used.
            {overview && overview.unassigned_customers > 0 && (
              <span className="ml-1 text-amber-600 font-semibold">
                ({overview.unassigned_customers} extra record(s) beyond 900 preserved safely.)
              </span>
            )}
          </p>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-blue-500 transition">
          <UploadCloud className="h-4 w-4" />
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

      {/* Day Tabs + Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {DAYS.map((day, idx) => (
            <button
              key={day}
              onClick={() => setSelectedDay(day)}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                selectedDay === day
                  ? 'bg-blue-600 text-white'
                  : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-800'
              }`}
            >
              Batch {idx + 1}: {day}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search batch..."
            className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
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
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
              {isLoading ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-slate-400">
                    Loading customers...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-slate-400">
                    No customers in this batch.
                  </td>
                </tr>
              ) : (
                filtered.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-2.5 font-mono text-slate-400">{r.batch_position}</td>
                    <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-white">
                      {r.customer_name}
                    </td>
                    <td className="px-4 py-2.5 font-mono">{r.original_mobile}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-500">{r.normalized_phone}</td>
                    <td className="px-4 py-2.5">
                      {r.validation_status === 'VALID' ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 border border-emerald-200 dark:bg-emerald-950 dark:border-emerald-800 dark:text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" /> VALID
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
