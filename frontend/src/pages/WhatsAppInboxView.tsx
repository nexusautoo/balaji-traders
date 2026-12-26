import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../services/api';
import {
  ApprovedInboxTemplate,
  CampaignReadiness,
  InboxConversationSummary,
  InboxThreadResponse,
  InboxTimelineMessage,
} from '../types';
import { AuthImage } from '../components/AuthImage';
import { AuthMedia } from '../components/AuthMedia';
import { Modal } from '../components/Modal';
import {
  MessageSquare,
  Search,
  Send,
  Clock,
  Lock,
  Check,
  CheckCheck,
  AlertCircle,
  MapPin,
  ArrowLeft,
  FileText,
  Radio,
  Sparkles,
  Loader2,
  FlaskConical,
  Plus,
  ShieldAlert,
  Trash2,
} from 'lucide-react';

interface WhatsAppInboxViewProps {
  initialFilter?: 'all' | 'unread' | 'active_window' | 'expired_window';
  initialConversationId?: number | null;
  onUnreadCountChange?: (count: number) => void;
  triggerToast: (msg: string, type?: 'success' | 'error') => void;
}

function formatCountdown(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatIstTime(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso.endsWith('Z') ? iso : `${iso}Z`);
  return d.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  });
}

export const WhatsAppInboxView: React.FC<WhatsAppInboxViewProps> = ({
  initialFilter = 'all',
  initialConversationId = null,
  onUnreadCountChange,
  triggerToast,
}) => {
  const [conversations, setConversations] = useState<InboxConversationSummary[]>([]);
  const [filterMode, setFilterMode] = useState<'all' | 'unread' | 'active_window' | 'expired_window'>(initialFilter);
  const [search, setSearch] = useState('');
  const [selectedConvId, setSelectedConvId] = useState<number | null>(initialConversationId);
  const [thread, setThread] = useState<InboxThreadResponse | null>(null);
  const [isLoadingList, setIsLoadingList] = useState(true);
  const [isLoadingThread, setIsLoadingThread] = useState(false);

  const [replyText, setReplyText] = useState('');
  const [isSendingReply, setIsSendingReply] = useState(false);
  const [isDeletingChat, setIsDeletingChat] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const [newChatOpen, setNewChatOpen] = useState(false);
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerResults, setCustomerResults] = useState<Array<{ id: number; customer_name: string; normalized_phone: string; is_phone_valid: boolean }>>([]);

  const [approvedTemplates, setApprovedTemplates] = useState<ApprovedInboxTemplate[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<number | ''>('');
  const [templateParams, setTemplateParams] = useState<string[]>([]);
  const [headerImageUrl, setHeaderImageUrl] = useState('');
  const [isSendingTemplate, setIsSendingTemplate] = useState(false);

  const [readiness, setReadiness] = useState<CampaignReadiness | null>(null);
  const [simModalOpen, setSimModalOpen] = useState(false);
  const [simPhone, setSimPhone] = useState('9876543210');
  const [simName, setSimName] = useState('Sri Lakshmi Studio');
  const [simType, setSimType] = useState<'text' | 'image' | 'document'>('text');
  const [simMsg, setSimMsg] = useState('Please share quote for Fujifilm Unipack 90.');
  const [simOffset, setSimOffset] = useState<number>(0);
  const [isSimulating, setIsSimulating] = useState(false);

  const [nowUnix, setNowUnix] = useState<number>(() => Math.floor(Date.now() / 1000));
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  // 1-second ticker for live HH:MM:SS countdown derived from backend expires_unix
  useEffect(() => {
    const t = setInterval(() => {
      setNowUnix(Math.floor(Date.now() / 1000));
    }, 1000);
    return () => clearInterval(t);
  }, []);

  const loadConversations = useCallback(async (quiet: boolean = false) => {
    if (!quiet) setIsLoadingList(true);
    try {
      const res = await api.getInboxConversations(filterMode, search.trim() || undefined);
      setConversations(res.conversations || []);
      if (onUnreadCountChange) {
        onUnreadCountChange(res.total_unread ?? 0);
      }
    } catch (err: any) {
      if (!quiet) triggerToast(err?.message || 'Failed to load WhatsApp Inbox', 'error');
    } finally {
      if (!quiet) setIsLoadingList(false);
    }
  }, [filterMode, search, onUnreadCountChange, triggerToast]);

  const loadThread = useCallback(async (convId: number, markRead: boolean = true, quiet: boolean = false) => {
    if (!quiet) setIsLoadingThread(true);
    try {
      const res: InboxThreadResponse = await api.getInboxThread(convId, markRead);
      setThread(res);
      if (markRead) {
        setConversations((prev) =>
          prev.map((c) => (c.id === convId ? { ...c, unread_count: 0 } : c))
        );
      }
    } catch (err: any) {
      if (!quiet) triggerToast(err?.message || 'Failed to load conversation history', 'error');
    } finally {
      if (!quiet) setIsLoadingThread(false);
    }
  }, [triggerToast]);

  useEffect(() => {
    let active = true;
    const t = setTimeout(() => {
      if (active) void loadConversations();
    }, 0);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [loadConversations]);

  useEffect(() => {
    void (async () => {
      try {
        const [tmpls, rRes] = await Promise.all([
          api.getInboxTemplates().catch(() => []),
          api.getCampaignReadiness(false).catch(() => null),
        ]);
        setApprovedTemplates(tmpls);
        setReadiness(rRes);
      } catch {
        // ignore
      }
    })();
  }, []);

  useEffect(() => {
    let active = true;
    const t = setTimeout(() => {
      if (!active) return;
      if (selectedConvId) {
        void loadThread(selectedConvId, true, false);
      } else {
        setThread(null);
      }
    }, 0);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [selectedConvId, loadThread]);

  // Lightweight polling every 6s while tab is focused (no Redis/WebSockets)
  useEffect(() => {
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
        return;
      }
      void loadConversations(true);
      if (selectedConvId) {
        void loadThread(selectedConvId, true, true);
      }
    }, 6000);
    return () => clearInterval(timer);
  }, [loadConversations, loadThread, selectedConvId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [thread?.messages.length]);

  const activeConv = thread?.conversation || null;
  const liveRemainingSeconds =
    activeConv?.window_expires_unix && activeConv.is_window_open
      ? Math.max(0, activeConv.window_expires_unix - nowUnix)
      : 0;
  const isWindowCurrentlyOpen = Boolean(activeConv?.is_window_open && liveRemainingSeconds > 0);

  const selectedTemplate = approvedTemplates.find((t) => t.id === selectedTemplateId) || null;

  const handleSelectTemplate = (tidStr: string) => {
    if (!tidStr) {
      setSelectedTemplateId('');
      setTemplateParams([]);
      setHeaderImageUrl('');
      return;
    }
    const tid = Number(tidStr);
    setSelectedTemplateId(tid);
    const tmpl = approvedTemplates.find((t) => t.id === tid);
    if (tmpl) {
      const defaults = Array.from({ length: tmpl.expected_body_count }, (_, idx) => {
        if (idx === 0) return activeConv?.customer_name || 'Customer';
        return '';
      });
      setTemplateParams(defaults);
    }
  };

  const handleSendFreeformReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedConvId || !replyText.trim() || !isWindowCurrentlyOpen || isSendingReply) return;
    setIsSendingReply(true);
    setSendError(null);
    try {
      await api.sendInboxReply(selectedConvId, replyText.trim());
      setReplyText('');
      await Promise.all([
        loadThread(selectedConvId, true, true),
        loadConversations(true),
      ]);
    } catch (err: any) {
      const msg = err?.message || 'Failed to send reply';
      setSendError(msg);
      triggerToast(msg, 'error');
      await loadThread(selectedConvId, false, true);
    } finally {
      setIsSendingReply(false);
    }
  };

  const handleSendApprovedTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedConvId || !selectedTemplate || isSendingTemplate) return;
    setIsSendingTemplate(true);
    setSendError(null);
    try {
      await api.sendInboxTemplate(selectedConvId, {
        template_id: selectedTemplate.id,
        template_params: templateParams,
        header_image_url: selectedTemplate.header_type === 'IMAGE' ? headerImageUrl.trim() : undefined,
      });
      triggerToast(`Approved template '${selectedTemplate.template_name}' sent!`, 'success');
      setSelectedTemplateId('');
      setTemplateParams([]);
      setHeaderImageUrl('');
      await Promise.all([
        loadThread(selectedConvId, true, true),
        loadConversations(true),
      ]);
    } catch (err: any) {
      const msg = err?.message || 'Failed to send template message';
      setSendError(msg);
      triggerToast(msg, 'error');
    } finally {
      setIsSendingTemplate(false);
    }
  };

  useEffect(() => {
    if (!newChatOpen) return;
    let active = true;
    (async () => {
      try {
        const res = await api.getCustomers({ search: customerSearch.trim() || undefined, page_size: 20 });
        if (active) setCustomerResults(res.items || []);
      } catch {
        // ignore
      }
    })();
    return () => {
      active = false;
    };
  }, [newChatOpen, customerSearch]);

  const handleDeleteConversation = async () => {
    if (!selectedConvId || !activeConv || isDeletingChat) return;
    const confirmed = window.confirm(
      `Delete chat with ${activeConv.customer_name} (+${activeConv.phone_number})?\n\nThis removes the conversation from your WhatsApp Inbox without deleting the customer or campaign reports.`
    );
    if (!confirmed) return;
    setIsDeletingChat(true);
    try {
      await api.deleteInboxConversation(selectedConvId);
      triggerToast(`Deleted chat with ${activeConv.customer_name}`, 'success');
      setSelectedConvId(null);
      setThread(null);
      await loadConversations(true);
    } catch (err: any) {
      triggerToast(err?.message || 'Failed to delete chat', 'error');
    } finally {
      setIsDeletingChat(false);
    }
  };

  const handleStartChatWithCustomer = async (customerId: number) => {
    try {
      const res = await api.openCustomerConversation(customerId);
      setNewChatOpen(false);
      await loadConversations(true);
      setSelectedConvId(res.conversation_id);
      setSendError(null);
    } catch (err: any) {
      triggerToast(err?.message || 'Failed to open chat', 'error');
    }
  };

  const handleSimulateIncoming = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSimulating(true);
    try {
      const res = await api.simulateIncomingMessage({
        phone_number: simPhone.trim(),
        profile_name: simName.trim() || undefined,
        message_type: simType,
        message_text: simMsg.trim(),
        timestamp_offset_seconds: simOffset,
      });
      setSimModalOpen(false);
      triggerToast('Simulated incoming WhatsApp message!', 'success');
      await loadConversations(true);
      if (res.conversation_id) {
        setSelectedConvId(res.conversation_id);
        await loadThread(res.conversation_id, true, false);
      }
    } catch (err: any) {
      triggerToast(err?.message || 'Failed to simulate incoming message', 'error');
    } finally {
      setIsSimulating(false);
    }
  };

  const renderOutgoingTick = (msg: InboxTimelineMessage) => {
    if (msg.status === 'READ') {
      return (
        <span title="Read" className="inline-flex">
          <CheckCheck className="h-3.5 w-3.5 text-sky-400 shrink-0" />
        </span>
      );
    }
    if (msg.status === 'DELIVERED') {
      return (
        <span title="Delivered" className="inline-flex">
          <CheckCheck className="h-3.5 w-3.5 text-slate-400 shrink-0" />
        </span>
      );
    }
    if (msg.status === 'SENT' || msg.status === 'SUBMITTED') {
      return (
        <span title="Sent" className="inline-flex">
          <Check className="h-3.5 w-3.5 text-slate-400 shrink-0" />
        </span>
      );
    }
    if (msg.status === 'FAILED') {
      return (
        <span title={msg.failure_reason || 'Failed'} className="inline-flex">
          <AlertCircle className="h-3.5 w-3.5 text-rose-500 shrink-0" />
        </span>
      );
    }
    return <Clock className="h-3 w-3 text-slate-400 shrink-0" />;
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900 overflow-hidden h-[calc(100vh-11.5rem)] min-h-[560px] flex">
      {/* Left Pane: Conversation List */}
      <div
        className={`w-full lg:w-[360px] xl:w-[390px] border-r border-slate-200 dark:border-slate-800 flex flex-col shrink-0 ${selectedConvId ? 'hidden lg:flex' : 'flex'
          }`}
      >
        <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 space-y-2.5 bg-slate-50/70 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-emerald-600" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">WhatsApp Chats</h2>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                <Radio className="h-3 w-3" /> Live
              </span>
              <button
                type="button"
                onClick={() => setNewChatOpen(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2 py-1 text-[10px] font-bold text-blue-700 hover:bg-blue-100 dark:border-blue-900 dark:bg-blue-950/60 dark:text-blue-300"
              >
                <Plus className="h-3 w-3" />
                <span>New Chat</span>
              </button>
              {readiness?.effective_provider === 'mock' && (
                <button
                  type="button"
                  onClick={() => setSimModalOpen(true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-[10px] font-bold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-300"
                >
                  <FlaskConical className="h-3 w-3" />
                  <span>Simulate</span>
                </button>
              )}
            </div>
          </div>

          {readiness?.effective_provider === 'meta' && readiness?.meta_app_secret_configured === false && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-2 text-[11px] text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200 flex items-start gap-1.5">
              <ShieldAlert className="h-3.5 w-3.5 shrink-0 mt-0.5 text-rose-600" />
              <span>
                <strong>Meta App Secret missing:</strong> Configure <code className="font-mono">WHATSAPP_APP_SECRET</code> in Settings/Render so incoming replies aren&apos;t rejected with HTTP 403.
              </span>
            </div>
          )}

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, phone, category..."
              className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div className="flex flex-wrap gap-1">
            {(
              [
                ['all', 'All'],
                ['unread', 'Unread'],
                ['active_window', '24h Active'],
                ['expired_window', 'Expired'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilterMode(key)}
                className={`rounded-md px-2 py-1 text-[11px] font-bold transition ${filterMode === key
                  ? 'bg-blue-600 text-white'
                  : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                  }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
          {isLoadingList ? (
            <div className="p-8 text-center text-xs text-slate-400">Loading conversations...</div>
          ) : conversations.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400 space-y-2">
              <p className="font-semibold text-slate-700 dark:text-slate-200">
                No conversations match this view.
              </p>
              <p className="text-[11px] leading-relaxed">
                New customer replies &amp; WhatsApp Business App echoes sync live via Meta webhooks (<code className="font-mono">messages</code>, <code className="font-mono">smb_message_echoes</code>). Messages received on your phone before the webhook upgrade cannot be pulled retroactively by Meta.
              </p>
            </div>
          ) : (
            conversations.map((conv) => {
              const active = conv.id === selectedConvId;
              const convRemaining =
                conv.window_expires_unix && conv.is_window_open
                  ? Math.max(0, conv.window_expires_unix - nowUnix)
                  : 0;
              const convOpen = Boolean(conv.is_window_open && convRemaining > 0);

              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => setSelectedConvId(conv.id)}
                  className={`w-full text-left p-3.5 transition hover:bg-slate-50 dark:hover:bg-slate-800/50 ${active ? 'bg-blue-50/80 dark:bg-blue-950/30 border-l-4 border-l-blue-600' : ''
                    }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {conv.customer_name}
                        </span>
                        {conv.unread_count > 0 && (
                          <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-emerald-600 px-1 text-[10px] font-bold text-white shrink-0">
                            {conv.unread_count}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        +{conv.phone_number}
                      </div>
                    </div>

                    <div className="text-right shrink-0 space-y-1">
                      <div className="text-[10px] text-slate-400">
                        {formatIstTime(conv.last_message_at)}
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[9px] font-bold ${convOpen
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                          }`}
                      >
                        {convOpen ? '24h Open' : 'Expired'}
                      </span>
                    </div>
                  </div>

                  {conv.categories.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {conv.categories.slice(0, 2).map((cat) => (
                        <span
                          key={cat.id}
                          className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[9px] font-semibold text-slate-600 dark:text-slate-300"
                        >
                          {cat.name}
                        </span>
                      ))}
                      {conv.categories.length > 2 && (
                        <span className="text-[9px] text-slate-400">+{conv.categories.length - 2}</span>
                      )}
                    </div>
                  )}

                  <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300 truncate">
                    {conv.last_message_direction === 'OUTGOING' ? 'You: ' : ''}
                    {conv.last_message_preview || 'No messages yet'}
                  </p>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Right Pane: Active Chat Thread & 24h Window Controls */}
      <div
        className={`flex-1 flex flex-col min-w-0 bg-[#efeae2]/60 dark:bg-slate-950 ${selectedConvId ? 'flex' : 'hidden lg:flex'
          }`}
      >
        {!selectedConvId ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-500 dark:text-slate-400">
            <MessageSquare className="h-12 w-12 text-slate-300 dark:text-slate-700 mb-3" />
            <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200">
              Select a Customer Conversation
            </h3>
            <p className="mt-1 text-xs max-w-sm">
              View complete message history (incoming replies, manual replies, and campaign messages) and live 24-hour customer service window countdowns.
            </p>
          </div>
        ) : isLoadingThread || !activeConv ? (
          <div className="flex-1 flex items-center justify-center">
            <Loader2 className="h-7 w-7 animate-spin text-blue-600" />
          </div>
        ) : (
          <>
            {/* Sticky Chat Header */}
            <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setSelectedConvId(null)}
                  className="lg:hidden rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {activeConv.customer_name}
                    </h3>
                    <span className="rounded bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-xs font-mono font-semibold text-slate-700 dark:text-slate-200">
                      +{activeConv.phone_number}
                    </span>
                  </div>
                  {activeConv.categories.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {activeConv.categories.map((c) => (
                        <span
                          key={c.id}
                          className="rounded-full bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 px-2 py-0.5 text-[10px] font-semibold text-blue-700 dark:text-blue-300"
                        >
                          {c.name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* 24-Hour Window Status & Delete Chat */}
              <div className="flex items-center gap-2 shrink-0">
                {isWindowCurrentlyOpen ? (
                  <div className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300">
                    <Clock className="h-3.5 w-3.5" />
                    <span className="font-mono">{formatCountdown(liveRemainingSeconds)}</span>
                    <span className="font-medium">remaining</span>
                  </div>
                ) : (
                  <div className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-300">
                    <Lock className="h-3.5 w-3.5" />
                    <span>24-hour reply window expired</span>
                  </div>
                )}
                <button
                  type="button"
                  onClick={handleDeleteConversation}
                  disabled={isDeletingChat}
                  title="Delete chat from inbox"
                  className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300 transition"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{isDeletingChat ? 'Deleting...' : 'Delete Chat'}</span>
                </button>
              </div>
            </div>

            {/* Chronological Messages Thread */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {thread.messages.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500">
                  No messages in this conversation yet.
                </div>
              ) : (
                thread.messages.map((m) => {
                  const isIncoming = m.direction === 'INCOMING';
                  return (
                    <div
                      key={m.uid}
                      className={`flex ${isIncoming ? 'justify-start' : 'justify-end'}`}
                    >
                      <div
                        className={`max-w-[85%] sm:max-w-[70%] rounded-2xl px-3.5 py-2.5 shadow-xs border text-xs ${isIncoming
                          ? 'bg-white border-slate-200 text-slate-800 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100 rounded-tl-xs'
                          : 'bg-emerald-50 border-emerald-200 text-slate-900 dark:bg-emerald-950/60 dark:border-emerald-900 dark:text-slate-100 rounded-tr-xs'
                          }`}
                      >
                        {(m.campaign_name || m.template_name || m.source === 'MANUAL_REPLY' || m.source === 'APP_ECHO') && (
                          <div className="mb-1 flex items-center gap-1.5 text-[10px] font-bold text-slate-500 dark:text-slate-400">
                            {m.campaign_name && (
                              <span className="rounded bg-blue-100 dark:bg-blue-900/50 text-blue-700 dark:text-blue-300 px-1.5 py-0.5">
                                Campaign: {m.campaign_name}
                              </span>
                            )}
                            {m.template_name && !m.campaign_name && (
                              <span className="rounded bg-indigo-100 dark:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 px-1.5 py-0.5">
                                Template: {m.template_name}
                              </span>
                            )}
                            {m.source === 'APP_ECHO' && (
                              <span className="rounded bg-teal-100 dark:bg-teal-900/50 text-teal-700 dark:text-teal-300 px-1.5 py-0.5">
                                WhatsApp Business App
                              </span>
                            )}
                          </div>
                        )}

                        {/* Media Rendering */}
                        {m.media_proxy_url && !['audio', 'video', 'document'].includes(m.message_type) && (
                          <div className="mb-2">
                            <AuthImage
                              src={m.media_proxy_url}
                              alt={m.media_filename || 'WhatsApp image'}
                              className="max-h-56 rounded-lg object-cover border border-slate-200 dark:border-slate-700"
                            />
                          </div>
                        )}
                        {m.media_proxy_url && ['audio', 'video', 'document'].includes(m.message_type) && (
                          <div className="mb-2">
                            <AuthMedia
                              src={m.media_proxy_url}
                              mediaType={m.message_type}
                              mimeType={m.media_mime_type}
                              filename={m.media_filename}
                            />
                          </div>
                        )}

                        {m.message_type === 'location' && m.interactive_payload && (
                          <div className="mb-1.5 flex items-center gap-1.5 rounded-lg bg-slate-100 dark:bg-slate-900/60 px-2.5 py-1.5 text-[11px]">
                            <MapPin className="h-3.5 w-3.5 text-rose-500 shrink-0" />
                            <span>
                              {m.interactive_payload.name || m.interactive_payload.address || 'Shared Location'}{' '}
                              ({m.interactive_payload.latitude}, {m.interactive_payload.longitude})
                            </span>
                          </div>
                        )}

                        {m.content && (
                          <p className="whitespace-pre-wrap leading-relaxed">{m.content}</p>
                        )}

                        {m.status === 'FAILED' && m.failure_reason && (
                          <p className="mt-1.5 rounded bg-rose-100 dark:bg-rose-950/60 px-2 py-1 text-[10px] font-medium text-rose-700 dark:text-rose-300">
                            {m.failure_reason}
                          </p>
                        )}

                        <div className="mt-1.5 flex items-center justify-end gap-1 text-[10px] text-slate-400">
                          <span>{formatIstTime(m.timestamp)}</span>
                          {!isIncoming && renderOutgoingTick(m)}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Bottom Composer: Free-form inside 24h window OR Locked + Template Fallback when expired */}
            <div className="bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 p-3.5 space-y-3">
              {sendError && (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
                  <span>{sendError}</span>
                  <button type="button" onClick={() => setSendError(null)} className="text-[10px] font-bold underline">Dismiss</button>
                </div>
              )}
              {isWindowCurrentlyOpen ? (
                <form onSubmit={handleSendFreeformReply} className="flex items-end gap-2">
                  <textarea
                    rows={2}
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void handleSendFreeformReply(e);
                      }
                    }}
                    placeholder={`Reply to ${activeConv.customer_name} (+${activeConv.phone_number})...`}
                    className="flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs text-slate-900 focus:border-emerald-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white resize-none"
                  />
                  <button
                    type="submit"
                    disabled={isSendingReply || !replyText.trim()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-emerald-500 disabled:opacity-50 transition"
                  >
                    {isSendingReply ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                    <span>Send</span>
                  </button>
                </form>
              ) : (
                <div className="space-y-3">
                  {/* Locked Free-Form Notice */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                    <div className="flex items-center gap-2">
                      <Lock className="h-4 w-4 shrink-0 text-amber-600" />
                      <span>
                        <strong>24-hour reply window expired.</strong> Free-form replies are locked until the customer sends a new message. Send an approved WhatsApp template instead.
                      </span>
                    </div>
                  </div>

                  {/* Disabled Normal Input Preview */}
                  <div className="flex items-center gap-2 opacity-60">
                    <input
                      type="text"
                      disabled
                      value=""
                      placeholder="24-hour reply window expired — free-form reply disabled"
                      className="flex-1 rounded-xl border border-slate-200 bg-slate-100 px-3.5 py-2 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 cursor-not-allowed"
                    />
                    <button
                      type="button"
                      disabled
                      className="inline-flex items-center gap-1.5 rounded-xl bg-slate-300 dark:bg-slate-700 px-4 py-2 text-xs font-bold text-slate-500 cursor-not-allowed"
                    >
                      <Lock className="h-3.5 w-3.5" />
                      <span>Reply Locked</span>
                    </button>
                  </div>

                  {/* 1-on-1 Approved Template Fallback */}
                  <form
                    onSubmit={handleSendApprovedTemplate}
                    className="rounded-xl border border-blue-200 bg-blue-50/40 dark:border-blue-900/60 dark:bg-blue-950/20 p-3 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-800 dark:text-blue-300">
                        <FileText className="h-3.5 w-3.5" />
                        Send Approved WhatsApp Template (1-on-1)
                      </span>
                      {approvedTemplates.length === 0 && (
                        <span className="text-[11px] font-semibold text-rose-600">
                          No APPROVED templates synced yet
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <select
                        value={selectedTemplateId}
                        onChange={(e) => handleSelectTemplate(e.target.value)}
                        disabled={approvedTemplates.length === 0}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                      >
                        <option value="">Select an APPROVED template...</option>
                        {approvedTemplates.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.template_name} ({t.expected_body_count} var{t.expected_body_count === 1 ? '' : 's'})
                          </option>
                        ))}
                      </select>

                      {selectedTemplate && selectedTemplate.header_type === 'IMAGE' && (
                        <input
                          type="url"
                          required
                          value={headerImageUrl}
                          onChange={(e) => setHeaderImageUrl(e.target.value)}
                          placeholder="Image Header URL (https://...)"
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                        />
                      )}
                    </div>

                    {selectedTemplate && (
                      <div className="space-y-2">
                        <p className="rounded-lg bg-white/90 dark:bg-slate-900/70 p-2 text-[11px] text-slate-600 dark:text-slate-300 whitespace-pre-wrap border border-slate-200 dark:border-slate-800">
                          {selectedTemplate.body_text}
                        </p>
                        {selectedTemplate.expected_body_count > 0 && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {templateParams.map((val, idx) => (
                              <input
                                key={idx}
                                type="text"
                                required
                                value={val}
                                onChange={(e) => {
                                  const next = [...templateParams];
                                  next[idx] = e.target.value;
                                  setTemplateParams(next);
                                }}
                                placeholder={`Variable {{${idx + 1}}}`}
                                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                              />
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={
                          isSendingTemplate ||
                          !selectedTemplate ||
                          templateParams.some((p) => !p.trim()) ||
                          (selectedTemplate?.header_type === 'IMAGE' && !headerImageUrl.trim())
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-blue-500 disabled:opacity-50"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>{isSendingTemplate ? 'Sending Template...' : 'Send Approved Template'}</span>
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {/* Start / Open Chat with CRM Customer Modal */}
      <Modal
        isOpen={newChatOpen}
        onClose={() => setNewChatOpen(false)}
        title="Open Customer WhatsApp Thread"
        subtitle="Select any customer to view campaign/message history or send an approved template"
        maxWidth="md"
      >
        <div className="space-y-3">
          <input
            type="text"
            value={customerSearch}
            onChange={(e) => setCustomerSearch(e.target.value)}
            placeholder="Search customer name or phone..."
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
          <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800">
            {customerResults.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => void handleStartChatWithCustomer(c.id)}
                className="w-full flex items-center justify-between px-3 py-2.5 text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <span className="font-semibold text-slate-900 dark:text-white">{c.customer_name}</span>
                <span className="font-mono text-slate-500">+{c.normalized_phone}</span>
              </button>
            ))}
          </div>
        </div>
      </Modal>

      {/* Sandbox Incoming Reply Simulator Modal */}
      <Modal
        isOpen={simModalOpen}
        onClose={() => setSimModalOpen(false)}
        title="Simulate Incoming Customer Message (Sandbox)"
        subtitle="Test Inbox, media previews, unknown contact auto-create, and 24-hour window logic safely"
        maxWidth="md"
      >
        <form onSubmit={handleSimulateIncoming} className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">Customer WhatsApp Number *</label>
            <input
              type="text"
              required
              value={simPhone}
              onChange={(e) => setSimPhone(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">WhatsApp Profile Name</label>
            <input
              type="text"
              value={simName}
              onChange={(e) => setSimName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">Message Type</label>
              <select
                value={simType}
                onChange={(e) => setSimType(e.target.value as any)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                <option value="text">Text</option>
                <option value="image">Image</option>
                <option value="document">Document</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">Meta Timestamp</label>
              <select
                value={simOffset}
                onChange={(e) => setSimOffset(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                <option value={0}>Now (24h Window Open)</option>
                <option value={-86400}>24h Ago (Window Expired)</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">Message / Caption</label>
            <textarea
              rows={3}
              value={simMsg}
              onChange={(e) => setSimMsg(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setSimModalOpen(false)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold dark:border-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSimulating}
              className="rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              {isSimulating ? 'Simulating...' : 'Inject Incoming Webhook'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};