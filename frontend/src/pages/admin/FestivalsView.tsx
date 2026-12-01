import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { FestivalGreeting, MessageTemplate } from '../../types';
import { Modal } from '../../components/Modal';
import { Sparkles, Plus, Calendar, Clock, Play, CheckCircle2 } from 'lucide-react';

interface FestivalsViewProps {
  triggerToast: (msg: string, type?: 'success' | 'error') => void;
}

export const FestivalsView: React.FC<FestivalsViewProps> = ({ triggerToast }) => {
  const [festivals, setFestivals] = useState<FestivalGreeting[]>([]);
  const [templates, setTemplates] = useState<MessageTemplate[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [dispatchingId, setDispatchingId] = useState<number | null>(null);

  const [formData, setFormData] = useState({
    name: '',
    description: '',
    festival_date: new Date().toISOString().split('T')[0],
    scheduled_time: '09:00',
    template_id: 0,
    audience_type: 'ALL',
  });

  const fetchData = async () => {
    setIsLoading(true);
    try {
      const [fRes, tRes] = await Promise.all([
        api.getFestivals(),
        api.getTemplates(),
      ]);
      setFestivals(fRes);
      setTemplates(tRes);
      const festTmpl = tRes.find((t) => t.template_name === 'balaji_festival_greeting') || tRes[0];
      if (festTmpl && formData.template_id === 0) {
        setFormData((prev) => ({ ...prev, template_id: festTmpl.id }));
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
      await api.createFestival({
        name: formData.name,
        description: formData.description,
        festival_date: new Date(formData.festival_date).toISOString(),
        scheduled_time: formData.scheduled_time,
        template_id: Number(formData.template_id),
        audience_type: formData.audience_type,
      });
      triggerToast('Festival greeting scheduled!', 'success');
      setIsModalOpen(false);
      setFormData({
        name: '',
        description: '',
        festival_date: new Date().toISOString().split('T')[0],
        scheduled_time: '09:00',
        template_id: templates[0]?.id || 0,
        audience_type: 'ALL',
      });
      fetchData();
    } catch (err: any) {
      triggerToast(err.message || 'Failed to schedule greeting', 'error');
    }
  };

  const handleDispatch = async (id: number) => {
    if (!window.confirm('Dispatch festival greeting to all active customers now?')) return;
    setDispatchingId(id);
    try {
      const res = await api.dispatchFestival(id);
      triggerToast(`Festival greetings dispatched! ${res.sent_count} messages sent.`, 'success');
      fetchData();
    } catch (err: any) {
      triggerToast(err.message || 'Dispatch failed', 'error');
    } finally {
      setDispatchingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-amber-500" />
            Automated Festival & Occasion Greetings
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Send auspicious wishes (Diwali, Sankranti, Ugadi, New Year) to your clients on behalf of Mukesh Kanodia & Balaji Traders.
          </p>
        </div>

        <button
          onClick={() => setIsModalOpen(true)}
          className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-blue-500 transition"
        >
          <Plus className="h-4 w-4" />
          <span>Schedule Festival</span>
        </button>
      </div>

      {/* Greetings Table */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden dark:border-slate-800 dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
              <tr>
                <th className="px-4 py-3 font-semibold">Occasion / Festival</th>
                <th className="px-4 py-3 font-semibold">Scheduled Date</th>
                <th className="px-4 py-3 font-semibold">Time (IST)</th>
                <th className="px-4 py-3 font-semibold">Template</th>
                <th className="px-4 py-3 font-semibold">Sent Count</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    Loading festival greetings...
                  </td>
                </tr>
              ) : festivals.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    No festival greetings scheduled yet.
                  </td>
                </tr>
              ) : (
                festivals.map((f) => (
                  <tr key={f.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40 transition">
                    <td className="px-4 py-3 font-bold text-slate-900 dark:text-white">
                      {f.name}
                      {f.description && (
                        <span className="block text-[11px] font-normal text-slate-400">{f.description}</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-500">
                      {new Date(f.festival_date).toLocaleDateString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </td>
                    <td className="px-4 py-3 font-mono">{f.scheduled_time}</td>
                    <td className="px-4 py-3 font-mono">{f.template_name || 'balaji_festival_greeting'}</td>
                    <td className="px-4 py-3 font-semibold text-emerald-600">{f.sent_count}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          f.status === 'COMPLETED'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                            : 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300'
                        }`}
                      >
                        {f.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {f.status !== 'COMPLETED' && (
                        <button
                          onClick={() => handleDispatch(f.id)}
                          disabled={dispatchingId === f.id}
                          className="flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 ml-auto"
                        >
                          <Play className="h-3 w-3" />
                          <span>{dispatchingId === f.id ? 'Sending...' : 'Send Now'}</span>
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

      {/* Schedule Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="Schedule Festival Greeting"
        subtitle="Automate greetings dispatch for upcoming celebrations"
        maxWidth="lg"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Occasion Name *
            </label>
            <input
              type="text"
              required
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              placeholder="e.g. Diwali, Sankranti, Ugadi, New Year"
              className="mt-1 w-full rounded-md border border-slate-300 p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Date *
              </label>
              <input
                type="date"
                required
                value={formData.festival_date}
                onChange={(e) => setFormData({ ...formData, festival_date: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Time (IST) *
              </label>
              <input
                type="time"
                required
                value={formData.scheduled_time}
                onChange={(e) => setFormData({ ...formData, scheduled_time: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Template *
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
              Schedule Greeting
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
