import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { Customer } from '../../types';
import { Search, Send, IndianRupee, Eye } from 'lucide-react';
import { Modal } from '../../components/Modal';

interface OwnerOutstandingViewProps {
  triggerToast: (msg: string, type?: 'success' | 'error') => void;
}

export const OwnerOutstandingView: React.FC<OwnerOutstandingViewProps> = ({ triggerToast }) => {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [search, setSearch] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [sendingId, setSendingId] = useState<number | null>(null);

  // Detail Modal
  const [selectedCustId, setSelectedCustId] = useState<number | null>(null);
  const [custDetail, setCustDetail] = useState<any | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);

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
      triggerToast(`WhatsApp statement dispatched to ${c.customer_name}!`, 'success');
      fetchOutstanding();
    } catch (e: any) {
      triggerToast(e.message || 'Dispatch failed', 'error');
    } finally {
      setSendingId(null);
    }
  };

  const handleOpenDetail = async (id: number) => {
    setSelectedCustId(id);
    setIsLoadingDetail(true);
    try {
      const res = await api.getCustomer(id);
      setCustDetail(res);
    } catch (e: any) {
      triggerToast(e.message || 'Failed to load details', 'error');
      setSelectedCustId(null);
    } finally {
      setIsLoadingDetail(false);
    }
  };

  const totalOutstanding = customers.reduce((sum, c) => sum + Number(c.total_outstanding || 0), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Outstanding Customer Balances
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Total Pending Receivables: <strong className="text-rose-600 dark:text-rose-400">₹{totalOutstanding.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</strong> across {customers.length} party account(s).
          </p>
        </div>

        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search party by name or mobile..."
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden dark:border-slate-800 dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
              <tr>
                <th className="px-4 py-3 font-semibold">Party / Customer Name</th>
                <th className="px-4 py-3 font-semibold">Contact Mobile</th>
                <th className="px-4 py-3 font-semibold">Pending Invoices</th>
                <th className="px-4 py-3 font-semibold">Outstanding Due</th>
                <th className="px-4 py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
              {isLoading ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-slate-400">
                    Loading accounts...
                  </td>
                </tr>
              ) : customers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-slate-400">
                    No pending receivables found.
                  </td>
                </tr>
              ) : (
                customers.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">
                      {c.customer_name}
                      <span className="block text-[10px] font-mono text-slate-400">{c.customer_code}</span>
                    </td>
                    <td className="px-4 py-3 font-mono">{c.mobile}</td>
                    <td className="px-4 py-3">{c.total_invoices} pending</td>
                    <td className="px-4 py-3 font-bold text-rose-600 dark:text-rose-400">
                      ₹{c.total_outstanding.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          onClick={() => handleOpenDetail(c.id)}
                          className="rounded p-1.5 text-slate-500 hover:text-blue-600 dark:hover:text-blue-400"
                          title="View Invoices"
                        >
                          <Eye className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => handleSendStatement(c)}
                          disabled={sendingId === c.id || c.opt_out}
                          className="flex items-center gap-1 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-emerald-500 disabled:opacity-50"
                        >
                          <Send className="h-3 w-3" />
                          <span>{sendingId === c.id ? 'Sending...' : 'Send Statement'}</span>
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

      {/* Itemized Invoices Modal */}
      <Modal
        isOpen={selectedCustId !== null}
        onClose={() => setSelectedCustId(null)}
        title={custDetail?.customer_name || 'Customer Account'}
        subtitle={`Pending Vouchers for ${custDetail?.customer_code}`}
        maxWidth="2xl"
      >
        {isLoadingDetail || !custDetail ? (
          <div className="py-8 text-center">Loading vouchers...</div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-lg bg-rose-50 p-3 text-xs font-bold text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
              Total Outstanding: ₹{custDetail.total_outstanding.toLocaleString('en-IN')}
            </div>

            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Inv #</th>
                    <th className="px-3 py-2 font-semibold">Date</th>
                    <th className="px-3 py-2 font-semibold">Total Amount</th>
                    <th className="px-3 py-2 font-semibold">Received</th>
                    <th className="px-3 py-2 font-semibold">Pending</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {custDetail.invoices.map((inv: any) => (
                    <tr key={inv.id}>
                      <td className="px-3 py-2 font-medium">{inv.invoice_number}</td>
                      <td className="px-3 py-2 text-slate-500">
                        {new Date(inv.invoice_date).toLocaleDateString('en-IN')}
                      </td>
                      <td className="px-3 py-2">₹{inv.invoice_amount.toLocaleString('en-IN')}</td>
                      <td className="px-3 py-2 text-emerald-600">₹{inv.received_amount.toLocaleString('en-IN')}</td>
                      <td className="px-3 py-2 font-bold text-rose-600">₹{inv.outstanding_amount.toLocaleString('en-IN')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
