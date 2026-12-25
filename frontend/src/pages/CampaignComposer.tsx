import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../services/api';
import {
  BatchDay,
  CampaignPreviewResponse,
  CampaignReadiness,
  CampaignRecipientPreviewItem,
  CustomerCategory,
  MediaUploadResponse,
  MessageTemplate,
} from '../types';
import { Modal } from '../components/Modal';
import { AuthImage } from '../components/AuthImage';
import {
  Send,
  Image as ImageIcon,
  X,
  CheckCircle2,
  Users,
  Search,
  Eye,
  ArrowLeft,
  ShieldAlert,
  XCircle,
  CopyCheck,
  Loader2,
  Tags,
  Sparkles,
  FileText,
} from 'lucide-react';

const DAYS: BatchDay[] = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `cmp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function extractBodyPlaceholders(bodyText: string): number[] {
  const matches = Array.from((bodyText || '').matchAll(/\{\{(\d+)\}\}/g));
  const set = new Set<number>();
  for (const m of matches) {
    const num = Number(m[1]);
    if (num > 0) set.add(num);
  }
  return Array.from(set).sort((a, b) => a - b);
}

interface CampaignComposerProps {
  selectedDay: BatchDay;
  onChangeDay: (day: BatchDay) => void;
  initialTargetingMode?: 'CATEGORY' | 'ALL_OPTED_IN' | 'BATCH';
  initialCategoryId?: number | null;
  onBackToDashboard: () => void;
  onCampaignStarted: (campaignId: number) => void;
  triggerToast: (msg: string, type?: 'success' | 'error') => void;
}

export const CampaignComposer: React.FC<CampaignComposerProps> = ({
  selectedDay,
  onChangeDay,
  initialTargetingMode = 'CATEGORY',
  initialCategoryId = null,
  onBackToDashboard,
  onCampaignStarted,
  triggerToast,
}) => {
  const [targetingMode, setTargetingMode] = useState<'CATEGORY' | 'ALL_OPTED_IN' | 'BATCH'>(initialTargetingMode);
  const [categories, setCategories] = useState<CustomerCategory[]>([]);
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<number[]>(
    initialCategoryId ? [initialCategoryId] : []
  );

  const [campaignName, setCampaignName] = useState('');
  const [messageText, setMessageText] = useState('');
  const [uploadedMedia, setUploadedMedia] = useState<MediaUploadResponse | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  const [templates, setTemplates] = useState<MessageTemplate[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<number | 'AUTO'>('AUTO');
  const [explicitParams, setExplicitParams] = useState<string[]>([]);
  const [customParamsMode, setCustomParamsMode] = useState(false);

  const [preview, setPreview] = useState<CampaignPreviewResponse | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [selectedCustomerIds, setSelectedCustomerIds] = useState<number[]>([]);
  const [showOnlyBalajiAdded, setShowOnlyBalajiAdded] = useState(false);

  const [readiness, setReadiness] = useState<CampaignReadiness | null>(null);
  const [recipientSearch, setRecipientSearch] = useState('');
  const [recipientFilter, setRecipientFilter] = useState<'ALL' | 'VALID' | 'DUPLICATE' | 'INVALID'>('ALL');
  const [showAllRecipients, setShowAllRecipients] = useState(false);
  const [previewIdx, setPreviewIdx] = useState(0);

  const [isSending, setIsSending] = useState(false);
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => generateIdempotencyKey());

  useEffect(() => {
    void (async () => {
      try {
        const [catRes, tmplRes] = await Promise.all([
          api.getCategories(),
          api.getTemplates(),
        ]);
        const catList: CustomerCategory[] = catRes.categories || [];
        setCategories(catList);
        setTemplates(tmplRes || []);
        if (!initialCategoryId && selectedCategoryIds.length === 0 && catList.length > 0) {
          const firstNonEmpty = catList.find((c) => c.opted_in_count > 0) || catList[0];
          setSelectedCategoryIds([firstNonEmpty.id]);
        }
      } catch (err: any) {
        triggerToast(err?.message || 'Failed to load categories/templates', 'error');
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeTemplate: MessageTemplate | null = useMemo(() => {
    if (selectedTemplateId !== 'AUTO') {
      return templates.find((t) => t.id === selectedTemplateId) || null;
    }
    if (!readiness) return null;
    const autoName = uploadedMedia ? readiness.image_template_name : readiness.text_template_name;
    return templates.find((t) => t.template_name === autoName) || null;
  }, [selectedTemplateId, templates, readiness, uploadedMedia]);

  const templateBodyPlaceholders = useMemo(
    () => (activeTemplate ? extractBodyPlaceholders(activeTemplate.body_text) : [1, 2]),
    [activeTemplate]
  );
  const expectedBodyCount = templateBodyPlaceholders.length;
  const activeHeaderType = (activeTemplate?.header_type || (uploadedMedia ? 'IMAGE' : 'NONE')).toUpperCase();
  const useCustomParams = customParamsMode || expectedBodyCount > 2;
  const normalizedExplicitParams = useMemo(
    () =>
      Array.from({ length: expectedBodyCount }, (_, i) =>
        explicitParams[i] ?? (i === 0 ? '{{customer_name}}' : '')
      ),
    [expectedBodyCount, explicitParams]
  );

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const tName = selectedTemplateId !== 'AUTO' ? activeTemplate?.template_name : undefined;
    (async () => {
      try {
        const rRes = await api.getCampaignReadiness(!!uploadedMedia, controller.signal, tName);
        if (active) setReadiness(rRes);
      } catch {
        if (active) setReadiness(null);
      }
    })();
    return () => {
      active = false;
      controller.abort();
    };
  }, [uploadedMedia, selectedTemplateId, activeTemplate?.template_name]);

  const loadRecipientPreview = useCallback(async () => {
    if (targetingMode === 'CATEGORY' && selectedCategoryIds.length === 0) {
      setPreview({
        targeting_mode: 'CATEGORY',
        category_ids: [],
        category_names: [],
        total_matched: 0,
        eligible_count: 0,
        duplicate_count: 0,
        opted_out_count: 0,
        invalid_count: 0,
        recipients: [],
      });
      setSelectedCustomerIds([]);
      return;
    }

    setIsLoadingPreview(true);
    try {
      const res: CampaignPreviewResponse = await api.previewCampaignRecipients({
        targeting_mode: targetingMode,
        category_ids: targetingMode === 'CATEGORY' ? selectedCategoryIds : undefined,
        batch_day: targetingMode === 'BATCH' ? selectedDay : undefined,
      });
      setPreview(res);
      setSelectedCustomerIds(
        (res.recipients || []).filter((r) => r.is_eligible).map((r) => r.id)
      );
      setPreviewIdx(0);
    } catch (err: any) {
      triggerToast(err?.message || 'Failed to load audience preview', 'error');
    } finally {
      setIsLoadingPreview(false);
    }
  }, [targetingMode, selectedCategoryIds, selectedDay, triggerToast]);

  useEffect(() => {
    let active = true;
    const t = setTimeout(() => {
      if (active) void loadRecipientPreview();
    }, 0);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [loadRecipientPreview]);

  const handleImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    const file = e.target.files[0];
    setImageError(null);
    const ext = file.name.split('.').pop()?.toLowerCase();
    const validMime = ['image/jpeg', 'image/jpg', 'image/png'].includes((file.type || '').toLowerCase());
    if (!ext || !['jpg', 'jpeg', 'png'].includes(ext) || (file.type && !validMime)) {
      const msg = 'Only JPG, JPEG, and PNG images are supported.';
      setImageError(msg);
      triggerToast(msg, 'error');
      e.target.value = '';
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      const msg = `Image "${file.name}" exceeds Meta WhatsApp 5 MB limit.`;
      setImageError(msg);
      triggerToast(msg, 'error');
      e.target.value = '';
      return;
    }

    setIsUploading(true);
    const formData = new FormData();
    formData.append('file', file);
    try {
      const res = await api.uploadCampaignImage(formData);
      setUploadedMedia(res);
      setIdempotencyKey(generateIdempotencyKey());
      triggerToast(`Image "${res.filename}" attached.`, 'success');
    } catch (err: any) {
      const msg = err?.message || 'Failed to upload image';
      setImageError(msg);
      triggerToast(msg, 'error');
    } finally {
      setIsUploading(false);
      e.target.value = '';
    }
  };

  // Pre-send Meta 132000 validation check on client (mirrored strictly on backend!)
  const parameterValidationError = useMemo(() => {
    if (activeTemplate && activeHeaderType === 'IMAGE' && !uploadedMedia) {
      return `Template '${activeTemplate.template_name}' requires an IMAGE header attachment (Meta Error 132000 guard).`;
    }
    if (activeTemplate && activeHeaderType === 'NONE' && uploadedMedia && selectedTemplateId !== 'AUTO') {
      return `Template '${activeTemplate.template_name}' has NO image header (header_type=NONE). Remove the attached image or pick an image template.`;
    }
    if (useCustomParams) {
      if (normalizedExplicitParams.length !== expectedBodyCount || normalizedExplicitParams.some((p) => !p.trim())) {
        return `Fill all ${expectedBodyCount} template variable slot(s) before sending.`;
      }
    } else if (expectedBodyCount === 2 && !messageText.trim()) {
      return 'Enter your promotional message text for variable {{2}}.';
    }
    return null;
  }, [activeTemplate, activeHeaderType, uploadedMedia, selectedTemplateId, useCustomParams, expectedBodyCount, normalizedExplicitParams, messageText]);

  const selectedEligibleRecipients = useMemo(() => {
    const selSet = new Set(selectedCustomerIds);
    return (preview?.recipients || []).filter((r) => r.is_eligible && selSet.has(r.id));
  }, [preview, selectedCustomerIds]);

  const handlePrimarySendClick = () => {
    if (selectedEligibleRecipients.length === 0) {
      triggerToast('Select at least 1 eligible opted-in recipient before sending.', 'error');
      return;
    }
    if (parameterValidationError) {
      triggerToast(parameterValidationError, 'error');
      return;
    }
    if (!readiness || !readiness.can_send) {
      triggerToast(readiness?.blockers?.[0] || 'WhatsApp API configuration is not ready.', 'error');
      return;
    }
    setConfirmModalOpen(true);
  };

  const executeSend = async (confirmDuplicateWeek: boolean) => {
    if (isSending) return;
    setIsSending(true);
    try {
      const res = await api.sendManualCampaign({
        targeting_mode: targetingMode,
        category_ids: targetingMode === 'CATEGORY' ? selectedCategoryIds : undefined,
        batch_day: targetingMode === 'BATCH' ? selectedDay : undefined,
        selected_customer_ids: selectedCustomerIds,
        template_id: activeTemplate?.id,
        template_name: activeTemplate?.template_name,
        template_params: useCustomParams ? normalizedExplicitParams : undefined,
        campaign_name: campaignName.trim() || undefined,
        message_text: messageText.trim() || activeTemplate?.body_text || '',
        media_id: uploadedMedia?.media_id || null,
        confirm_duplicate_week: confirmDuplicateWeek,
        idempotency_key: idempotencyKey,
      });
      setConfirmModalOpen(false);
      triggerToast(`Campaign queued for ${res.target_count} eligible customer(s)!`, 'success');
      onCampaignStarted(res.id);
    } catch (err: any) {
      if (err?.status === 409 && err?.data?.detail?.requires_confirmation) {
        await executeSend(true);
        return;
      }
      triggerToast(err?.message || 'Failed to launch campaign', 'error');
    } finally {
      setIsSending(false);
    }
  };

  const filteredRecipients = (preview?.recipients || []).filter((r: CampaignRecipientPreviewItem) => {
    if (showOnlyBalajiAdded && !r.added_by_balaji) return false;
    if (recipientFilter === 'VALID' && !r.is_eligible) return false;
    if (recipientFilter === 'DUPLICATE' && r.validation_status !== 'DUPLICATE') return false;
    if (recipientFilter === 'INVALID' && (r.is_eligible || r.validation_status === 'DUPLICATE')) return false;
    if (recipientSearch.trim()) {
      const q = recipientSearch.trim().toLowerCase();
      return (
        r.customer_name.toLowerCase().includes(q) ||
        (r.business_name || '').toLowerCase().includes(q) ||
        r.mobile.toLowerCase().includes(q) ||
        r.normalized_phone.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const visibleRecipients = showAllRecipients ? filteredRecipients : filteredRecipients.slice(0, 20);
  const eligiblePool = (preview?.recipients || []).filter((r) => r.is_eligible);
  const safePreviewIdx = eligiblePool.length > 0 ? previewIdx % eligiblePool.length : 0;
  const previewCustomer = eligiblePool[safePreviewIdx] || null;
  const sampleName = previewCustomer?.customer_name || 'Customer Name';

  const renderedPreviewBody = useMemo(() => {
    const rawBody = activeTemplate?.body_text || 'Hello {{1}},\n\n{{2}}\n\nRegards,\nBALAJI TRADERS';
    let text = rawBody;
    if (useCustomParams) {
      normalizedExplicitParams.forEach((p, idx) => {
        const val = p.replace(/\{\{customer_name\}\}/g, sampleName).replace(/\{\{message_text\}\}/g, messageText.trim());
        text = text.replace(`{{${idx + 1}}}`, val || `{{${idx + 1}}}`);
      });
    } else {
      text = text.replace('{{1}}', sampleName);
      text = text.replace('{{2}}', messageText.trim().replace(/\s+/g, ' ') || '[Promotional Message]');
    }
    return text;
  }, [activeTemplate?.body_text, useCustomParams, normalizedExplicitParams, sampleName, messageText]);

  const audienceTitle =
    targetingMode === 'CATEGORY'
      ? (preview?.category_names?.join(', ') || 'Select Category')
      : targetingMode === 'ALL_OPTED_IN'
      ? 'All Opted-In Customers'
      : `${selectedDay} Batch`;

  return (
    <div className="space-y-6">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBackToDashboard}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Dashboard</span>
        </button>

        <div className="text-xs text-slate-500 dark:text-slate-400">
          Audience: <strong className="text-slate-900 dark:text-white">{audienceTitle}</strong>{' '}
          &bull; <strong className="text-emerald-600">{selectedEligibleRecipients.length}</strong> selected to send
        </div>
      </div>

      {/* Main Composer Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        {/* Left Column */}
        <div className="lg:col-span-3 space-y-5 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          {/* 1. TARGET AUDIENCE MODE (Category-First) */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-2">
              1. Target Audience (Category-First)
            </label>
            <div className="grid grid-cols-3 gap-2 mb-3">
              {(
                [
                  ['CATEGORY', 'Customer Category'],
                  ['ALL_OPTED_IN', 'All Opted-In'],
                  ['BATCH', 'Legacy Batch (Mon–Sat)'],
                ] as const
              ).map(([modeKey, label]) => (
                <button
                  key={modeKey}
                  type="button"
                  onClick={() => {
                    setTargetingMode(modeKey);
                    setIdempotencyKey(generateIdempotencyKey());
                  }}
                  className={`rounded-xl py-2 px-2.5 text-xs font-bold border transition ${
                    targetingMode === modeKey
                      ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {targetingMode === 'CATEGORY' && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 bg-slate-50/60 dark:bg-slate-800/40 space-y-2">
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span className="inline-flex items-center gap-1 font-semibold">
                    <Tags className="h-3.5 w-3.5 text-blue-600" />
                    Select one or more categories (contacts added by Balaji sync instantly):
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {categories.map((cat) => {
                    const active = selectedCategoryIds.includes(cat.id);
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => {
                          setSelectedCategoryIds((prev) =>
                            active ? prev.filter((id) => id !== cat.id) : [...prev, cat.id]
                          );
                          setIdempotencyKey(generateIdempotencyKey());
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold border transition ${
                          active
                            ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-blue-400 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-700'
                        }`}
                      >
                        <span>{cat.name}</span>
                        <span
                          className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                            active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500 dark:bg-slate-800'
                          }`}
                        >
                          {cat.opted_in_count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {targetingMode === 'BATCH' && (
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {DAYS.map((day) => {
                  const active = selectedDay === day;
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() => {
                        onChangeDay(day);
                        setIdempotencyKey(generateIdempotencyKey());
                      }}
                      className={`rounded-lg py-2 px-2 text-[11px] font-bold transition border ${
                        active
                          ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                      }`}
                    >
                      {day.slice(0, 3)}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* 2. TEMPLATE SELECTION & META 132000 GUARD */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-1.5">
                2. WhatsApp Template
              </label>
              <select
                value={selectedTemplateId === 'AUTO' ? 'AUTO' : String(selectedTemplateId)}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedTemplateId(val === 'AUTO' ? 'AUTO' : Number(val));
                  setIdempotencyKey(generateIdempotencyKey());
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                <option value="AUTO">
                  Auto Promo ({uploadedMedia ? readiness?.image_template_name || 'balaji_promo_image' : readiness?.text_template_name || 'balaji_promo_text'})
                </option>
                {templates.map((t) => (
                  <option key={t.id} value={String(t.id)}>
                    {t.template_name} ({t.approval_status} • {t.header_type || 'NONE'} • {extractBodyPlaceholders(t.body_text).length} vars)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-1.5">
                Campaign Title (Optional)
              </label>
              <input
                type="text"
                value={campaignName}
                onChange={(e) => {
                  setCampaignName(e.target.value);
                  setIdempotencyKey(generateIdempotencyKey());
                }}
                placeholder={`e.g. ${audienceTitle} Promo`}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
          </div>

          {/* 3. MESSAGE / TEMPLATE PARAMETERS */}
          {expectedBodyCount === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3 text-xs text-slate-600 dark:text-slate-300">
              Selected template <strong>{activeTemplate?.template_name}</strong> has <strong>0</strong> dynamic variables (fixed text template). No body parameters will be sent (Meta Error 132000 protected).
            </div>
          ) : useCustomParams || expectedBodyCount > 2 ? (
            <div className="space-y-2 rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/30 dark:bg-blue-950/20 p-3.5">
              <div className="flex items-center justify-between text-xs font-bold text-blue-900 dark:text-blue-300">
                <span className="inline-flex items-center gap-1.5">
                  <FileText className="h-3.5 w-3.5" />
                  Template Parameters ({expectedBodyCount} required slots)
                </span>
                <span className="text-[10px] font-normal">Use {'{{customer_name}}'} for auto-personalization</span>
              </div>
              {normalizedExplicitParams.map((val, idx) => (
                <div key={idx}>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    Slot {`{{${idx + 1}}}`} *
                  </label>
                  <input
                    type="text"
                    value={val}
                    onChange={(e) => {
                      const next = [...normalizedExplicitParams];
                      next[idx] = e.target.value;
                      setExplicitParams(next);
                      setCustomParamsMode(true);
                      setIdempotencyKey(generateIdempotencyKey());
                    }}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>
              ))}
            </div>
          ) : (
            <div>
              <div className="flex items-center justify-between">
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  3. Promotional Message {expectedBodyCount === 2 ? '*' : '(Template Note)'}
                </label>
                <span className="text-[11px] text-slate-400">{messageText.length} / 1024 chars</span>
              </div>
              <textarea
                rows={5}
                maxLength={1024}
                value={messageText}
                onChange={(e) => {
                  setMessageText(e.target.value);
                  setIdempotencyKey(generateIdempotencyKey());
                }}
                placeholder={
                  expectedBodyCount === 1
                    ? 'Optional campaign note (Template uses 1 variable {{1}} = Customer Name automatically)...'
                    : 'Type your promotional offer or product announcement here...'
                }
                className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white p-3 text-sm text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Meta 132000 Guard: Selected template requires <strong>{expectedBodyCount}</strong> body variable(s) ({templateBodyPlaceholders.map((n) => `{{${n}}}`).join(', ')}).
              </p>
            </div>
          )}

          {/* 4. OPTIONAL HEADER IMAGE */}
          {(selectedTemplateId === 'AUTO' || activeHeaderType === 'IMAGE' || uploadedMedia) && (
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-2">
                4. Header Image (JPG, JPEG, PNG {activeHeaderType === 'IMAGE' ? '• Required by Template' : '• Optional'})
              </label>

              {uploadedMedia ? (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 dark:border-emerald-900/60 dark:bg-emerald-950/20">
                  <div className="flex items-center gap-3 min-w-0">
                    <AuthImage
                      src={uploadedMedia.preview_url}
                      alt={uploadedMedia.filename}
                      className="h-14 w-14 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {uploadedMedia.filename}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {(uploadedMedia.size_bytes / 1024).toFixed(1)} KB &bull; Image Header Ready
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setUploadedMedia(null);
                      setImageError(null);
                      setIdempotencyKey(generateIdempotencyKey());
                    }}
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-100 hover:text-rose-600 transition"
                    title="Remove image"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-4 py-4 text-xs font-semibold text-slate-600 hover:border-blue-500 hover:bg-blue-50/30 transition dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-300">
                  <ImageIcon className="h-4 w-4 text-blue-500" />
                  <span>{isUploading ? 'Uploading image...' : 'Upload JPG, JPEG, or PNG (max 5 MB)'}</span>
                  <input
                    type="file"
                    accept=".jpg,.jpeg,.png,image/jpeg,image/png"
                    onChange={handleImageSelect}
                    disabled={isUploading}
                    className="hidden"
                  />
                </label>
              )}
              {imageError && (
                <p className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {imageError}
                </p>
              )}
            </div>
          )}

          {parameterValidationError && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300">
              <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{parameterValidationError}</span>
            </div>
          )}

          {/* EXISTING SEND BUTTON */}
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={handlePrimarySendClick}
              disabled={
                isSending ||
                isLoadingPreview ||
                selectedEligibleRecipients.length === 0 ||
                Boolean(parameterValidationError) ||
                !readiness ||
                readiness.can_send === false
              }
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-6 py-3.5 text-sm font-extrabold text-white shadow-md shadow-emerald-600/25 hover:bg-emerald-500 transition disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isLoadingPreview ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              <span>
                {isLoadingPreview
                  ? 'Loading Audience...'
                  : isSending
                  ? 'STARTING CAMPAIGN...'
                  : `Review & Send to ${selectedEligibleRecipients.length} Eligible Customer${selectedEligibleRecipients.length === 1 ? '' : 's'}`}
              </span>
            </button>
          </div>
        </div>

        {/* Right Column: Live Preview & API Readiness */}
        <div className="lg:col-span-2 space-y-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <Eye className="h-4 w-4 text-emerald-600" />
                Live WhatsApp Preview
              </h3>
              {eligiblePool.length > 0 && (
                <div className="flex items-center gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setPreviewIdx((i) => (i - 1 + eligiblePool.length) % eligiblePool.length)}
                    className="rounded border border-slate-200 px-1.5 py-0.5 font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300"
                  >
                    &lt; Prev
                  </button>
                  <span className="font-mono text-slate-500">
                    {safePreviewIdx + 1}/{eligiblePool.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPreviewIdx((i) => (i + 1) % eligiblePool.length)}
                    className="rounded border border-slate-200 px-1.5 py-0.5 font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300"
                  >
                    Next &gt;
                  </button>
                </div>
              )}
            </div>

            {previewCustomer && (
              <p className="mb-2 text-[11px] text-slate-500">
                Sample: <strong className="text-slate-800 dark:text-slate-200">{previewCustomer.customer_name}</strong>{' '}
                (<span className="font-mono">+{previewCustomer.normalized_phone}</span>)
              </p>
            )}

            <div className="rounded-xl bg-[#efeae2] dark:bg-slate-950 p-4 border border-slate-200 dark:border-slate-800">
              <div className="max-w-xs rounded-xl bg-white dark:bg-slate-800 p-3 shadow-sm border border-slate-200/70 dark:border-slate-700">
                {uploadedMedia && (
                  <AuthImage
                    src={uploadedMedia.preview_url}
                    alt="Header"
                    className="mb-2.5 w-full max-h-44 rounded-lg object-cover"
                  />
                )}
                <div className="text-xs text-slate-800 dark:text-slate-100 whitespace-pre-wrap leading-relaxed">
                  {renderedPreviewBody}
                </div>
                <div className="mt-2 pt-1.5 border-t border-slate-100 dark:border-slate-700 flex items-center justify-between text-[10px] text-slate-400">
                  <span>{activeTemplate?.footer_text || 'Reply STOP to unsubscribe'}</span>
                  <span>{activeTemplate?.template_name || 'Promo Template'}</span>
                </div>
              </div>
            </div>
          </div>

          {readiness && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  API &amp; Template Readiness
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    readiness.effective_provider === 'meta'
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                      : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                  }`}
                >
                  {readiness.effective_provider === 'meta' ? 'LIVE META API' : 'SANDBOX / MOCK MODE'}
                </span>
              </div>

              {readiness.blockers.length > 0 && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-[11px] text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200 space-y-1">
                  {readiness.blockers.map((b, i) => (
                    <p key={i}>&bull; {b}</p>
                  ))}
                </div>
              )}

              {readiness.warnings.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200 space-y-1">
                  {readiness.warnings.map((w, i) => (
                    <p key={i}>&bull; {w}</p>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Review & Refine Recipients Table */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Users className="h-4 w-4 text-blue-600" />
              Review &amp; Refine Recipients &ndash; {audienceTitle}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              <strong className="text-emerald-600">{selectedEligibleRecipients.length} Selected Eligible</strong> (of {preview?.eligible_count ?? 0}) &bull;{' '}
              <strong className="text-amber-600">{preview?.duplicate_count ?? 0} Deduplicated</strong> &bull;{' '}
              <strong className="text-rose-600">{preview?.opted_out_count ?? 0} Opted Out</strong> &bull;{' '}
              <strong>{preview?.invalid_count ?? 0} Invalid</strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedCustomerIds(eligiblePool.map((r) => r.id))}
              className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
            >
              Select All Eligible ({eligiblePool.length})
            </button>
            <button
              type="button"
              onClick={() => setSelectedCustomerIds([])}
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={() => setShowOnlyBalajiAdded((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold ${
                showOnlyBalajiAdded
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-900'
              }`}
            >
              <Sparkles className="h-3 w-3" />
              Added by Balaji
            </button>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={recipientSearch}
                onChange={(e) => setRecipientSearch(e.target.value)}
                placeholder="Search recipient..."
                className="w-44 rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
            <select
              value={recipientFilter}
              onChange={(e) => setRecipientFilter(e.target.value as any)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            >
              <option value="ALL">All Matched ({preview?.total_matched ?? 0})</option>
              <option value="VALID">Eligible ({preview?.eligible_count ?? 0})</option>
              <option value="DUPLICATE">Deduplicated ({preview?.duplicate_count ?? 0})</option>
              <option value="INVALID">Opted-Out / Invalid</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 max-h-96">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 dark:bg-slate-800 dark:text-slate-300 sticky top-0">
              <tr>
                <th className="px-3 py-2.5 w-9">Include</th>
                <th className="px-3 py-2.5 font-semibold">Customer Name</th>
                <th className="px-3 py-2.5 font-semibold">WhatsApp Number</th>
                <th className="px-3 py-2.5 font-semibold">Categories</th>
                <th className="px-3 py-2.5 font-semibold">Eligibility</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
              {isLoadingPreview ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400">
                    Loading recipients...
                  </td>
                </tr>
              ) : visibleRecipients.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400">
                    No matching recipients found.
                  </td>
                </tr>
              ) : (
                visibleRecipients.map((r) => {
                  const isSelected = r.is_eligible && selectedCustomerIds.includes(r.id);
                  return (
                    <tr key={r.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40">
                      <td className="px-3 py-2">
                        <input
                          type="checkbox"
                          disabled={!r.is_eligible}
                          checked={isSelected}
                          onChange={() => {
                            if (!r.is_eligible) return;
                            setSelectedCustomerIds((prev) =>
                              isSelected ? prev.filter((id) => id !== r.id) : [...prev, r.id]
                            );
                          }}
                        />
                      </td>
                      <td className="px-3 py-2 font-semibold text-slate-900 dark:text-white">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span>{r.customer_name}</span>
                          {r.added_by_balaji && (
                            <span className="rounded-full bg-indigo-100 dark:bg-indigo-950 px-2 py-0.5 text-[9px] font-bold text-indigo-700 dark:text-indigo-300">
                              New (Added by Balaji)
                            </span>
                          )}
                        </div>
                        {r.duplicate_reason && (
                          <div className="text-[10px] font-normal text-amber-600">{r.duplicate_reason}</div>
                        )}
                      </td>
                      <td className="px-3 py-2 font-mono">+{r.normalized_phone}</td>
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap gap-1">
                          {r.categories.map((c) => (
                            <span key={c.id} className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px]">
                              {c.name}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        {r.validation_status === 'VALID' ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                            <CheckCircle2 className="h-3 w-3" /> ELIGIBLE
                          </span>
                        ) : r.validation_status === 'DUPLICATE' ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:bg-amber-950 dark:text-amber-300">
                            <CopyCheck className="h-3 w-3" /> DUPLICATE
                          </span>
                        ) : r.validation_status === 'OPTED_OUT' ? (
                          <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                            OPTED OUT
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-950 dark:text-rose-300">
                            <XCircle className="h-3 w-3" /> INVALID PHONE
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {filteredRecipients.length > 20 && (
          <div className="text-center">
            <button
              type="button"
              onClick={() => setShowAllRecipients((v) => !v)}
              className="text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
            >
              {showAllRecipients ? 'Show fewer rows' : `Show all ${filteredRecipients.length} recipients`}
            </button>
          </div>
        )}
      </div>

      {/* Confirmation Modal */}
      <Modal
        isOpen={confirmModalOpen}
        onClose={() => { if (!isSending) setConfirmModalOpen(false); }}
        title={`Confirm Campaign — ${audienceTitle}`}
        subtitle="Verify target audience, eligible count, template, and mode before firing"
        maxWidth="lg"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/50">
            <div className="text-xs font-bold text-slate-900 dark:text-white">{audienceTitle}</div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                readiness?.effective_provider === 'meta'
                  ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
              }`}
            >
              {readiness?.effective_provider === 'meta'
                ? 'LIVE PRODUCTION — REAL WHATSAPP CHARGES'
                : 'SANDBOX / MOCK MODE — NO REAL CHARGES'}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 dark:border-emerald-900/50 dark:bg-emerald-950/20">
              <div className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-400">Eligible Send</div>
              <div className="mt-1 text-xl font-extrabold text-emerald-700 dark:text-emerald-300">
                {selectedEligibleRecipients.length}
              </div>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3 dark:border-amber-900/50 dark:bg-amber-950/20">
              <div className="text-[10px] font-bold uppercase text-amber-700 dark:text-amber-400">Deduplicated</div>
              <div className="mt-1 text-xl font-extrabold text-amber-700 dark:text-amber-300">
                {preview?.duplicate_count ?? 0}
              </div>
            </div>
            <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-3 dark:border-rose-900/50 dark:bg-rose-950/20">
              <div className="text-[10px] font-bold uppercase text-rose-700 dark:text-rose-400">Opt-Out / Invalid</div>
              <div className="mt-1 text-xl font-extrabold text-rose-700 dark:text-rose-300">
                {(preview?.opted_out_count ?? 0) + (preview?.invalid_count ?? 0)}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span>
                Template:{' '}
                <strong className="font-mono text-slate-800 dark:text-slate-200">
                  {activeTemplate?.template_name || (uploadedMedia ? readiness?.image_template_name : readiness?.text_template_name)}
                </strong>
              </span>
              <span>{expectedBodyCount} Body Param(s) Verified</span>
            </div>
            {uploadedMedia && (
              <AuthImage
                src={uploadedMedia.preview_url}
                alt={uploadedMedia.filename}
                className="max-h-36 rounded-lg object-cover border border-slate-200 dark:border-slate-700"
              />
            )}
            <p className="rounded-lg bg-slate-50 p-2.5 text-slate-800 dark:bg-slate-800/60 dark:text-slate-200 whitespace-pre-wrap">
              {renderedPreviewBody}
            </p>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setConfirmModalOpen(false)}
              disabled={isSending}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => executeSend(true)}
              disabled={isSending}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              {isSending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{isSending ? 'Submitting Campaign...' : 'Confirm & Start Campaign'}</span>
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
