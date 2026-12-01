import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { TallyImport, TallyPreviewData } from '../../types';
import {
  UploadCloud, CheckCircle2, AlertCircle, FileSpreadsheet,
  ArrowRight, Download, RefreshCw, Check, Clock, AlertTriangle
} from 'lucide-react';

interface TallyImportViewProps {
  triggerToast: (msg: string, type?: 'success' | 'error') => void;
}

export const TallyImportView: React.FC<TallyImportViewProps> = ({ triggerToast }) => {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<TallyPreviewData | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [selectedSheet, setSelectedSheet] = useState<string>('');
  const [isFullSnapshot, setIsFullSnapshot] = useState<boolean>(true);
  const [isLoadingPreview, setIsLoadingPreview] = useState<boolean>(false);
  const [isImporting, setIsImporting] = useState<boolean>(false);
  const [history, setHistory] = useState<TallyImport[]>([]);

  const fetchHistory = async () => {
    try {
      const res = await api.getTallyHistory();
      setHistory(res);
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => {
    fetchHistory();
  }, []);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    const selected = e.target.files[0];
    setFile(selected);
    setIsLoadingPreview(true);
    setPreview(null);

    const formData = new FormData();
    formData.append('file', selected);

    try {
      const res = await api.previewTallyFile(formData);
      setPreview(res);
      setMapping(res.suggested_mapping || {});
      setSelectedSheet(res.selected_sheet || '');
      triggerToast('File analyzed! Please verify column mappings below.', 'success');
    } catch (err: any) {
      triggerToast(err.message || 'Failed to preview file', 'error');
      setFile(null);
    } finally {
      setIsLoadingPreview(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!preview) return;
    setIsImporting(true);
    try {
      const res = await api.confirmTallyImport({
        filename: preview.filename,
        worksheet_name: selectedSheet,
        column_mapping: mapping,
        is_full_snapshot: isFullSnapshot,
      });

      triggerToast(
        `Import completed! ${res.imported_rows} records synchronized, ${res.updated_rows} updated.`,
        'success'
      );
      setFile(null);
      setPreview(null);
      fetchHistory();
    } catch (err: any) {
      triggerToast(err.message || 'Import failed', 'error');
    } finally {
      setIsImporting(false);
    }
  };

  const targetFields = [
    { key: 'customer_code', label: 'Customer / Ledger Code *', required: true },
    { key: 'customer_name', label: 'Customer / Party Name *', required: true },
    { key: 'mobile', label: 'Mobile / WhatsApp Number *', required: true },
    { key: 'invoice_number', label: 'Invoice / Voucher Number' },
    { key: 'invoice_date', label: 'Invoice Date' },
    { key: 'invoice_amount', label: 'Billed / Debit Amount' },
    { key: 'received_amount', label: 'Received / Credit Amount' },
    { key: 'outstanding_amount', label: 'Outstanding / Balance' },
    { key: 'due_date', label: 'Due Date' },
    { key: 'address', label: 'Address' },
    { key: 'email', label: 'Email' },
  ];

  return (
    <div className="space-y-6">
      {/* Upload Box */}
      <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center transition hover:border-blue-500 dark:border-slate-700 dark:bg-slate-900">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-blue-50 text-blue-600 dark:bg-blue-950 dark:text-blue-400">
          <UploadCloud className="h-7 w-7" />
        </div>
        <h3 className="mt-3 text-base font-bold text-slate-900 dark:text-white">
          Upload Tally Accounting File (Excel or CSV)
        </h3>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
          Supports customer ledgers, itemized outstanding bills, and payment vouchers exported from Tally ERP 9 or TallyPrime.
        </p>

        <div className="mt-5 flex justify-center items-center gap-3">
          <label className="cursor-pointer rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-blue-500 transition">
            <span>{isLoadingPreview ? 'Reading File...' : 'Choose File to Sync'}</span>
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleFileChange}
              disabled={isLoadingPreview}
              className="hidden"
            />
          </label>
        </div>
      </div>

      {/* Mapping & Preview Section */}
      {preview && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div>
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                Step 2: Map Columns from {preview.filename}
              </h4>
              <p className="text-xs text-slate-500">
                Found {preview.columns.length} columns in file. Please verify mapped accounting fields.
              </p>
            </div>

            {preview.sheets.length > 1 && (
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Select Worksheet:
                </span>
                <select
                  value={selectedSheet}
                  onChange={(e) => setSelectedSheet(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800 text-slate-900 dark:text-white"
                >
                  {preview.sheets.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Mapping Grid */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {targetFields.map((field) => (
              <div key={field.key} className="rounded-lg border border-slate-200 p-3 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40">
                <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1">
                  {field.label}
                </label>
                <select
                  value={mapping[field.key] || ''}
                  onChange={(e) => setMapping({ ...mapping, [field.key]: e.target.value })}
                  className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  <option value="">-- Ignore Field --</option>
                  {preview.columns.map((col) => (
                    <option key={col} value={col}>
                      {col}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          {/* Preview Table */}
          <div>
            <h5 className="text-xs font-bold text-slate-900 dark:text-white mb-2">
              File Data Preview (First 5 Rows)
            </h5>
            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                  <tr>
                    {preview.columns.slice(0, 8).map((col) => (
                      <th key={col} className="px-3 py-2 font-semibold whitespace-nowrap">
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-slate-600 dark:text-slate-300">
                  {preview.preview_data.slice(0, 5).map((row, idx) => (
                    <tr key={idx}>
                      {preview.columns.slice(0, 8).map((col) => (
                        <td key={col} className="px-3 py-2 whitespace-nowrap">
                          {String(row[col] ?? '')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Synchronize Confirm Button */}
          <div className="flex items-center justify-between border-t border-slate-100 pt-4 dark:border-slate-800">
            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
              <input
                type="checkbox"
                checked={isFullSnapshot}
                onChange={(e) => setIsFullSnapshot(e.target.checked)}
                className="rounded border-slate-300 text-blue-600"
              />
              <span>Replace old pending balances with this Excel (deletes old Excels &amp; runs Monday automation only on this file)</span>
            </label>

            <button
              onClick={handleConfirmImport}
              disabled={isImporting}
              className="flex items-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-emerald-500 transition disabled:opacity-50"
            >
              <Check className="h-4 w-4" />
              <span>{isImporting ? 'Synchronizing Balances...' : 'Confirm & Import to Database'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Import History Table */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-4">
          Tally Synchronization History
        </h4>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
              <tr>
                <th className="pb-3 font-semibold">File Name</th>
                <th className="pb-3 font-semibold">Type</th>
                <th className="pb-3 font-semibold">Total Rows</th>
                <th className="pb-3 font-semibold">Imported</th>
                <th className="pb-3 font-semibold">Updated</th>
                <th className="pb-3 font-semibold">Errors</th>
                <th className="pb-3 font-semibold">Status</th>
                <th className="pb-3 font-semibold">Date & Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
              {history.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-6 text-center text-slate-400">
                    No Tally files synchronized yet. Upload your first file above.
                  </td>
                </tr>
              ) : (
                history.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/50">
                    <td className="py-3 font-medium text-slate-900 dark:text-white">
                      {item.filename}
                    </td>
                    <td className="py-3">{item.file_type}</td>
                    <td className="py-3">{item.total_rows}</td>
                    <td className="py-3 text-emerald-600 font-semibold">{item.imported_rows}</td>
                    <td className="py-3 text-blue-600 font-semibold">{item.updated_rows}</td>
                    <td className="py-3 text-rose-600 font-semibold">{item.error_count}</td>
                    <td className="py-3">
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          item.status === 'SUCCESS'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                            : item.status === 'PARTIAL'
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                            : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                        }`}
                      >
                        {item.status}
                      </span>
                    </td>
                    <td className="py-3 text-slate-400">
                      {new Date(item.created_at).toLocaleString('en-IN')}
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
