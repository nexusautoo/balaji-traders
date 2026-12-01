import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { MessageTemplate } from '../../types';
import { Sliders, CheckCircle2, ShieldCheck, Eye } from 'lucide-react';

export const TemplatesView: React.FC = () => {
  const [templates, setTemplates] = useState<MessageTemplate[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const fetchTemplates = async () => {
    setIsLoading(true);
    try {
      const res = await api.getTemplates();
      setTemplates(res);
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchTemplates();
  }, []);

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Sliders className="h-4 w-4 text-blue-600" />
          Meta WhatsApp Approved Business Templates
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Standardized message templates registered with Meta WhatsApp Business Account for Balaji Traders.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {templates.map((t) => (
          <div
            key={t.id}
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs flex flex-col justify-between dark:border-slate-800 dark:bg-slate-900"
          >
            <div>
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-bold text-blue-600 dark:text-blue-400">
                  {t.template_name}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 border border-emerald-200 dark:bg-emerald-950 dark:border-emerald-800 dark:text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" />
                  {t.approval_status}
                </span>
              </div>

              <div className="mt-2 flex items-center gap-2 text-[10px] text-slate-500 font-medium">
                <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5">
                  Category: {t.category}
                </span>
                <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5">
                  Lang: {t.language}
                </span>
              </div>

              {t.header_text && (
                <div className="mt-3 text-xs font-semibold text-slate-800 dark:text-slate-200 border-b border-slate-100 dark:border-slate-800 pb-1">
                  Header: {t.header_text}
                </div>
              )}

              {/* Simulated WhatsApp Chat Bubble */}
              <div className="mt-3 rounded-lg bg-emerald-50/50 p-3 text-xs leading-relaxed text-slate-700 dark:bg-slate-800/80 dark:text-slate-200 font-sans border border-emerald-100/80 dark:border-slate-700 whitespace-pre-line shadow-xs">
                {t.body_text}
              </div>

              {t.footer_text && (
                <div className="mt-2 text-[10px] text-slate-400">
                  Footer: {t.footer_text}
                </div>
              )}
            </div>

            <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
              <span>Meta ID: {t.meta_template_id || 'Registered'}</span>
              <span className="font-semibold text-slate-600 dark:text-slate-300">
                {t.variables.length} Dynamic Field(s)
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
