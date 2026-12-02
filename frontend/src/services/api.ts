const API_BASE = (import.meta as any).env?.VITE_API_URL || '/api';

class ApiError extends Error {
  status: number;
  data: any;

  constructor(message: string, status: number, data?: any) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

async function request<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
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

  if (response.status === 401) {
    if (!endpoint.includes('/auth/login')) {
      localStorage.removeItem('bt_auth_token');
      localStorage.removeItem('bt_auth_user');
      window.location.href = '/';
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
    const errorMsg =
      data?.detail ||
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

  changePassword: (data: any) =>
    request<any>('/auth/change-password', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  resetOwnerPassword: (newPassword: string) =>
    request<any>('/auth/admin/reset-owner-password', {
      method: 'POST',
      body: JSON.stringify({ new_password: newPassword }),
    }),

  // Customers
  getCustomers: (params?: {
    search?: string;
    status?: string;
    has_outstanding?: boolean;
    skip?: number;
    limit?: number;
  }) => {
    const query = new URLSearchParams();

    if (params?.search) query.append('search', params.search);
    if (params?.status) query.append('status', params.status);

    if (params?.has_outstanding !== undefined) {
      query.append('has_outstanding', String(params.has_outstanding));
    }

    if (params?.skip) query.append('skip', String(params.skip));
    if (params?.limit) query.append('limit', String(params.limit));

    return request<any[]>(`/customers?${query.toString()}`);
  },

  getCustomer: (id: number) => request<any>(`/customers/${id}`),

  createCustomer: (data: any) =>
    request<any>('/customers', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  updateCustomer: (id: number, data: any) =>
    request<any>(`/customers/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  // Invoices
  getInvoices: (params?: {
    search?: string;
    status?: string;
    customer_id?: number;
    skip?: number;
    limit?: number;
  }) => {
    const query = new URLSearchParams();

    if (params?.search) query.append('search', params.search);
    if (params?.status) query.append('status', params.status);

    if (params?.customer_id) {
      query.append('customer_id', String(params.customer_id));
    }

    if (params?.skip) query.append('skip', String(params.skip));
    if (params?.limit) query.append('limit', String(params.limit));

    return request<any[]>(`/invoices?${query.toString()}`);
  },

  createInvoice: (data: any) =>
    request<any>('/invoices', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  // Tally
  previewTallyFile: (formData: FormData) =>
    request<any>('/tally/preview', {
      method: 'POST',
      body: formData,
    }),

  confirmTallyImport: (data: any) =>
    request<any>('/tally/confirm', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  getTallyHistory: () => request<any[]>('/tally/history'),

  // Messages
  getMessages: (params?: {
    customer_id?: number;
    status?: string;
    message_type?: string;
    search?: string;
  }) => {
    const query = new URLSearchParams();

    if (params?.customer_id) {
      query.append('customer_id', String(params.customer_id));
    }

    if (params?.status) query.append('status', params.status);
    if (params?.message_type) query.append('message_type', params.message_type);
    if (params?.search) query.append('search', params.search);

    return request<any[]>(`/messages?${query.toString()}`);
  },

  sendSingleStatement: (customerId: number) =>
    request<any>('/messages/send-statement', {
      method: 'POST',
      body: JSON.stringify({ customer_id: customerId }),
    }),

  // Campaigns
  getCampaigns: () => request<any[]>('/campaigns'),

  getCampaignUsage: () => request<any>('/campaigns/usage'),

  createCampaign: (data: any) =>
    request<any>('/campaigns', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  approveCampaign: (id: number) =>
    request<any>(`/campaigns/${id}/approve`, {
      method: 'POST',
    }),

  dispatchCampaign: (id: number) =>
    request<any>(`/campaigns/${id}/dispatch`, {
      method: 'POST',
    }),

  grantExtraCampaigns: (data: {
    extra_campaigns: number;
    amount_charged: number;
    notes: string;
  }) =>
    request<any>('/campaigns/grant', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  // Festivals
  getFestivals: () => request<any[]>('/festivals'),

  createFestival: (data: any) =>
    request<any>('/festivals', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  dispatchFestival: (id: number) =>
    request<any>(`/festivals/${id}/dispatch`, {
      method: 'POST',
    }),

  // Templates
  getTemplates: () => request<any[]>('/templates'),

  createTemplate: (data: any) =>
    request<any>('/templates', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  updateTemplate: (id: number, data: any) =>
    request<any>(`/templates/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  // Automation
  getAutomationStatus: () => request<any>('/automation/status'),

  triggerMonday: (dryRun: boolean = false, force: boolean = false) =>
    request<any>(
      `/automation/trigger-monday?dry_run=${dryRun}&force=${force}`,
      { method: 'POST' }
    ),

  getAutomationJobs: () => request<any[]>('/automation/jobs'),

  // Analytics
  getAdminAnalytics: () => request<any>('/analytics/admin'),

  getOwnerAnalytics: () => request<any>('/analytics/owner'),

  // Billing
  getBillingRecords: () => request<any[]>('/billing'),

  getBillingConfig: () => request<any>('/billing/config'),

  updateBillingRecord: (id: number, data: any) =>
    request<any>(`/billing/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  // Notifications
  getNotifications: () => request<any[]>('/notifications'),

  markNotificationRead: (id: number) =>
    request<any>(`/notifications/${id}/read`, {
      method: 'PUT',
    }),

  // Audit
  getAuditLogs: () => request<any[]>('/audit'),

  // Settings
  getSettings: () => request<any>('/settings'),

  getSettingsDiagnostics: () => request<any>('/settings/diagnostics'),

  createDatabaseBackup: () =>
    request<any>('/settings/backup', {
      method: 'POST',
    }),

  updateSettings: (data: any) =>
    request<any>('/settings', {
      method: 'PUT',
      body: JSON.stringify(data),
    }),
};