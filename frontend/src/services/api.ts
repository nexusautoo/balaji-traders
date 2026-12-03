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

  const response = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers,
  });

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
  getCampaignReadiness: (hasImage: boolean = false, signal?: AbortSignal) =>
    request<any>(`/campaigns/readiness?has_image=${hasImage}`, { signal }),

  uploadCampaignImage: (formData: FormData) =>
    request<any>('/campaigns/media', {
      method: 'POST',
      body: formData,
    }),

  sendManualCampaign: async (payload: {
    batch_day: string;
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

  // Settings (Super Admin)
  getSettings: () => request<any>('/settings'),

  getSettingsDiagnostics: () => request<any>('/settings/diagnostics'),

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
};
