import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { Customer } from '../../types';
import {
  IndianRupee, Send, Search, CheckCircle2, AlertTriangle,
  ArrowUpDown, Filter, Download
} from 'lucide-react';

interface OutstandingViewProps {
  triggerToast: (msg: string, type?: 'success' | 'error') => void;
}

export const OutstandingView: React.FC<OutstandingViewProps> = ({ triggerToast }) => {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [search, setSearch] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [sendingId, setSendingId] = useState<number | null>(null);

  const fetchOutstanding = async () => {
    setIsLoading(true);
    try {
      const res = await api.getCustomers({
        search: search || undefined,
        has_outstanding: true,
      });
      setCustomers(res);
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchOutstanding();
  }, [search]);

  const handleSendStatement = async (c: Customer) => {
    setSendingId(c.id);
    try {
      await api.sendSingleStatement(c.id);
      triggerToast(`Weekly statement sent to ${c.customer_name}`, 'success');
      fetchOutstanding();
    } catch (e: any) {
      triggerToast(e.message || 'Dispatch failed', 'error');
    } finally {
      setSendingId(null);
    }
  };

  const totalOutstanding = customers.reduce((sum, c) => sum + Number(c.total_outstanding || 0), 0);

  return (
    <div className="space-y-6">
      {/* KPI Highlight */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
            Total Pending Receivables
          </span>
          <div className="mt-2 text-2xl font-bold text-rose-600 dark:text-rose-400">
            ₹{totalOutstanding.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
          </div>
          <span className="text-xs text-slate-400">Balaji Traders Active Ledger</span>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
            Parties with Due Balance
          </span>
          <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">
            {customers.length}
          </div>
          <span className="text-xs text-slate-400">Eligible for weekly statement</span>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
            Automation Rule
          </span>
          <div className="mt-2 text-sm font-semibold text-emerald-600 dark:text-emerald-400">
            Monday 10:00 AM IST
          </div>
          <span className="text-xs text-slate-400">Zero-balance customers auto-excluded</span>
        </div>
      </div>

      {/* Search & Actions */}
      <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search party by name, ledger code, or phone..."
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
        </div>
      </div>

      {/* Outstanding Table */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden dark:border-slate-800 dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
              <tr>
                <th className="px-4 py-3 font-semibold">Party Code</th>
                <th className="px-4 py-3 font-semibold">Customer / Business Name</th>
                <th className="px-4 py-3 font-semibold">Contact Mobile</th>
                <th className="px-4 py-3 font-semibold">Pending Vouchers</th>
                <th className="px-4 py-3 font-semibold">Outstanding Amount</th>
                <th className="px-4 py-3 font-semibold text-right">Instant Dispatch</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400">
                    Loading outstanding balances...
                  </td>
                </tr>
              ) : customers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400">
                    All accounts reconciled! No pending outstanding balances found.
                  </td>
                </tr>
              ) : (
                customers.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40 transition">
                    <td className="px-4 py-3 font-mono font-medium text-slate-900 dark:text-white">
                      {c.customer_code}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">
                      {c.customer_name}
                    </td>
                    <td className="px-4 py-3 font-mono">{c.mobile}</td>
                    <td className="px-4 py-3">
                      <span className="rounded bg-slate-100 dark:bg-slate-800 px-2 py-0.5 font-medium">
                        {c.total_invoices} invoice(s)
                      </span>
                    </td>
                    <td className="px-4 py-3 font-bold text-rose-600 dark:text-rose-400">
                      ₹{c.total_outstanding.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => handleSendStatement(c)}
                        disabled={sendingId === c.id || c.opt_out}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-emerald-500 transition disabled:opacity-50"
                      >
                        <Send className="h-3 w-3" />
                        <span>{sendingId === c.id ? 'Sending...' : 'Send Statement'}</span>
                      </button>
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
