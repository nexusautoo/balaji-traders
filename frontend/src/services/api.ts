const isLocalHost =
  typeof window !== 'undefined' &&
  (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

const API_BASE = isLocalHost
  ? '/api'
  : (import.meta as any).env?.VITE_API_URL || 'https://balaji-traders-cr2r.onrender.com/api';

const TOKEN_STORAGE_KEY = 'bt_auth_token';

export function getAuthToken(): string | null {
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

// Client-side batch cache for instant switching between Monday–Saturday & Overflow
let overviewCache: any | null = null;
const batchRecipientsCache = new Map<string, any>();

export function invalidateBatchCache(batchDay?: string): void {
  overviewCache = null;
  if (batchDay) {
    batchRecipientsCache.delete(batchDay.toUpperCase());
  } else {
    batchRecipientsCache.clear();
  }
}

export function resolveApiUrl(path: string | null | undefined): string {
  if (!path) return '';
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  if (path.startsWith('/api')) {
    const baseWithoutApi = API_BASE.replace(/\/api$/, '');
    return `${baseWithoutApi}${path}`;
  }
  return path;
}

export class ApiError extends Error {
  status: number;
  data: any;

  constructor(message: string, status: number, data?: any) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const token = getAuthToken();

  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string>),
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  if (!(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }

  const method = (options.method || 'GET').toUpperCase();
  const maxAttempts = method === 'GET' ? 3 : 1;
  let response!: Response;
  let lastNetworkErr: any = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      response = await fetch(`${API_BASE}${endpoint}`, {
        ...options,
        headers,
      });
      if (method === 'GET' && [502, 503, 504].includes(response.status) && attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 2500));
        continue;
      }
      lastNetworkErr = null;
      break;
    } catch (err) {
      lastNetworkErr = err;
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 2500));
        continue;
      }
    }
  }

  if (lastNetworkErr) {
    throw lastNetworkErr;
  }

  if (response.status === 401 && !endpoint.includes('/auth/login')) {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem('bt_auth_user');
    invalidateBatchCache();
    if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
      window.location.href = '/login';
    }
  }

  const contentType = response.headers.get('content-type');
  let data: any = null;
  if (contentType?.includes('application/json')) {
    data = await response.json();
  } else {
    data = await response.text();
  }

  if (!response.ok) {
    const detail = data?.detail;
    const errorMsg =
      (typeof detail === 'string' ? detail : detail?.message) ||
      data?.message ||
      `Request failed with status ${response.status}`;
    throw new ApiError(errorMsg, response.status, data);
  }

  return data as T;
}

export const api = {
  // Auth
  login: (credentials: { username: string; password: string }) =>
    request<any>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(credentials),
    }),

  logout: () => request<any>('/auth/logout', { method: 'POST' }),

  getMe: () => request<any>('/auth/me'),

  changePassword: (data: { current_password: string; new_password: string }) =>
    request<any>('/auth/change-password', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  resetOwnerPassword: (newPassword: string) =>
    request<any>('/auth/admin/reset-owner-password', {
      method: 'POST',
      body: JSON.stringify({ new_password: newPassword }),
    }),

  // Weekday Customer Batches (6 x 150 + Overflow) with Cache
  getBatchesOverview: async (forceRefresh: boolean = false) => {
    if (!forceRefresh && overviewCache) {
      return overviewCache;
    }
    const data = await request<any>('/batches');
    overviewCache = data;
    return data;
  },

  getBatchRecipients: async (batchDay: string, options?: { signal?: AbortSignal; forceRefresh?: boolean }) => {
    const key = batchDay.toUpperCase();
    if (!options?.forceRefresh && batchRecipientsCache.has(key)) {
      return batchRecipientsCache.get(key);
    }
    const data = await request<any>(`/batches/${key}/recipients`, { signal: options?.signal });
    batchRecipientsCache.set(key, data);
    return data;
  },

  importBatchCustomers: async (formData: FormData) => {
    const res = await request<any>('/batches/import', {
      method: 'POST',
      body: formData,
    });
    invalidateBatchCache();
    return res;
  },

  swapOverflowCustomer: async (payload: { target_customer_id: number; overflow_customer_id: number }) => {
    const res = await request<any>('/batches/swap-unassigned', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    invalidateBatchCache();
    return res;
  },

  updateCustomerContact: async (customerId: number, payload: { mobile?: string; opt_out?: boolean }) => {
    const res = await request<any>(`/batches/customers/${customerId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    invalidateBatchCache();
    return res;
  },

  // Manual Campaigns & Media
  getCampaignReadiness: (hasImage: boolean = false, signal?: AbortSignal, templateName?: string) => {
    const params = new URLSearchParams();
    params.set('has_image', String(hasImage));
    if (templateName) params.set('template_name', templateName);
    return request<any>(`/campaigns/readiness?${params.toString()}`, { signal });
  },

  previewCampaignRecipients: (payload: {
    targeting_mode: 'CATEGORY' | 'ALL_OPTED_IN' | 'BATCH';
    category_ids?: number[];
    batch_day?: string;
  }) =>
    request<any>('/campaigns/preview-recipients', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  uploadCampaignImage: (formData: FormData) =>
    request<any>('/campaigns/media', {
      method: 'POST',
      body: formData,
    }),

  sendManualCampaign: async (payload: {
    batch_day?: string;
    targeting_mode?: 'CATEGORY' | 'ALL_OPTED_IN' | 'BATCH';
    category_ids?: number[];
    selected_customer_ids?: number[];
    excluded_customer_ids?: number[];
    template_id?: number;
    template_name?: string;
    template_params?: string[];
    header_image_url?: string;
    campaign_name?: string;
    message_text: string;
    media_id?: number | null;
    confirm_duplicate_week?: boolean;
    idempotency_key?: string;
  }) => {
    const headers: Record<string, string> = {};
    if (payload.idempotency_key) {
      headers['X-Idempotency-Key'] = payload.idempotency_key;
    }
    const res = await request<any>('/campaigns/send', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    invalidateBatchCache(payload.batch_day);
    return res;
  },

  getCampaignHistory: (batchDay?: string) => {
    const qs = batchDay ? `?batch_day=${encodeURIComponent(batchDay)}` : '';
    return request<any[]>(`/campaigns${qs}`);
  },

  getCampaignProgress: (campaignId: number, statusFilter?: string, search?: string) => {
    const params = new URLSearchParams();
    if (statusFilter) params.append('status_filter', statusFilter);
    if (search) params.append('search', search);
    const qs = params.toString() ? `?${params.toString()}` : '';
    return request<any>(`/campaigns/${campaignId}/progress${qs}`);
  },

  retryFailedCampaign: async (campaignId: number) => {
    const res = await request<any>(`/campaigns/${campaignId}/retry-failed`, { method: 'POST' });
    invalidateBatchCache();
    return res;
  },

  archiveCampaign: async (campaignId: number) => {
    const res = await request<any>(`/campaigns/${campaignId}/archive`, { method: 'POST' });
    invalidateBatchCache();
    return res;
  },

  simulateMockWebhooks: async (campaignId: number) => {
    const res = await request<any>(`/campaigns/${campaignId}/simulate-webhooks`, { method: 'POST' });
    invalidateBatchCache();
    return res;
  },

  // Templates
  getTemplates: () => request<any[]>('/templates'),

  updateTemplate: (id: number, data: any) =>
    request<any>(`/templates/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  // Notifications
  getNotifications: () => request<any[]>('/notifications'),

  markNotificationRead: (id: number) =>
    request<any>(`/notifications/${id}/read`, { method: 'PUT' }),

  // Settings (Super Admin + Portal Read-Only)
  getPortalSettings: () => request<any>('/settings/portal'),

  getSettings: () => request<any>('/settings'),

  getSettingsDiagnostics: () => request<any>('/settings/diagnostics'),

  getWebhookLogs: () => request<any[]>('/settings/webhook-logs'),

  downloadCustomerImportTemplate: async () => {
    const token = getAuthToken();
    const response = await fetch(`${API_BASE}/customers/import-template.xlsx`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!response.ok) {
      throw new ApiError('Failed to download sample Excel template', response.status);
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'Balaji_Customer_Import_Template.xlsx';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  },

  createDatabaseBackup: () =>
    request<any>('/settings/backup', { method: 'POST' }),

  updateSettings: (data: Record<string, string>) =>
    request<any>('/settings', {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  testMetaConnection: () =>
    request<any>('/settings/test-meta', { method: 'POST' }),

  syncMetaTemplates: () =>
    request<any>('/settings/sync-meta-templates', { method: 'POST' }),

  sendSingleTestMessage: (payload: {
    phone_number: string;
    message_text: string;
    media_id?: number | null;
  }) =>
    request<any>('/settings/test-send', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Customer Categories CRUD
  getCategories: () => request<any>('/categories'),

  createCategory: (payload: { name: string; description?: string; color?: string }) =>
    request<any>('/categories', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateCategory: (id: number, payload: { name?: string; description?: string; color?: string }) =>
    request<any>(`/categories/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteCategory: (id: number) =>
    request<any>(`/categories/${id}`, {
      method: 'DELETE',
    }),

  // Customers CRM & Auto-Sync
  getCustomers: (params?: {
    search?: string;
    category_id?: string;
    batch_day?: string;
    opt_in?: string;
    added_by_balaji?: boolean;
    page?: number;
    page_size?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params?.search) qs.set('search', params.search);
    if (params?.category_id) qs.set('category_id', params.category_id);
    if (params?.batch_day) qs.set('batch_day', params.batch_day);
    if (params?.opt_in) qs.set('opt_in', params.opt_in);
    if (params?.added_by_balaji) qs.set('added_by_balaji', 'true');
    if (params?.page) qs.set('page', String(params.page));
    if (params?.page_size) qs.set('page_size', String(params.page_size));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<any>(`/customers${suffix}`);
  },

  createCustomer: async (payload: {
    customer_name: string;
    mobile: string;
    business_name?: string;
    city?: string;
    notes?: string;
    category_ids: number[];
    marketing_opt_in: boolean;
    opt_in_source?: string;
  }) => {
    const res = await request<any>('/customers', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    invalidateBatchCache();
    return res;
  },

  updateCustomer: async (
    id: number,
    payload: {
      customer_name?: string;
      mobile?: string;
      business_name?: string;
      city?: string;
      notes?: string;
      category_ids?: number[];
      marketing_opt_in?: boolean;
      opt_in_source?: string;
    }
  ) => {
    const res = await request<any>(`/customers/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    invalidateBatchCache();
    return res;
  },

  deleteCustomer: async (id: number) => {
    const res = await request<any>(`/customers/${id}`, {
      method: 'DELETE',
    });
    invalidateBatchCache();
    return res;
  },

  bulkAssignCategories: async (payload: {
    category_ids: number[];
    mode: 'add' | 'replace';
    customer_ids?: number[];
    batch_day?: string;
    uncategorized_only?: boolean;
  }) => {
    const res = await request<any>('/customers/bulk-assign-categories', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    invalidateBatchCache();
    return res;
  },

  // WhatsApp Inbox
  getInboxUnreadCount: () => request<{ unread_count: number }>('/inbox/unread-count'),

  getInboxTemplates: () => request<any[]>('/inbox/templates'),

  getInboxConversations: (filterMode: string = 'all', search?: string) => {
    const qs = new URLSearchParams();
    qs.set('filter_mode', filterMode);
    if (search) qs.set('search', search);
    return request<any>(`/inbox/conversations?${qs.toString()}`);
  },

  openCustomerConversation: (customerId: number) =>
    request<{ conversation_id: number; phone_number: string }>(
      `/inbox/conversations/for-customer/${customerId}`,
      { method: 'POST' }
    ),

  deleteInboxConversation: (conversationId: number) =>
    request<{ success: boolean; deleted_conversation_id: number; message: string }>(
      `/inbox/conversations/${conversationId}`,
      { method: 'DELETE' }
    ),

  getInboxThread: (conversationId: number, markRead: boolean = true) =>
    request<any>(`/inbox/conversations/${conversationId}/messages?mark_read=${markRead}`),

  sendInboxReply: (conversationId: number, messageText: string) =>
    request<any>(`/inbox/conversations/${conversationId}/reply`, {
      method: 'POST',
      body: JSON.stringify({ message_text: messageText }),
    }),

  sendInboxTemplate: (
    conversationId: number,
    payload: {
      template_id: number;
      template_params?: string[];
      header_image_url?: string;
      media_id?: number | null;
      message_text?: string;
    }
  ) =>
    request<any>(`/inbox/conversations/${conversationId}/send-template`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  simulateIncomingMessage: (payload: {
    phone_number: string;
    profile_name?: string;
    message_type?: string;
    message_text?: string;
    timestamp_offset_seconds?: number;
  }) =>
    request<any>('/inbox/simulate-incoming', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Dashboard Summary & Message Reports & Excel Export
  getDashboardSummary: () => request<any>('/reports/dashboard-summary'),

  getMessageCredits: async () => request<any>('/reports/credits'),

  addMessageCreditTopup: async (payload: {
    amount_inr: number;
    note?: string;
    client_rate_per_msg?: number;
    meta_cost_per_msg?: number;
  }) =>
    request<any>('/reports/credits/topup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateMessageCreditRates: async (payload: {
    client_rate_per_msg: number;
    meta_cost_per_msg: number;
  }) =>
    request<any>('/reports/credits/rates', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteMessageCreditTopup: async (topupId: string) =>
    request<any>(`/reports/credits/topup/${encodeURIComponent(topupId)}`, {
      method: 'DELETE',
    }),

  getMessageReports: (params: {
    status_tab: string;
    date_from?: string;
    date_to?: string;
    campaign_id?: number;
    category_id?: number;
    search?: string;
    include_superseded?: boolean;
    page?: number;
    page_size?: number;
  }) => {
    const qs = new URLSearchParams();
    qs.set('status_tab', params.status_tab || 'ALL');
    if (params.date_from) qs.set('date_from', params.date_from);
    if (params.date_to) qs.set('date_to', params.date_to);
    if (params.campaign_id) qs.set('campaign_id', String(params.campaign_id));
    if (params.category_id) qs.set('category_id', String(params.category_id));
    if (params.search) qs.set('search', params.search);
    if (params.include_superseded) qs.set('include_superseded', 'true');
    if (params.page) qs.set('page', String(params.page));
    if (params.page_size) qs.set('page_size', String(params.page_size));
    return request<any>(`/reports/messages?${qs.toString()}`);
  },

  downloadMessageReportsExcel: async (params: {
    status_tab: string;
    date_from?: string;
    date_to?: string;
    campaign_id?: number;
    category_id?: number;
    search?: string;
    include_superseded?: boolean;
  }) => {
    const qs = new URLSearchParams();
    qs.set('status_tab', params.status_tab || 'ALL');
    if (params.date_from) qs.set('date_from', params.date_from);
    if (params.date_to) qs.set('date_to', params.date_to);
    if (params.campaign_id) qs.set('campaign_id', String(params.campaign_id));
    if (params.category_id) qs.set('category_id', String(params.category_id));
    if (params.search) qs.set('search', params.search);
    if (params.include_superseded) qs.set('include_superseded', 'true');

    const token = getAuthToken();
    const response = await fetch(`${API_BASE}/reports/messages/export?${qs.toString()}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!response.ok) {
      throw new ApiError('Failed to export Excel report', response.status);
    }

    const disposition = response.headers.get('Content-Disposition') || '';
    const match = disposition.match(/filename="?([^"]+)"?/i);
    const labelMap: Record<string, string> = {
      SENT: 'Sent',
      DELIVERED: 'Delivered',
      READ: 'Read',
      FAILED: 'Failed',
      ALL: 'All',
    };
    const todayIst = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const fallbackName = `Balaji_${labelMap[params.status_tab.toUpperCase()] || 'All'}_Messages_${todayIst}.xlsx`;
    const filename = match?.[1] || fallbackName;

    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    return filename;
  },
};