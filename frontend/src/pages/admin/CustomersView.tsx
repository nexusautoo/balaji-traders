import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { Customer, CustomerDetailResponse } from '../../types';
import { Modal } from '../../components/Modal';
import {
  Search, Users, MessageSquare, Send, CheckCircle2,
  XCircle, Plus, Eye, IndianRupee, Phone, MapPin, Mail
} from 'lucide-react';

interface CustomersViewProps {
  triggerToast: (msg: string, type?: 'success' | 'error') => void;
}

export const CustomersView: React.FC<CustomersViewProps> = ({ triggerToast }) => {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [hasOutFilter, setHasOutFilter] = useState<boolean | undefined>(undefined);
  const [isLoading, setIsLoading] = useState(true);

  // Detail Modal
  const [selectedCustId, setSelectedCustId] = useState<number | null>(null);
  const [custDetail, setCustDetail] = useState<any | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);

  // New Customer Modal
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [newCust, setNewCust] = useState({
    customer_code: '',
    customer_name: '',
    mobile: '',
    address: '',
    email: '',
  });

  const fetchCustomers = async () => {
    setIsLoading(true);
    try {
      const res = await api.getCustomers({
        search: search || undefined,
        status: statusFilter || undefined,
        has_outstanding: hasOutFilter,
      });
      setCustomers(res);
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchCustomers();
  }, [search, statusFilter, hasOutFilter]);

  const handleOpenDetail = async (id: number) => {
    setSelectedCustId(id);
    setIsLoadingDetail(true);
    try {
      const res = await api.getCustomer(id);
      setCustDetail(res);
    } catch (e: any) {
      triggerToast(e.message || 'Failed to fetch customer details', 'error');
      setSelectedCustId(null);
    } finally {
      setIsLoadingDetail(false);
    }
  };

  const handleSendStatement = async (customerId: number, name: string) => {
    try {
      const res = await api.sendSingleStatement(customerId);
      triggerToast(`Statement sent to ${name}!`, 'success');
      fetchCustomers();
      if (selectedCustId === customerId) {
        handleOpenDetail(customerId);
      }
    } catch (e: any) {
      triggerToast(e.message || 'Failed to dispatch statement', 'error');
    }
  };

  const handleToggleOptOut = async (c: Customer) => {
    try {
      await api.updateCustomer(c.id, { opt_out: !c.opt_out });
      triggerToast(`Customer ${c.customer_name} opt-out updated`, 'success');
      fetchCustomers();
    } catch (e: any) {
      triggerToast(e.message || 'Failed to update', 'error');
    }
  };

  const handleCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createCustomer(newCust);
      triggerToast('Customer added successfully', 'success');
      setIsAddOpen(false);
      setNewCust({ customer_code: '', customer_name: '', mobile: '', address: '', email: '' });
      fetchCustomers();
    } catch (e: any) {
      triggerToast(e.message || 'Failed to create customer', 'error');
    }
  };

  return (
    <div className="space-y-6">
      {/* Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-1 items-center gap-3 min-w-[280px]">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by customer name, code or mobile..."
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <select
            value={hasOutFilter === undefined ? '' : String(hasOutFilter)}
            onChange={(e) => {
              const val = e.target.value;
              setHasOutFilter(val === '' ? undefined : val === 'true');
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          >
            <option value="">All Balances</option>
            <option value="true">With Outstanding Only</option>
            <option value="false">Zero Balance Only</option>
          </select>
        </div>

        <button
          onClick={() => setIsAddOpen(true)}
          className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-blue-500 transition"
        >
          <Plus className="h-4 w-4" />
          <span>Add Customer</span>
        </button>
      </div>

      {/* Customers Table */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden dark:border-slate-800 dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
              <tr>
                <th className="px-4 py-3 font-semibold">Code / Ledger</th>
                <th className="px-4 py-3 font-semibold">Party Name</th>
                <th className="px-4 py-3 font-semibold">Mobile Number</th>
                <th className="px-4 py-3 font-semibold">WhatsApp Status</th>
                <th className="px-4 py-3 font-semibold">Pending Vouchers</th>
                <th className="px-4 py-3 font-semibold">Total Outstanding</th>
                <th className="px-4 py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    Loading customers...
                  </td>
                </tr>
              ) : customers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    No customers found matching search criteria.
                  </td>
                </tr>
              ) : (
                customers.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40 transition">
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">
                      {c.customer_code}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">
                      {c.customer_name}
                    </td>
                    <td className="px-4 py-3 font-mono">{c.mobile}</td>
                    <td className="px-4 py-3">
                      {c.opt_out ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700 border border-rose-200 dark:bg-rose-950 dark:border-rose-900 dark:text-rose-300">
                          <XCircle className="h-3 w-3" /> Opted Out
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 border border-emerald-200 dark:bg-emerald-950 dark:border-emerald-900 dark:text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" /> WhatsApp Active
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">{c.total_invoices}</td>
                    <td className="px-4 py-3 font-bold text-slate-900 dark:text-white">
                      ₹{c.total_outstanding.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          onClick={() => handleOpenDetail(c.id)}
                          title="View Ledger & Chat History"
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-blue-600 transition dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-blue-400"
                        >
                          <Eye className="h-4 w-4" />
                        </button>
                        {c.total_outstanding > 0 && !c.opt_out && (
                          <button
                            onClick={() => handleSendStatement(c.id, c.customer_name)}
                            title="Send WhatsApp Statement Now"
                            className="flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700 border border-emerald-200 hover:bg-emerald-100 transition dark:bg-emerald-950/60 dark:border-emerald-800 dark:text-emerald-300"
                          >
                            <Send className="h-3 w-3" />
                            <span>Statement</span>
                          </button>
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

      {/* Detail Modal */}
      <Modal
        isOpen={selectedCustId !== null}
        onClose={() => setSelectedCustId(null)}
        title={custDetail ? custDetail.customer_name : 'Customer Details'}
        subtitle={custDetail ? `Customer Code: ${custDetail.customer_code}` : ''}
        maxWidth="3xl"
      >
        {isLoadingDetail || !custDetail ? (
          <div className="py-12 text-center">Loading details...</div>
        ) : (
          <div className="space-y-6">
            {/* Quick Profile Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40">
                <span className="text-[10px] uppercase font-bold text-slate-400">Mobile</span>
                <div className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-white">
                  <Phone className="h-3.5 w-3.5 text-blue-500" />
                  <span>{custDetail.mobile}</span>
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40">
                <span className="text-[10px] uppercase font-bold text-slate-400">Total Outstanding</span>
                <div className="mt-1 flex items-center gap-1.5 text-xs font-bold text-rose-600 dark:text-rose-400">
                  <IndianRupee className="h-3.5 w-3.5" />
                  <span>₹{custDetail.total_outstanding.toLocaleString('en-IN')}</span>
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40">
                <span className="text-[10px] uppercase font-bold text-slate-400">Address</span>
                <div className="mt-1 text-xs text-slate-700 dark:text-slate-300 truncate">
                  {custDetail.address || 'Hyderabad, Telangana'}
                </div>
              </div>
            </div>

            {/* Invoices Breakdown */}
            <div>
              <h5 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                Itemized Invoices & Vouchers ({custDetail.invoices.length})
              </h5>
              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800 max-h-48">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800 sticky top-0 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Inv Number</th>
                      <th className="px-3 py-2 font-semibold">Date</th>
                      <th className="px-3 py-2 font-semibold">Amount</th>
                      <th className="px-3 py-2 font-semibold">Received</th>
                      <th className="px-3 py-2 font-semibold">Outstanding</th>
                      <th className="px-3 py-2 font-semibold">Status</th>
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
                        <td className="px-3 py-2 font-semibold text-rose-600">₹{inv.outstanding_amount.toLocaleString('en-IN')}</td>
                        <td className="px-3 py-2">
                          <span className="rounded px-1.5 py-0.5 text-[10px] font-semibold bg-slate-100 dark:bg-slate-800">
                            {inv.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Message History */}
            <div>
              <h5 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                Recent WhatsApp Statements & Notifications
              </h5>
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {custDetail.messages.length === 0 ? (
                  <p className="text-xs text-slate-400">No WhatsApp messages sent to this customer yet.</p>
                ) : (
                  custDetail.messages.map((m: any) => (
                    <div key={m.id} className="rounded-lg border border-slate-200 p-2.5 dark:border-slate-800 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-blue-600 dark:text-blue-400">{m.message_type}</span>
                        <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold">
                          {m.status}
                        </span>
                      </div>
                      <p className="mt-1 text-slate-600 dark:text-slate-300 whitespace-pre-line text-[11px]">
                        {m.content_preview}
                      </p>
                      <span className="mt-1 block text-[10px] text-slate-400">
                        {new Date(m.created_at).toLocaleString('en-IN')}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Add Customer Modal */}
      <Modal
        isOpen={isAddOpen}
        onClose={() => setIsAddOpen(false)}
        title="Add New Customer"
        subtitle="Manually create a business party"
        maxWidth="lg"
      >
        <form onSubmit={handleCreateCustomer} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Customer / Ledger Code *
            </label>
            <input
              type="text"
              required
              value={newCust.customer_code}
              onChange={(e) => setNewCust({ ...newCust, customer_code: e.target.value })}
              placeholder="e.g. CUST_1001"
              className="mt-1 w-full rounded-md border border-slate-300 p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Party / Business Name *
            </label>
            <input
              type="text"
              required
              value={newCust.customer_name}
              onChange={(e) => setNewCust({ ...newCust, customer_name: e.target.value })}
              placeholder="e.g. Hyderabad Steel Traders"
              className="mt-1 w-full rounded-md border border-slate-300 p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Mobile Number (10 digits) *
            </label>
            <input
              type="text"
              required
              value={newCust.mobile}
              onChange={(e) => setNewCust({ ...newCust, mobile: e.target.value })}
              placeholder="e.g. 9876543210"
              className="mt-1 w-full rounded-md border border-slate-300 p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Address
            </label>
            <input
              type="text"
              value={newCust.address}
              onChange={(e) => setNewCust({ ...newCust, address: e.target.value })}
              placeholder="City, Area, Hyderabad"
              className="mt-1 w-full rounded-md border border-slate-300 p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setIsAddOpen(false)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-700 dark:border-slate-700 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-blue-500"
            >
              Save Customer
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
