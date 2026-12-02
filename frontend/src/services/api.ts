const isLocalHost =
  typeof window !== 'undefined' &&
  (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

const API_BASE = isLocalHost
  ? '/api'
  : (import.meta as any).env?.VITE_API_URL || 'https://balaji-traders-cr2r.onrender.com/api';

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
  const token = localStorage.getItem('bt_auth_token');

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
    localStorage.removeItem('bt_auth_token');
    localStorage.removeItem('bt_auth_user');
    window.location.href = '/';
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

  // Weekday Customer Batches (6 x 150)
  getBatchesOverview: () => request<any>('/batches'),

  getBatchRecipients: (batchDay: string) => request<any>(`/batches/${batchDay}/recipients`),

  importBatchCustomers: (formData: FormData) =>
    request<any>('/batches/import', {
      method: 'POST',
      body: formData,
    }),

  // Manual Campaigns & Media
  getCampaignReadiness: (hasImage: boolean = false) =>
    request<any>(`/campaigns/readiness?has_image=${hasImage}`),

  uploadCampaignImage: (formData: FormData) =>
    request<any>('/campaigns/media', {
      method: 'POST',
      body: formData,
    }),

  sendManualCampaign: (payload: {
    batch_day: string;
    campaign_name?: string;
    message_text: string;
    media_id?: number | null;
    confirm_duplicate_week?: boolean;
  }) =>
    request<any>('/campaigns/send', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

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

  retryFailedCampaign: (campaignId: number) =>
    request<any>(`/campaigns/${campaignId}/retry-failed`, { method: 'POST' }),

  simulateMockWebhooks: (campaignId: number) =>
    request<any>(`/campaigns/${campaignId}/simulate-webhooks`, { method: 'POST' }),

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
