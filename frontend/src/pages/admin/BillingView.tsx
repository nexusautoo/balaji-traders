import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { BillingRecord, CampaignUsage } from '../../types';
import { Modal } from '../../components/Modal';
import { GrantCampaignModal } from '../../components/GrantCampaignModal';
import { CreditCard, Edit, Gift, Plus } from 'lucide-react';

interface BillingViewProps {
  triggerToast: (msg: string, type?: 'success' | 'error') => void;
}

export const BillingView: React.FC<BillingViewProps> = ({ triggerToast }) => {
  const [config, setConfig] = useState<any | null>(null);
  const [records, setRecords] = useState<BillingRecord[]>([]);
  const [usage, setUsage] = useState<CampaignUsage | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [editingRecord, setEditingRecord] = useState<BillingRecord | null>(null);
  const [paidAmt, setPaidAmt] = useState<string>('');
  const [payStatus, setPayStatus] = useState<string>('PAID');
  const [notes, setNotes] = useState<string>('');
  const [isGrantOpen, setIsGrantOpen] = useState(false);

  const fetchData = async () => {
    setIsLoading(true);
    try {
      const [cRes, bRes, uRes] = await Promise.all([
        api.getBillingConfig(),
        api.getBillingRecords(),
        api.getCampaignUsage(),
      ]);
      setConfig(cRes);
      setRecords(bRes);
      setUsage(uRes);
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleOpenEdit = (r: BillingRecord) => {
    setEditingRecord(r);
    setPaidAmt(String(r.paid_amount));
    setPayStatus(r.payment_status);
    setNotes(r.notes || '');
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRecord) return;
    try {
      await api.updateBillingRecord(editingRecord.id, {
        paid_amount: Number(paidAmt),
        payment_status: payStatus,
        notes: notes,
      });
      triggerToast('Billing record updated successfully!', 'success');
      setEditingRecord(null);
      fetchData();
    } catch (err: any) {
      triggerToast(err.message || 'Failed to update billing', 'error');
    }
  };

  return (
    <div className="space-y-6">
      {/* ── Campaign Quota Manager ── */}
      <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-5 shadow-xs dark:border-indigo-900/50 dark:bg-indigo-950/20">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="rounded-lg bg-indigo-100 p-2.5 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-400">
              <Gift className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Campaign Quota — {usage?.month ?? '…'}
              </h3>
              {usage && (
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  <strong className="text-slate-700 dark:text-slate-200">{usage.used}</strong> used
                  &nbsp;/&nbsp;
                  <strong className="text-slate-700 dark:text-slate-200">{usage.allowed}</strong> allowed
                  &nbsp;({usage.base_allowed ?? 2} base
                  {(usage.extra_granted ?? 0) > 0 && (
                    <span className="text-indigo-600 dark:text-indigo-400"> + {usage.extra_granted} granted</span>
                  )})
                  &nbsp;&bull;&nbsp;
                  <strong className={usage.remaining > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                    {usage.remaining} remaining
                  </strong>
                </p>
              )}
            </div>
          </div>

          <button
            onClick={() => setIsGrantOpen(true)}
            className="flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-500 transition"
          >
            <Plus className="h-4 w-4" />
            Grant Extra Campaign Slot
          </button>
        </div>

        {/* Show existing grants for this month */}
        {usage?.grants && usage.grants.length > 0 && (
          <div className="mt-4 border-t border-indigo-200 dark:border-indigo-900/50 pt-3 space-y-1.5">
            <p className="text-[10px] font-bold uppercase tracking-widest text-indigo-600 dark:text-indigo-400 mb-2">
              Grants This Month
            </p>
            {usage.grants.map((g) => (
              <div key={g.id} className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
                <span className="font-semibold text-indigo-700 dark:text-indigo-300">
                  +{g.extra} slot(s) {g.amount_charged > 0 ? `(₹${g.amount_charged.toLocaleString('en-IN')})` : '(Complimentary)'}
                </span>
                <span className="text-slate-500 dark:text-slate-400 flex-1 text-center truncate px-2">{g.notes}</span>
                <span className="text-slate-400">{new Date(g.created_at).toLocaleDateString('en-IN')}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ── Commercial Terms Summary ── */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2 mb-4 border-b border-slate-100 pb-3 dark:border-slate-800">
          <CreditCard className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Commercial SaaS Agreement (Balaji Traders &bull; Nexus Solutions)
          </h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40">
            <span className="text-slate-500 block uppercase text-[10px] font-bold">Setup Fee</span>
            <span className="text-base font-bold text-slate-900 dark:text-white mt-1 block">
              ₹{config?.setup_fee?.toLocaleString('en-IN') ?? '30,000'}
            </span>
            <span className="text-[11px] text-slate-400">One-time development & deployment</span>
          </div>

          <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40">
            <span className="text-slate-500 block uppercase text-[10px] font-bold">Monthly Subscription</span>
            <span className="text-base font-bold text-slate-900 dark:text-white mt-1 block">
              ₹{config?.monthly_fee?.toLocaleString('en-IN') ?? '6,000'} / mo
            </span>
            <span className="text-[11px] text-slate-400">Hosting, WhatsApp automation & support</span>
          </div>

          <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40">
            <span className="text-slate-500 block uppercase text-[10px] font-bold">On-Site Support</span>
            <span className="text-base font-bold text-slate-900 dark:text-white mt-1 block">
              ₹{config?.monthly_onsite_support_amount?.toLocaleString('en-IN') ?? '3,000'} / mo
            </span>
            <span className="text-[11px] text-slate-400">2 included visits @ ₹1,500/visit</span>
          </div>

          <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40">
            <span className="text-slate-500 block uppercase text-[10px] font-bold">Included Scope</span>
            <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 mt-1 block">
              4 Weekly Statements + 2 Promos
            </span>
            <span className="text-[11px] text-slate-400">Festival greetings included</span>
          </div>
        </div>
      </div>

      {/* ── Monthly Billing Tracker ── */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-4">
          Monthly Invoices & Payment Status
        </h4>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
              <tr>
                <th className="px-4 py-3 font-semibold">Cycle (Month)</th>
                <th className="px-4 py-3 font-semibold">Setup Fee</th>
                <th className="px-4 py-3 font-semibold">Subscription</th>
                <th className="px-4 py-3 font-semibold">On-site Support</th>
                <th className="px-4 py-3 font-semibold">Extra Campaigns</th>
                <th className="px-4 py-3 font-semibold">Total Amount</th>
                <th className="px-4 py-3 font-semibold">Paid Amount</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
              {isLoading ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-400">
                    Loading billing records...
                  </td>
                </tr>
              ) : (
                records.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-bold text-slate-900 dark:text-white">
                      {r.billing_cycle_month}
                    </td>
                    <td className="px-4 py-3">₹{Number(r.setup_fee).toLocaleString('en-IN')}</td>
                    <td className="px-4 py-3">₹{Number(r.monthly_subscription).toLocaleString('en-IN')}</td>
                    <td className="px-4 py-3">
                      ₹{Number(r.onsite_visit_charges).toLocaleString('en-IN')} ({r.onsite_visits_count} visits)
                    </td>
                    <td className="px-4 py-3">
                      ₹{Number(r.additional_campaign_charges || 0).toLocaleString('en-IN')} ({r.additional_campaigns_count || 0})
                    </td>
                    <td className="px-4 py-3 font-bold text-slate-900 dark:text-white">
                      ₹{Number(r.total_amount).toLocaleString('en-IN')}
                    </td>
                    <td className="px-4 py-3 font-semibold text-emerald-600">
                      ₹{Number(r.paid_amount).toLocaleString('en-IN')}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          r.payment_status === 'PAID'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                            : r.payment_status === 'PARTIALLY_PAID'
                            ? 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                        }`}
                      >
                        {r.payment_status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => handleOpenEdit(r)}
                        className="inline-flex items-center gap-1 rounded bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                      >
                        <Edit className="h-3 w-3" />
                        <span>Record Payment</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── Grant Extra Campaign Modal ── */}
      <GrantCampaignModal
        isOpen={isGrantOpen}
        onClose={() => setIsGrantOpen(false)}
        onSuccess={fetchData}
        triggerToast={triggerToast}
      />

      {/* ── Edit Billing Modal ── */}
      <Modal
        isOpen={editingRecord !== null}
        onClose={() => setEditingRecord(null)}
        title="Record Payment / Adjust Billing"
        subtitle={editingRecord ? `Billing Month: ${editingRecord.billing_cycle_month}` : ''}
        maxWidth="md"
      >
        <form onSubmit={handleUpdate} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Total Invoice Amount
            </label>
            <div className="mt-1 text-base font-bold text-slate-900 dark:text-white">
              ₹{Number(editingRecord?.total_amount ?? 0).toLocaleString('en-IN')}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Paid Amount (₹) *
            </label>
            <input
              type="number"
              required
              value={paidAmt}
              onChange={(e) => setPaidAmt(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Payment Status *
            </label>
            <select
              value={payStatus}
              onChange={(e) => setPayStatus(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            >
              <option value="UNPAID">UNPAID</option>
              <option value="PARTIALLY_PAID">PARTIALLY_PAID</option>
              <option value="PAID">PAID</option>
              <option value="WAIVED">WAIVED</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Payment Notes / Reference
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Bank Transfer Ref / Cheque No."
              className="mt-1 w-full rounded-md border border-slate-300 p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setEditingRecord(null)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-700 dark:border-slate-700 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-blue-500"
            >
              Update Payment
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
