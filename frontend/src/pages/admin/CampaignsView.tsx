import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { Campaign, CampaignUsage, MessageTemplate } from '../../types';
import { Modal } from '../../components/Modal';
import { GrantCampaignModal } from '../../components/GrantCampaignModal';
import {
  Send, Plus, CheckCircle, Clock, Check, Play,
  AlertTriangle, Users, Layers, Gift
} from 'lucide-react';

interface CampaignsViewProps {
  triggerToast: (msg: string, type?: 'success' | 'error') => void;
}

export const CampaignsView: React.FC<CampaignsViewProps> = ({ triggerToast }) => {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [usage, setUsage] = useState<CampaignUsage | null>(null);
  const [templates, setTemplates] = useState<MessageTemplate[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isGrantOpen, setIsGrantOpen] = useState(false);
  const [dispatchingId, setDispatchingId] = useState<number | null>(null);

  const [formData, setFormData] = useState({
    name: '',
    description: '',
    template_id: 0,
    audience_type: 'ALL',
  });

  const fetchData = async () => {
    setIsLoading(true);
    try {
      const [cRes, uRes, tRes] = await Promise.all([
        api.getCampaigns(),
        api.getCampaignUsage(),
        api.getTemplates(),
      ]);
      const promoTemplates = tRes.filter(
        (t: MessageTemplate) => t.template_name !== 'balaji_weekly_statement' && t.template_name !== 'balaji_festival_greeting'
      );
      const selectableTemplates = promoTemplates.length > 0 ? promoTemplates : tRes;
      const defaultPromo =
        selectableTemplates.find((t: MessageTemplate) => t.template_name === 'balaji_promotional_offer') ||
        selectableTemplates[0];
      setCampaigns(cRes);
      setUsage(uRes);
      setTemplates(selectableTemplates);
      if (defaultPromo && formData.template_id === 0) {
        setFormData((prev) => ({ ...prev, template_id: defaultPromo.id }));
      }
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleCreateCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createCampaign({
        name: formData.name,
        description: formData.description,
        template_id: Number(formData.template_id),
        audience_type: formData.audience_type,
      });
      triggerToast('Campaign created successfully!', 'success');
      setIsModalOpen(false);
      setFormData({ name: '', description: '', template_id: templates[0]?.id || 0, audience_type: 'ALL' });
      fetchData();
    } catch (err: any) {
      triggerToast(err.message || 'Failed to create campaign', 'error');
    }
  };

  const handleApprove = async (id: number) => {
    try {
      await api.approveCampaign(id);
      triggerToast('Campaign approved for dispatch', 'success');
      fetchData();
    } catch (err: any) {
      triggerToast(err.message || 'Approval failed', 'error');
    }
  };

  const handleDispatch = async (id: number) => {
    if (!window.confirm('Dispatch this promotional campaign to all selected recipients now?')) return;
    setDispatchingId(id);
    try {
      const res = await api.dispatchCampaign(id);
      triggerToast(`Campaign dispatched! ${res.sent_count} messages sent successfully.`, 'success');
      fetchData();
    } catch (err: any) {
      triggerToast(err.message || 'Dispatch failed', 'error');
    } finally {
      setDispatchingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Monthly Quota Highlight */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-3">
          <div className="rounded-lg bg-indigo-50 p-2.5 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-400">
            <Layers className="h-6 w-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-slate-900 dark:text-white">
                Monthly Commercial Campaign Allowance:
              </span>
              <span className="inline-flex items-center rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs font-bold text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300">
                {usage?.used ?? 0} / {usage?.allowed ?? 2} Used
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {usage?.base_allowed ?? 2} base included{(usage?.extra_granted ?? 0) > 0 ? ` + ${usage?.extra_granted} extra granted` : ''}. {usage?.remaining ?? 2} campaign(s) available for {usage?.month}.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setIsGrantOpen(true)}
            className="flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300 transition"
          >
            <Gift className="h-4 w-4" />
            <span>Grant Extra Slot</span>
          </button>
          <button
            onClick={() => setIsModalOpen(true)}
            className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-blue-500 transition"
          >
            <Plus className="h-4 w-4" />
            <span>New Promotional Campaign</span>
          </button>
        </div>
      </div>

      {/* Campaigns Table */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden dark:border-slate-800 dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
              <tr>
                <th className="px-4 py-3 font-semibold">Campaign Name</th>
                <th className="px-4 py-3 font-semibold">Template</th>
                <th className="px-4 py-3 font-semibold">Audience</th>
                <th className="px-4 py-3 font-semibold">Target Size</th>
                <th className="px-4 py-3 font-semibold">Delivered</th>
                <th className="px-4 py-3 font-semibold">Failed</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
              {isLoading ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400">
                    Loading campaigns...
                  </td>
                </tr>
              ) : campaigns.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400">
                    No promotional campaigns created yet. Click 'New Promotional Campaign' to create one.
                  </td>
                </tr>
              ) : (
                campaigns.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40 transition">
                    <td className="px-4 py-3 font-bold text-slate-900 dark:text-white">
                      {c.name}
                      {c.description && (
                        <span className="block text-[11px] font-normal text-slate-400">{c.description}</span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono">{c.template_name}</td>
                    <td className="px-4 py-3">
                      <span className="rounded bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-semibold">
                        {c.audience_type}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-semibold">{c.target_count}</td>
                    <td className="px-4 py-3 text-emerald-600 font-semibold">{c.delivered_count}</td>
                    <td className="px-4 py-3 text-rose-600 font-semibold">{c.failed_count}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          c.status === 'COMPLETED'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                            : c.status === 'APPROVED'
                            ? 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300'
                            : c.status === 'PENDING_APPROVAL'
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                            : 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {c.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-2">
                        {c.status === 'PENDING_APPROVAL' && (
                          <button
                            onClick={() => handleApprove(c.id)}
                            className="rounded bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950 dark:text-indigo-300"
                          >
                            Approve
                          </button>
                        )}
                        {(c.status === 'APPROVED' || c.status === 'DRAFT') && (
                          <button
                            onClick={() => handleDispatch(c.id)}
                            disabled={dispatchingId === c.id}
                            className="flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                          >
                            <Play className="h-3 w-3" />
                            <span>{dispatchingId === c.id ? 'Sending...' : 'Dispatch'}</span>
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

      {/* New Campaign Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="Create Promotional Campaign"
        subtitle="Compose and schedule a promotional WhatsApp broadcast"
        maxWidth="lg"
      >
        <form onSubmit={handleCreateCampaign} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Campaign Name *
            </label>
            <input
              type="text"
              required
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              placeholder="e.g. Hyderabad Bulk Booking Special Discount"
              className="mt-1 w-full rounded-md border border-slate-300 p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Description / Notes
            </label>
            <textarea
              rows={2}
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              placeholder="Internal campaign objective..."
              className="mt-1 w-full rounded-md border border-slate-300 p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              WhatsApp Approved Template *
            </label>
            <select
              value={formData.template_id}
              onChange={(e) => setFormData({ ...formData, template_id: Number(e.target.value) })}
              className="mt-1 w-full rounded-md border border-slate-300 p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            >
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.template_name} ({t.category})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Target Audience *
            </label>
            <select
              value={formData.audience_type}
              onChange={(e) => setFormData({ ...formData, audience_type: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            >
              <option value="ALL">All Eligible Active Parties (with opt-in)</option>
              <option value="OUTSTANDING_ONLY">Only Parties with Outstanding Balances</option>
              <option value="ZERO_BALANCE_ONLY">Zero-Balance Parties (Clean accounts)</option>
            </select>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-700 dark:border-slate-700 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-blue-500"
            >
              Save Campaign
            </button>
          </div>
        </form>
      </Modal>
      {/* Grant Extra Slot Modal */}
      <GrantCampaignModal
        isOpen={isGrantOpen}
        onClose={() => setIsGrantOpen(false)}
        onSuccess={fetchData}
        triggerToast={triggerToast}
      />
    </div>
  );
};
