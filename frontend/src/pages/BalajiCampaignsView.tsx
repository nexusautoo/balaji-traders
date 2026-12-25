import React, { useState } from 'react';
import { BatchDashboard } from './BatchDashboard';
import { CampaignHistoryView } from './CampaignHistoryView';
import { LayoutGrid, History } from 'lucide-react';

interface BalajiCampaignsViewProps {
  onViewCampaignProgress: (campaignId: number) => void;
  triggerToast: (msg: string, type?: 'success' | 'error') => void;
}

export const BalajiCampaignsView: React.FC<BalajiCampaignsViewProps> = ({
  onViewCampaignProgress,
  triggerToast,
}) => {
  const [subTab, setSubTab] = useState<'batches' | 'history'>('batches');

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
            Monday &ndash; Saturday Campaign Status
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Track weekly delivery progress across Monday to Saturday batches or inspect individual campaigns.
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setSubTab('batches')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              subTab === 'batches'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            <span>Monday &ndash; Saturday Cards</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('history')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              subTab === 'history'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            <span>All Campaigns List</span>
          </button>
        </div>
      </div>

      {subTab === 'batches' ? (
        <BatchDashboard
          onSelectDayForCompose={() => {}}
          onViewCampaignProgress={onViewCampaignProgress}
          triggerToast={triggerToast}
        />
      ) : (
        <CampaignHistoryView onViewCampaignProgress={onViewCampaignProgress} />
      )}
    </div>
  );
};
