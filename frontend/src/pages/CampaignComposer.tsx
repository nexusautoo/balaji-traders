import React, { useEffect, useRef, useState } from 'react';
import { api } from '../services/api';
import {
  BatchDay, BatchRecipientItem, BatchRecipientsResponse,
  CampaignReadiness, MediaUploadResponse
} from '../types';
import { Modal } from '../components/Modal';
import { AuthImage } from '../components/AuthImage';
import {
  Send, Image as ImageIcon, X, CheckCircle2, AlertTriangle,
  Users, Search, Eye, ArrowLeft, ShieldAlert, XCircle, CopyCheck, Loader2, RefreshCw
} from 'lucide-react';

const DAYS: BatchDay[] = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `cmp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function formatDayTitle(day: string): string {
  return day ? day.charAt(0).toUpperCase() + day.slice(1).toLowerCase() : '';
}

interface CampaignComposerProps {
  selectedDay: BatchDay;
  onChangeDay: (day: BatchDay) => void;
  onBackToDashboard: () => void;
  onCampaignStarted: (campaignId: number) => void;
  triggerToast: (msg: string, type?: 'success' | 'error') => void;
}

export const CampaignComposer: React.FC<CampaignComposerProps> = ({
  selectedDay,
  onChangeDay,
  onBackToDashboard,
  onCampaignStarted,
  triggerToast,
}) => {
  const [campaignName, setCampaignName] = useState('');
  const [messageText, setMessageText] = useState('');
  const [uploadedMedia, setUploadedMedia] = useState<MediaUploadResponse | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  const [batchData, setBatchData] = useState<BatchRecipientsResponse | null>(null);
  const [readiness, setReadiness] = useState<CampaignReadiness | null>(null);
  const [isLoadingBatch, setIsLoadingBatch] = useState(true);
  const [batchLoadError, setBatchLoadError] = useState<string | null>(null);
  const [batchReloadTick, setBatchReloadTick] = useState(0);

  const [recipientSearch, setRecipientSearch] = useState('');
  const [recipientFilter, setRecipientFilter] = useState<'ALL' | 'VALID' | 'DUPLICATE' | 'INVALID'>('ALL');
  const [showAllRecipients, setShowAllRecipients] = useState(false);
  const [previewIdx, setPreviewIdx] = useState(0);

  const [isSending, setIsSending] = useState(false);
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [duplicateWeekOverride, setDuplicateWeekOverride] = useState<{ priorName: string } | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => generateIdempotencyKey());

  const batchSeqRef = useRef(0);
  const readinessSeqRef = useRef(0);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const seq = ++batchSeqRef.current;

    (async () => {
      try {
        const bRes = await api.getBatchRecipients(selectedDay, {
          signal: controller.signal,
          forceRefresh: batchReloadTick > 0,
        });
        if (!active || seq !== batchSeqRef.current) return;
        setBatchData(bRes);
        setBatchLoadError(null);
        setPreviewIdx(0);
      } catch (err: any) {
        if (!active || err?.name === 'AbortError' || seq !== batchSeqRef.current) return;
        const msg = err?.message || 'Failed to load batch recipients';
        setBatchLoadError(msg);
        triggerToast(msg, 'error');
      } finally {
        if (active && seq === batchSeqRef.current) {
          setIsLoadingBatch(false);
        }
      }
    })();

    return () => {
      active = false;
      controller.abort();
    };
  }, [selectedDay, batchReloadTick, triggerToast]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const seq = ++readinessSeqRef.current;

    (async () => {
      try {
        const rRes = await api.getCampaignReadiness(!!uploadedMedia, controller.signal);
        if (!active || seq !== readinessSeqRef.current) return;
        setReadiness(rRes);
      } catch (err: any) {
        if (!active || err?.name === 'AbortError' || seq !== readinessSeqRef.current) return;
        setReadiness(null);
      }
    })();

    return () => {
      active = false;
      controller.abort();
    };
  }, [uploadedMedia]);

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
      const msg = `Image "${file.name}" is ${(file.size / (1024 * 1024)).toFixed(2)} MB. Maximum allowed is 5 MB.`;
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
      setImageError(null);
      triggerToast(`Image "${res.filename}" attached to campaign.`, 'success');
    } catch (err: any) {
      const msg = err?.message || 'Failed to upload image';
      setImageError(msg);
      triggerToast(msg, 'error');
    } finally {
      setIsUploading(false);
      e.target.value = '';
    }
  };

  const executeSend = async (confirmDuplicateWeek: boolean) => {
    if (isSending) return;
    if (!messageText.trim()) {
      triggerToast('Please type a promotional message first.', 'error');
      return;
    }
    setIsSending(true);
    try {
      const res = await api.sendManualCampaign({
        batch_day: selectedDay,
        campaign_name: campaignName.trim() || undefined,
        message_text: messageText.trim(),
        media_id: uploadedMedia?.media_id || null,
        confirm_duplicate_week: confirmDuplicateWeek,
        idempotency_key: idempotencyKey,
      });
      setConfirmModalOpen(false);
      triggerToast(`Campaign queued for ${selectedDay} (${res.target_count} eligible customers)!`, 'success');
      onCampaignStarted(res.id);
    } catch (err: any) {
      if (err?.status === 409 && err?.data?.detail?.requires_confirmation) {
        setDuplicateWeekOverride({
          priorName: err.data.detail.prior_campaign_name || 'previous campaign',
        });
        setConfirmModalOpen(true);
        triggerToast(
          `${formatDayTitle(selectedDay)} batch already received a campaign this week. Confirm inside the modal to send another.`,
          'error'
        );
      } else {
        triggerToast(err?.message || 'Failed to start campaign', 'error');
      }
    } finally {
      setIsSending(false);
    }
  };

  const handlePrimarySendClick = () => {
    if (!messageText.trim()) {
      triggerToast('Please type a promotional message first.', 'error');
      return;
    }
    if (isLoadingBatch || !batchData || batchData.batch_day !== selectedDay) {
      triggerToast(`Wait for ${selectedDay} customer data to finish loading.`, 'error');
      return;
    }
    if ((batchData.valid_customers ?? 0) === 0) {
      triggerToast(`No eligible valid recipients found in ${selectedDay} batch.`, 'error');
      return;
    }
    if (!readiness || !readiness.can_send) {
      triggerToast(readiness?.blockers?.[0] || 'WhatsApp API configuration is not ready for live sending.', 'error');
      return;
    }
    // Mandatory pre-send confirmation modal for EVERY campaign launch
    setConfirmModalOpen(true);
  };

  const isBatchSynced = !!batchData && batchData.batch_day === selectedDay && !isLoadingBatch && !batchLoadError;
  const eligibleCount = isBatchSynced ? batchData.valid_customers : 0;

  const filteredRecipients = (isBatchSynced ? batchData.recipients : []).filter((r: BatchRecipientItem) => {
    if (recipientFilter === 'VALID' && !r.is_eligible) return false;
    if (recipientFilter === 'DUPLICATE' && r.validation_status !== 'DUPLICATE') return false;
    if (recipientFilter === 'INVALID' && (r.is_eligible || r.validation_status === 'DUPLICATE')) return false;
    if (recipientSearch.trim()) {
      const q = recipientSearch.trim().toLowerCase();
      return (
        r.customer_name.toLowerCase().includes(q) ||
        r.original_mobile.toLowerCase().includes(q) ||
        r.normalized_phone.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const visibleRecipients = showAllRecipients ? filteredRecipients : filteredRecipients.slice(0, 15);
  const recipientsList = isBatchSynced ? batchData.recipients : [];
  const safePreviewIdx = recipientsList.length > 0 ? previewIdx % recipientsList.length : 0;
  const previewCustomer = recipientsList[safePreviewIdx] || null;
  const sampleName = previewCustomer?.customer_name || 'Customer Name';
  const collapsedMessagePreview = messageText.trim().replace(/\s+/g, ' ');
  const firstCust = recipientsList[0];
  const lastCust = recipientsList.length > 0 ? recipientsList[recipientsList.length - 1] : null;
  const batchNumber = DAYS.indexOf(selectedDay) + 1;

  return (
    <div className="space-y-6">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          onClick={onBackToDashboard}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to 6-Day Batches</span>
        </button>

        <div className="text-xs text-slate-500 dark:text-slate-400">
          Selected Batch: <strong className="text-slate-900 dark:text-white">{selectedDay}</strong>{' '}
          ({isBatchSynced ? `${batchData.total_customers} records • ${eligibleCount} eligible` : 'Loading...'})
        </div>
      </div>

      {/* Prominent Loaded Batch Data Proof Banner — NEVER shows stale data during day switch */}
      {batchLoadError ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50/80 p-4 dark:border-rose-900/60 dark:bg-rose-950/30 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <AlertTriangle className="h-5 w-5 text-rose-600 dark:text-rose-400 shrink-0" />
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                Failed to load {formatDayTitle(selectedDay)} Batch
              </p>
              <p className="text-xs text-rose-700 dark:text-rose-300">{batchLoadError}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setBatchLoadError(null);
              setIsLoadingBatch(true);
              setBatchReloadTick((t) => t + 1);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-500"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Retry Load</span>
          </button>
        </div>
      ) : !isBatchSynced ? (
        <div className="rounded-2xl border border-blue-200 bg-blue-50/70 p-4 dark:border-blue-900/60 dark:bg-blue-950/25">
          <div className="flex items-center gap-3">
            <Loader2 className="h-5 w-5 animate-spin text-blue-600 dark:text-blue-400 shrink-0" />
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                Loading {formatDayTitle(selectedDay)} Batch Customers...
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Fetching verified phone numbers and duplicate checks for Batch {batchNumber}. Send button is locked until loading finishes.
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/25">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-0.5 text-[10px] font-extrabold text-white">
                  <CheckCircle2 className="h-3 w-3" />
                  DATA LOADED FROM DATABASE
                </span>
                <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                  {selectedDay} BATCH &bull; {eligibleCount} Eligible Valid
                  {(batchData.duplicate_customers ?? 0) > 0 ? ` • ${batchData.duplicate_customers} Duplicate Excluded` : ''}
                  {batchData.invalid_customers > 0 ? ` • ${batchData.invalid_customers} Invalid Excluded` : ''}
                </span>
              </div>
              {firstCust && lastCust ? (
                <p className="mt-1.5 text-xs text-slate-700 dark:text-slate-300">
                  Range loaded: <strong>#{firstCust.global_position || firstCust.batch_position} {firstCust.customer_name}</strong> ({firstCust.normalized_phone})
                  {' '}&rarr;{' '}
                  <strong>#{lastCust.global_position || lastCust.batch_position} {lastCust.customer_name}</strong> ({lastCust.normalized_phone})
                </p>
              ) : (
                <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">
                  No customers found in this batch yet.
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setShowAllRecipients(true);
                document.getElementById('recipient-summary-section')?.scrollIntoView({ behavior: 'smooth' });
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-50 dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-300"
            >
              <Users className="h-3.5 w-3.5" />
              <span>Inspect All {batchData.total_customers} Records</span>
            </button>
          </div>

          {recipientsList.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {recipientsList.slice(0, 3).map((r) => (
                <span
                  key={r.id}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-white/90 px-2.5 py-1 text-[11px] text-slate-800 dark:border-emerald-900/60 dark:bg-slate-900/80 dark:text-slate-200"
                >
                  <span className="font-mono text-slate-400">#{r.global_position || r.batch_position}</span>
                  <span className="font-bold">{r.customer_name}</span>
                  <span className="font-mono text-emerald-700 dark:text-emerald-400">{r.normalized_phone}</span>
                </span>
              ))}
              {recipientsList.length > 3 && (
                <span className="inline-flex items-center px-2 py-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  + {recipientsList.length - 3} more in {formatDayTitle(selectedDay)} batch
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {/* Main Composer Grid: Left Form + Right Live WhatsApp Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        {/* Left Column: 1. Day, 2. Message, 3. Image */}
        <div className="lg:col-span-3 space-y-5 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          {/* 1. SELECT DAY */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-2">
              1. Select Day (Monday &ndash; Saturday)
            </label>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {DAYS.map((day) => {
                const active = selectedDay === day;
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => {
                      if (day === selectedDay) return;
                      setIsLoadingBatch(true);
                      setBatchLoadError(null);
                      setBatchData(null);
                      setDuplicateWeekOverride(null);
                      setIdempotencyKey(generateIdempotencyKey());
                      onChangeDay(day);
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
          </div>

          {/* Optional Title */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Campaign Title (Optional)
            </label>
            <input
              type="text"
              value={campaignName}
              onChange={(e) => {
                setCampaignName(e.target.value);
                setIdempotencyKey(generateIdempotencyKey());
              }}
              placeholder={`e.g. ${selectedDay.slice(0, 1) + selectedDay.slice(1).toLowerCase()} Special Offer`}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          {/* 2. MESSAGE */}
          <div>
            <div className="flex items-center justify-between">
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                2. Promotional Message *
              </label>
              <span className="text-[11px] text-slate-400">{messageText.length} / 1024 chars</span>
            </div>
            <textarea
              rows={6}
              maxLength={1024}
              value={messageText}
              onChange={(e) => {
                setMessageText(e.target.value);
                setIdempotencyKey(generateIdempotencyKey());
              }}
              placeholder="Type your promotional offer or product announcement here..."
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white p-3 text-sm text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              Customer names are <strong>automatically fetched &amp; placed</strong> into <code className="font-mono">Hello {'{{1}}'}</code> for{' '}
              {isBatchSynced
                ? `${eligibleCount} eligible recipient(s) (out of ${batchData.total_customers} batch records).`
                : 'all eligible batch recipients.'}
              {uploadedMedia
                ? ' Your uploaded photo + text are combined into 1 single WhatsApp Marketing template message (single-message pricing).'
                : ''}
            </p>
          </div>

          {/* 3. IMAGE */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-2">
              3. Optional Image (JPG, JPEG, PNG)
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
                      {(uploadedMedia.size_bytes / 1024).toFixed(1)} KB &bull; Ready for WhatsApp Image Header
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
              <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-4 py-5 text-xs font-semibold text-slate-600 hover:border-blue-500 hover:bg-blue-50/30 transition dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-300">
                <ImageIcon className="h-4 w-4 text-blue-500" />
                <span>{isUploading ? 'Uploading image...' : 'Click to upload JPG, JPEG, or PNG (max 5 MB)'}</span>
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
              <p className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
                {imageError}
              </p>
            )}
          </div>

          {/* 6. REVIEW & SEND BUTTON */}
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
            {isBatchSynced && batchData.sent_this_week && (
              <div className="mb-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>
                  This batch already received a campaign this week (<strong>{batchData.this_week_campaign_names[0]}</strong>).
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={handlePrimarySendClick}
              disabled={
                isSending ||
                !isBatchSynced ||
                !messageText.trim() ||
                eligibleCount === 0 ||
                !readiness ||
                readiness.can_send === false
              }
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-6 py-3.5 text-sm font-extrabold text-white shadow-md shadow-emerald-600/25 hover:bg-emerald-500 transition disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isLoadingBatch ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              <span>
                {isLoadingBatch
                  ? `Loading ${formatDayTitle(selectedDay)} Batch...`
                  : batchLoadError
                  ? 'Batch Load Failed — Retry Above'
                  : isSending
                  ? 'STARTING CAMPAIGN...'
                  : `Review & Send to ${eligibleCount} Customer${eligibleCount === 1 ? '' : 's'}`}
              </span>
            </button>
          </div>
        </div>

        {/* Right Column: 4. CAMPAIGN PREVIEW & API READINESS */}
        <div className="lg:col-span-2 space-y-5">
          {/* 4. WhatsApp Preview Bubble */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <Eye className="h-4 w-4 text-emerald-600" />
                4. Campaign Preview (WhatsApp)
              </h3>
              {recipientsList.length > 0 && (
                <div className="flex items-center gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setPreviewIdx((i) => (i - 1 + recipientsList.length) % recipientsList.length)}
                    className="rounded border border-slate-200 px-1.5 py-0.5 font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
                  >
                    &lt; Prev
                  </button>
                  <span className="font-mono text-slate-500">
                    #{previewCustomer?.global_position || safePreviewIdx + 1} ({safePreviewIdx + 1}/{recipientsList.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setPreviewIdx((i) => (i + 1) % recipientsList.length)}
                    className="rounded border border-slate-200 px-1.5 py-0.5 font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
                  >
                    Next &gt;
                  </button>
                </div>
              )}
            </div>

            {previewCustomer && (
              <p className="mb-2 text-[11px] text-slate-500 dark:text-slate-400">
                Auto-filled recipient: <strong className="text-slate-800 dark:text-slate-200">{previewCustomer.customer_name}</strong>{' '}
                (<span className="font-mono">{previewCustomer.normalized_phone}</span>)
              </p>
            )}

            <div className="rounded-xl bg-[#efeae2] dark:bg-slate-950 p-4 border border-slate-200 dark:border-slate-800">
              <div className="max-w-xs rounded-xl bg-white dark:bg-slate-800 p-3 shadow-sm border border-slate-200/70 dark:border-slate-700">
                {uploadedMedia && (
                  <AuthImage
                    src={uploadedMedia.preview_url}
                    alt="WhatsApp Header"
                    className="mb-2.5 w-full max-h-44 rounded-lg object-cover"
                  />
                )}
                <div className="text-xs text-slate-800 dark:text-slate-100 whitespace-pre-wrap leading-relaxed">
                  <p className="font-semibold">Hello {sampleName},</p>
                  <p className="mt-2">
                    {collapsedMessagePreview || (
                      <span className="italic text-slate-400">
                        Your promotional message will appear here...
                      </span>
                    )}
                  </p>
                  <p className="mt-2 text-slate-600 dark:text-slate-300">
                    Regards,
                    <br />
                    BALAJI TRADERS
                  </p>
                </div>
                <div className="mt-2 pt-1.5 border-t border-slate-100 dark:border-slate-700 flex items-center justify-between text-[10px] text-slate-400">
                  <span>Reply STOP to unsubscribe</span>
                  <span>{uploadedMedia ? '1 Msg: Img + Text' : 'Marketing Template'}</span>
                </div>
              </div>
            </div>
          </div>

          {/* WhatsApp API & Template Readiness Box */}
          {readiness && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  API & Template Check
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    readiness.effective_provider === 'meta'
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                      : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                  }`}
                >
                  {readiness.effective_provider === 'meta' ? 'LIVE META API' : 'PRE-LAUNCH TEST MODE'}
                </span>
              </div>

              <div className="text-xs text-slate-600 dark:text-slate-400 space-y-1">
                <div>
                  Selected Template:{' '}
                  <code className="font-mono font-bold text-slate-900 dark:text-white">
                    {uploadedMedia ? readiness.image_template_name : readiness.text_template_name}
                  </code>
                </div>
                <div>
                  Format:{' '}
                  <strong>{uploadedMedia ? 'Marketing Image Header + Body' : 'Marketing Text Body'}</strong>
                </div>
              </div>

              {readiness.blockers.length > 0 && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-[11px] text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200 space-y-1">
                  <div className="font-bold flex items-center gap-1">
                    <ShieldAlert className="h-3.5 w-3.5" />
                    Configuration Required Before Live Send:
                  </div>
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

      {/* 5. RECIPIENT SUMMARY */}
      <div id="recipient-summary-section" className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Users className="h-4 w-4 text-blue-600" />
              5. Recipient Summary &ndash; {formatDayTitle(selectedDay)} Batch ({isBatchSynced ? batchData.total_customers : 0} Customers)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              <strong className="text-emerald-600">{eligibleCount} Eligible Valid</strong> &bull;{' '}
              <strong className="text-amber-600">{isBatchSynced ? (batchData.duplicate_customers ?? 0) : 0} Duplicate</strong> &bull;{' '}
              <strong className="text-rose-600">{isBatchSynced ? batchData.invalid_customers : 0} Invalid</strong> &bull;{' '}
              <strong>{isBatchSynced ? batchData.opted_out_customers : 0} Opted Out</strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <div className="relative w-full sm:w-auto">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={recipientSearch}
                onChange={(e) => setRecipientSearch(e.target.value)}
                placeholder="Search name or phone..."
                className="w-full sm:w-48 rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
            <select
              value={recipientFilter}
              onChange={(e) => setRecipientFilter(e.target.value as any)}
              className="w-full sm:w-auto rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            >
              <option value="ALL">All ({isBatchSynced ? batchData.total_customers : 0})</option>
              <option value="VALID">Eligible Valid ({eligibleCount})</option>
              <option value="DUPLICATE">Duplicate Excluded ({isBatchSynced ? (batchData.duplicate_customers ?? 0) : 0})</option>
              <option value="INVALID">Invalid / Opt-Out</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 max-h-96">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 dark:bg-slate-800 dark:text-slate-300 sticky top-0">
              <tr>
                <th className="px-4 py-2.5 font-semibold">#</th>
                <th className="px-4 py-2.5 font-semibold">Customer Name</th>
                <th className="px-4 py-2.5 font-semibold">First Phone Number</th>
                <th className="px-4 py-2.5 font-semibold">WhatsApp API Format</th>
                <th className="px-4 py-2.5 font-semibold">Validation Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
              {isLoadingBatch ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400">
                    Loading batch recipients...
                  </td>
                </tr>
              ) : visibleRecipients.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400">
                    No matching recipients in this batch.
                  </td>
                </tr>
              ) : (
                visibleRecipients.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-2 text-slate-400 font-mono">#{r.global_position || r.batch_position}</td>
                    <td className="px-4 py-2 font-semibold text-slate-900 dark:text-white">
                      <div>{r.customer_name}</div>
                      {r.duplicate_reason && (
                        <div className="text-[10px] font-normal text-amber-600 dark:text-amber-400">
                          {r.duplicate_reason}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2 font-mono">{r.original_mobile}</td>
                    <td className="px-4 py-2 font-mono text-slate-500">{r.normalized_phone}</td>
                    <td className="px-4 py-2">
                      {r.validation_status === 'VALID' ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 border border-emerald-200 dark:bg-emerald-950 dark:border-emerald-800 dark:text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" /> VALID
                        </span>
                      ) : r.validation_status === 'DUPLICATE' ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700 border border-amber-200 dark:bg-amber-950 dark:border-amber-800 dark:text-amber-300">
                          <CopyCheck className="h-3 w-3" /> DUPLICATE
                        </span>
                      ) : r.validation_status === 'OPTED_OUT' ? (
                        <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          OPTED OUT
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700 border border-rose-200 dark:bg-rose-950 dark:border-rose-800 dark:text-rose-300">
                          <XCircle className="h-3 w-3" /> INVALID PHONE
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {filteredRecipients.length > 15 && (
          <div className="text-center">
            <button
              type="button"
              onClick={() => setShowAllRecipients((v) => !v)}
              className="text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
            >
              {showAllRecipients
                ? 'Show fewer rows'
                : `Show all ${filteredRecipients.length} recipients`}
            </button>
          </div>
        )}
      </div>

      {/* Mandatory Pre-Send Review & Confirmation Modal */}
      <Modal
        isOpen={confirmModalOpen}
        onClose={() => { if (!isSending) setConfirmModalOpen(false); }}
        title={`Confirm Campaign — ${formatDayTitle(selectedDay)} (Batch ${batchNumber})`}
        subtitle="Review exact eligible recipient counts and message format before dispatching"
        maxWidth="lg"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/50">
            <div className="text-xs font-bold text-slate-900 dark:text-white">
              {formatDayTitle(selectedDay)} &mdash; Batch {batchNumber}
            </div>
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

          <div className="grid grid-cols-3 gap-2 sm:gap-3 text-center">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-2 sm:p-3 dark:border-emerald-900/50 dark:bg-emerald-950/20">
              <div className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-400">Eligible Send</div>
              <div className="mt-1 text-lg sm:text-xl font-extrabold text-emerald-700 dark:text-emerald-300">{eligibleCount}</div>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-2 sm:p-3 dark:border-amber-900/50 dark:bg-amber-950/20">
              <div className="text-[10px] font-bold uppercase text-amber-700 dark:text-amber-400">Duplicates</div>
              <div className="mt-1 text-lg sm:text-xl font-extrabold text-amber-700 dark:text-amber-300">{batchData?.duplicate_customers ?? 0}</div>
            </div>
            <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-2 sm:p-3 dark:border-rose-900/50 dark:bg-rose-950/20">
              <div className="text-[10px] font-bold uppercase text-rose-700 dark:text-rose-400">Invalid / Opt-Out</div>
              <div className="mt-1 text-lg sm:text-xl font-extrabold text-rose-700 dark:text-rose-300">
                {(batchData?.invalid_customers ?? 0) + (batchData?.opted_out_customers ?? 0)}
              </div>
            </div>
          </div>

          {(batchData?.sent_this_week || duplicateWeekOverride) && (
            <div className="flex items-start gap-2.5 rounded-xl bg-amber-50 p-3 text-xs text-amber-900 border border-amber-200 dark:bg-amber-950/40 dark:border-amber-900 dark:text-amber-200">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
              <div>
                <strong>Already sent this week:</strong>{' '}
                {duplicateWeekOverride?.priorName || batchData?.this_week_campaign_names.join(', ')}. Sending again creates a separate new campaign for {formatDayTitle(selectedDay)}.
              </div>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span>Template: <strong className="font-mono text-slate-800 dark:text-slate-200">{uploadedMedia ? readiness?.image_template_name : readiness?.text_template_name}</strong></span>
              <span>Single Message Billing</span>
            </div>
            {uploadedMedia && (
              <AuthImage
                src={uploadedMedia.preview_url}
                alt={uploadedMedia.filename}
                className="max-h-36 rounded-lg object-cover border border-slate-200 dark:border-slate-700"
              />
            )}
            <p className="rounded-lg bg-slate-50 p-2.5 text-slate-800 dark:bg-slate-800/60 dark:text-slate-200 whitespace-pre-wrap">
              Hello {'{{Customer Name}}'},{'\n\n'}{collapsedMessagePreview}{'\n\n'}Regards,{'\n'}BALAJI TRADERS
            </p>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setConfirmModalOpen(false)}
              disabled={isSending}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-300 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => executeSend(Boolean(batchData?.sent_this_week || duplicateWeekOverride))}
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
