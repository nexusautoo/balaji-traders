import React, { useState } from 'react';
import { Modal } from './Modal';
import { api } from '../services/api';
import { AlertTriangle } from 'lucide-react';

interface GrantCampaignModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  triggerToast: (msg: string, type?: 'success' | 'error') => void;
}

export const GrantCampaignModal: React.FC<GrantCampaignModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  triggerToast,
}) => {
  const [grantExtra, setGrantExtra] = useState('1');
  const [grantAmount, setGrantAmount] = useState('');
  const [grantNotes, setGrantNotes] = useState('');
  const [isGranting, setIsGranting] = useState(false);

  const handleGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsGranting(true);
    try {
      const res = await api.grantExtraCampaigns({
        extra_campaigns: Number(grantExtra),
        amount_charged: Number(grantAmount) || 0,
        notes: grantNotes,
      });
      triggerToast(res.message || `Granted ${grantExtra} extra campaign slot(s)!`, 'success');
      setGrantExtra('1');
      setGrantAmount('');
      setGrantNotes('');
      onClose();
      onSuccess();
    } catch (err: any) {
      triggerToast(err.message || 'Failed to grant campaigns', 'error');
    } finally {
      setIsGranting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Grant Extra Campaign Slot(s)"
      subtitle="Client has paid — unlock additional promotional campaign(s) for this month"
      maxWidth="md"
    >
      <form onSubmit={handleGrant} className="space-y-4">
        <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-xs text-amber-800 dark:bg-amber-950/40 dark:border-amber-800/50 dark:text-amber-300 flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>
            Only grant extra slots after confirming payment from Mukesh Kanodia (Balaji Traders). This unlocks quota immediately and records the charge in monthly billing.
          </span>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
            Number of Extra Campaign Slots *
          </label>
          <input
            type="number"
            required
            min="1"
            max="50"
            value={grantExtra}
            onChange={(e) => setGrantExtra(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
          <span className="text-[11px] text-slate-400 mt-0.5 block">
            Each extra campaign slot gives 1 additional promotional broadcast this month.
          </span>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
            Amount Charged (₹)
          </label>
          <input
            type="number"
            min="0"
            value={grantAmount}
            onChange={(e) => setGrantAmount(e.target.value)}
            placeholder="e.g. 2000 (leave 0 if complimentary)"
            className="mt-1 w-full rounded-md border border-slate-300 p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
            Payment Reference / Notes *
          </label>
          <textarea
            required
            rows={2}
            value={grantNotes}
            onChange={(e) => setGrantNotes(e.target.value)}
            placeholder="e.g. Paid ₹2000 via UPI on 29 Nov 2026 — Ref: UPI123456789"
            className="mt-1 w-full rounded-md border border-slate-300 p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
        </div>

        <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-700 dark:border-slate-700 dark:text-slate-300"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isGranting}
            className="rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-indigo-500 disabled:opacity-50"
          >
            {isGranting ? 'Granting...' : `Grant ${grantExtra} Slot(s)`}
          </button>
        </div>
      </form>
    </Modal>
  );
};
