import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { Campaign, CampaignUsage, MessageTemplate } from '../../types';
import { Modal } from '../../components/Modal';
import { Plus, Sparkles, Play, PhoneCall } from 'lucide-react';

interface OwnerCampaignsViewProps {
  triggerToast: (msg: string, type?: 'success' | 'error') => void;
}

export const OwnerCampaignsView: React.FC<OwnerCampaignsViewProps> = ({ triggerToast }) => {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [usage, setUsage] = useState<CampaignUsage | null>(null);
  const [templates, setTemplates] = useState<MessageTemplate[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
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

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createCampaign({
        name: formData.name,
        description: formData.description,
        template_id: Number(formData.template_id),
        audience_type: formData.audience_type,
      });
      triggerToast('Promotional campaign created! Click Dispatch Now to broadcast.', 'success');
      setIsModalOpen(false);
      setFormData({ name: '', description: '', template_id: templates[0]?.id || 0, audience_type: 'ALL' });
      fetchData();
    } catch (err: any) {
      triggerToast(err.message || 'Creation failed', 'error');
    }
  };

  const handleDispatch = async (c: Campaign) => {
    if (!window.confirm(`Send promotional campaign "${c.name}" to ${c.target_count} opted-in customer(s) via WhatsApp now?`)) return;
    setDispatchingId(c.id);
    try {
      const res = await api.dispatchCampaign(c.id);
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
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-purple-600" />
            Promotional Broadcast Campaigns
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-2">
            <span>
              Monthly Allowance: <strong>{usage?.remaining ?? 2} campaign(s) remaining</strong> out of {usage?.allowed ?? 2} for {usage?.month}
            </span>
            {(usage?.extra_granted ?? 0) > 0 && (
              <span className="inline-flex items-center rounded-full bg-indigo-100 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                +{usage?.extra_granted} Extra Slot Unlocked by Nexus Solutions
              </span>
            )}
          </p>
        </div>

        <button
          onClick={() => setIsModalOpen(true)}
          disabled={usage?.remaining === 0}
          className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-500 transition disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Plus className="h-4 w-4" />
          <span>Launch Promotional Offer</span>
        </button>
      </div>

      {/* Quota Exhausted Call-to-Action */}
      {usage && usage.remaining === 0 && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/80 p-4 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
          <PhoneCall className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
          <div>
            <div className="font-bold">Monthly campaign limit exhausted ({usage.used}/{usage.allowed} used)</div>
            <p className="mt-0.5 text-amber-800 dark:text-amber-300">
              Need an additional promotional broadcast this month? Please contact Nexus Solutions and complete payment for an extra campaign slot — access will be unlocked immediately in your portal.
            </p>
          </div>
        </div>
      )}

      {/* Campaigns Table */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden dark:border-slate-800 dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
              <tr>
                <th className="px-4 py-3 font-semibold">Campaign Name</th>
                <th className="px-4 py-3 font-semibold">Target Audience</th>
                <th className="px-4 py-3 font-semibold">Recipients</th>
                <th className="px-4 py-3 font-semibold">Delivered</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Date</th>
                <th className="px-4 py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    Loading campaigns...
                  </td>
                </tr>
              ) : campaigns.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    No promotional campaigns created yet.
                  </td>
                </tr>
              ) : (
                campaigns.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-bold text-slate-900 dark:text-white">
                      {c.name}
                    </td>
                    <td className="px-4 py-3">{c.audience_type}</td>
                    <td className="px-4 py-3 font-semibold">{c.target_count}</td>
                    <td className="px-4 py-3 font-semibold text-emerald-600">{c.delivered_count}</td>
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700 border border-blue-200 dark:bg-blue-950 dark:border-blue-900 dark:text-blue-300">
                        {c.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-400">
                      {new Date(c.created_at).toLocaleDateString('en-IN')}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {c.status === 'APPROVED' && (
                        <button
                          onClick={() => handleDispatch(c)}
                          disabled={dispatchingId === c.id}
                          className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                        >
                          <Play className="h-3 w-3" />
                          <span>{dispatchingId === c.id ? 'Sending...' : 'Dispatch Now'}</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="Create Promotional Broadcast"
        subtitle="Broadcast trade offers or wholesale discounts to clients"
        maxWidth="md"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Campaign Title *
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
              Message Template *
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
              Audience Filter *
            </label>
            <select
              value={formData.audience_type}
              onChange={(e) => setFormData({ ...formData, audience_type: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            >
              <option value="ALL">All Eligible Parties</option>
              <option value="OUTSTANDING_ONLY">Parties with Outstanding Balances</option>
              <option value="ZERO_BALANCE_ONLY">Zero-Balance Parties Only</option>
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
              className="rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-emerald-500"
            >
              Create Campaign
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
