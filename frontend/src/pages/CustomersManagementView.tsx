import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../services/api';
import { useAuth } from '../contexts/useAuth';
import {
  CustomerCRMItem,
  CustomerCategory,
  CustomersListResponse,
} from '../types';
import { Modal } from '../components/Modal';
import {
  Users,
  Plus,
  Search,
  Edit3,
  Trash2,
  Tags,
  MessageSquare,
  Sparkles,
  CheckCircle2,
  Ban,
  ChevronLeft,
  ChevronRight,
  Layers,
  UploadCloud,
  Download,
} from 'lucide-react';

interface CustomersManagementViewProps {
  initialCategoryFilter?: string;
  initialAddedByBalaji?: boolean;
  onOpenConversation?: (conversationId: number) => void;
  onOpenLegacyBatches?: () => void;
  triggerToast: (msg: string, type?: 'success' | 'error') => void;
}

function normalizePhonePreview(raw: string): string {
  let cleaned = (raw || '').replace(/[^\d]/g, '').replace(/^0+/, '');
  if (cleaned.startsWith('910') && cleaned.length === 13) {
    cleaned = '91' + cleaned.slice(3);
  } else if (cleaned.length === 10) {
    cleaned = '91' + cleaned;
  }
  return cleaned;
}

export const CustomersManagementView: React.FC<CustomersManagementViewProps> = ({
  initialCategoryFilter = '',
  initialAddedByBalaji = false,
  onOpenConversation,
  onOpenLegacyBatches,
  triggerToast,
}) => {
  const { user } = useAuth();
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';

  const [data, setData] = useState<CustomersListResponse | null>(null);
  const [categories, setCategories] = useState<CustomerCategory[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState(initialCategoryFilter);
  const [batchFilter, setBatchFilter] = useState('');
  const [optInFilter, setOptInFilter] = useState('');
  const [addedByBalajiOnly, setAddedByBalajiOnly] = useState(initialAddedByBalaji);
  const [page, setPage] = useState(1);

  // Selection & Bulk Assign
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkCategoryIds, setBulkCategoryIds] = useState<number[]>([]);
  const [bulkMode, setBulkMode] = useState<'add' | 'replace'>('add');
  const [bulkScope, setBulkScope] = useState<'selected' | 'batch' | 'uncategorized'>('selected');
  const [bulkBatchDay, setBulkBatchDay] = useState('MONDAY');
  const [isBulkAssigning, setIsBulkAssigning] = useState(false);

  // Add / Edit Customer Modal
  const [formOpen, setFormOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<CustomerCRMItem | null>(null);
  const [custName, setCustName] = useState('');
  const [mobile, setMobile] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [city, setCity] = useState('');
  const [notes, setNotes] = useState('');
  const [formCategoryIds, setFormCategoryIds] = useState<number[]>([]);
  const [marketingOptIn, setMarketingOptIn] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<CustomerCRMItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Excel/CSV Smart Import Modal (nexus_admin)
  const [importOpen, setImportOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importCatIds, setImportCatIds] = useState<number[]>([]);
  const [importAssignBatches, setImportAssignBatches] = useState(false);
  const [isImporting, setIsImporting] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [custRes, catRes] = await Promise.all([
        api.getCustomers({
          search: search.trim() || undefined,
          category_id: categoryFilter || undefined,
          batch_day: batchFilter || undefined,
          opt_in: optInFilter || undefined,
          added_by_balaji: addedByBalajiOnly || undefined,
          page,
          page_size: 50,
        }),
        api.getCategories(),
      ]);
      setData(custRes);
      setCategories(catRes.categories || []);
    } catch (err: any) {
      triggerToast(err?.message || 'Failed to load customers', 'error');
    } finally {
      setIsLoading(false);
    }
  }, [search, categoryFilter, batchFilter, optInFilter, addedByBalajiOnly, page, triggerToast]);

  useEffect(() => {
    let active = true;
    const t = setTimeout(() => {
      if (active) void loadData();
    }, 0);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [loadData]);

  const openAddModal = () => {
    setEditingCustomer(null);
    setCustName('');
    setMobile('');
    setBusinessName('');
    setCity('');
    setNotes('');
    setFormCategoryIds(
      categoryFilter && /^\d+$/.test(categoryFilter) ? [Number(categoryFilter)] : []
    );
    setMarketingOptIn(true);
    setFormOpen(true);
  };

  const openEditModal = (c: CustomerCRMItem) => {
    setEditingCustomer(c);
    setCustName(c.customer_name);
    setMobile(c.normalized_phone || c.mobile);
    setBusinessName(c.business_name || '');
    setCity(c.city || '');
    setNotes(c.notes || '');
    setFormCategoryIds(c.category_ids || []);
    setMarketingOptIn(c.marketing_opt_in);
    setFormOpen(true);
  };

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      if (editingCustomer) {
        await api.updateCustomer(editingCustomer.id, {
          customer_name: custName.trim(),
          mobile: mobile.trim(),
          business_name: businessName.trim(),
          city: city.trim(),
          notes: notes.trim(),
          category_ids: formCategoryIds,
          marketing_opt_in: marketingOptIn,
        });
        triggerToast(`Updated '${custName.trim()}' — synced immediately!`, 'success');
      } else {
        await api.createCustomer({
          customer_name: custName.trim(),
          mobile: mobile.trim(),
          business_name: businessName.trim() || undefined,
          city: city.trim() || undefined,
          notes: notes.trim() || undefined,
          category_ids: formCategoryIds,
          marketing_opt_in: marketingOptIn,
        });
        triggerToast(`Added '${custName.trim()}' — live immediately in categories & campaigns!`, 'success');
      }
      setFormOpen(false);
      await loadData();
    } catch (err: any) {
      triggerToast(err?.message || 'Failed to save customer', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleOptIn = async (c: CustomerCRMItem) => {
    try {
      const next = !c.marketing_opt_in;
      await api.updateCustomer(c.id, { marketing_opt_in: next });
      triggerToast(
        next ? `${c.customer_name} opted in for campaigns.` : `${c.customer_name} opted out of campaigns.`,
        'success'
      );
      await loadData();
    } catch (err: any) {
      triggerToast(err?.message || 'Failed to update opt-in status', 'error');
    }
  };

  const handleDeleteCustomer = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      const res = await api.deleteCustomer(deleteTarget.id);
      triggerToast(res.message || 'Customer deleted.', 'success');
      setSelectedIds((prev) => prev.filter((x) => x !== deleteTarget.id));
      setDeleteTarget(null);
      await loadData();
    } catch (err: any) {
      triggerToast(err?.message || 'Failed to delete customer', 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleBulkAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (bulkCategoryIds.length === 0 && bulkMode !== 'replace') {
      triggerToast('Select at least one category to assign.', 'error');
      return;
    }
    setIsBulkAssigning(true);
    try {
      const res = await api.bulkAssignCategories({
        category_ids: bulkCategoryIds,
        mode: bulkMode,
        customer_ids: bulkScope === 'selected' ? selectedIds : undefined,
        batch_day: bulkScope === 'batch' ? bulkBatchDay : undefined,
        uncategorized_only: bulkScope === 'uncategorized',
      });
      triggerToast(res.message || 'Categories assigned!', 'success');
      setBulkModalOpen(false);
      setSelectedIds([]);
      await loadData();
    } catch (err: any) {
      triggerToast(err?.message || 'Bulk assignment failed', 'error');
    } finally {
      setIsBulkAssigning(false);
    }
  };

  const handleOpenChat = async (c: CustomerCRMItem) => {
    if (!onOpenConversation) return;
    try {
      const res = await api.openCustomerConversation(c.id);
      onOpenConversation(res.conversation_id);
    } catch (err: any) {
      triggerToast(err?.message || 'Cannot open WhatsApp chat for this customer', 'error');
    }
  };

  const handleExcelImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importFile) {
      triggerToast('Select an Excel (.xlsx/.xls) or CSV file first.', 'error');
      return;
    }
    setIsImporting(true);
    try {
      const formData = new FormData();
      formData.append('file', importFile);
      if (importCatIds.length > 0) {
        formData.append('category_ids', importCatIds.join(','));
      }
      formData.append('assign_to_weekday_batches', String(importAssignBatches));
      const res = await api.importBatchCustomers(formData);
      triggerToast(
        `Imported ${res.imported_count} new, categorized ${res.categorized_existing_count ?? 0} existing, auto-created ${res.auto_created_categories ?? 0} category(s).`,
        'success'
      );
      setImportOpen(false);
      setImportFile(null);
      setImportCatIds([]);
      await loadData();
    } catch (err: any) {
      triggerToast(err?.message || 'Excel import failed', 'error');
    } finally {
      setIsImporting(false);
    }
  };

  const items = data?.items || [];
  const allVisibleSelected = items.length > 0 && items.every((c) => selectedIds.includes(c.id));

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      const visSet = new Set(items.map((c) => c.id));
      setSelectedIds((prev) => prev.filter((id) => !visSet.has(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...items.map((c) => c.id)])));
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Users className="h-4 w-4 text-blue-600" />
            <span>Customers CRM ({data?.summary.total_customers ?? 0})</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Single shared customer database. Contacts added or categorized by Balaji Traders sync automatically to Nexus Admin campaigns.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isSuperAdmin && (
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300"
            >
              <UploadCloud className="h-3.5 w-3.5" />
              <span>Import Excel / CSV</span>
            </button>
          )}
          {isSuperAdmin && onOpenLegacyBatches && (
            <button
              type="button"
              onClick={onOpenLegacyBatches}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Layers className="h-3.5 w-3.5" />
              <span>Legacy Batch Swap</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setBulkScope(selectedIds.length > 0 ? 'selected' : isSuperAdmin ? 'batch' : 'uncategorized');
              setBulkCategoryIds([]);
              setBulkModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-bold text-blue-700 hover:bg-blue-100 dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-300"
          >
            <Tags className="h-3.5 w-3.5" />
            <span>
              {isSuperAdmin ? 'Bulk Assign Category' : 'Assign Categories'} {selectedIds.length > 0 ? `(${selectedIds.length})` : ''}
            </span>
          </button>
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-blue-500 transition"
          >
            <Plus className="h-4 w-4" />
            <span>Add Customer</span>
          </button>
        </div>
      </div>

      {/* Quick Summary Pills */}
      {data && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => { setCategoryFilter(''); setAddedByBalajiOnly(false); setOptInFilter(''); setPage(1); }}
            className={`rounded-full px-3 py-1 font-bold border transition ${
              !categoryFilter && !addedByBalajiOnly && !optInFilter
                ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900'
                : 'bg-white text-slate-600 border-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-700'
            }`}
          >
            All ({data.summary.total_customers})
          </button>
          <button
            type="button"
            onClick={() => { setCategoryFilter('uncategorized'); setPage(1); }}
            className={`rounded-full px-3 py-1 font-bold border transition ${
              categoryFilter === 'uncategorized'
                ? 'bg-amber-600 text-white border-amber-600'
                : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900'
            }`}
          >
            Uncategorized ({data.summary.uncategorized_count})
          </button>
          <button
            type="button"
            onClick={() => { setAddedByBalajiOnly((v) => !v); setPage(1); }}
            className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-bold border transition ${
              addedByBalajiOnly
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-indigo-50 text-indigo-800 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-900'
            }`}
          >
            <Sparkles className="h-3 w-3" />
            Added by Balaji ({data.summary.balaji_added_count})
          </button>
          <span className="rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 px-3 py-1 font-bold dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900">
            Opted-In: {data.summary.opted_in_count}
          </span>
          <span className="rounded-full bg-slate-100 text-slate-600 border border-slate-200 px-3 py-1 font-bold dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700">
            Opted-Out: {data.summary.opted_out_count}
          </span>
        </div>
      )}

      {/* Filters Row */}
      <div className={`grid grid-cols-1 sm:grid-cols-2 ${isSuperAdmin ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} gap-3 rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900`}>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder="Search name, phone, business, city..."
            className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => { setCategoryFilter(e.target.value); setPage(1); }}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
        >
          <option value="">All Categories</option>
          <option value="uncategorized">Uncategorized Only</option>
          {categories.map((c) => (
            <option key={c.id} value={String(c.id)}>
              {c.name} ({c.customer_count})
            </option>
          ))}
        </select>

        {isSuperAdmin && (
          <select
            value={batchFilter}
            onChange={(e) => { setBatchFilter(e.target.value); setPage(1); }}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          >
            <option value="">All Legacy Batches</option>
            <option value="MONDAY">Monday Batch</option>
            <option value="TUESDAY">Tuesday Batch</option>
            <option value="WEDNESDAY">Wednesday Batch</option>
            <option value="THURSDAY">Thursday Batch</option>
            <option value="FRIDAY">Friday Batch</option>
            <option value="SATURDAY">Saturday Batch</option>
            <option value="UNASSIGNED">New / Unassigned Batch</option>
          </select>
        )}

        <select
          value={optInFilter}
          onChange={(e) => { setOptInFilter(e.target.value); setPage(1); }}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
        >
          <option value="">All Opt-In Statuses</option>
          <option value="true">Marketing Opt-In: YES</option>
          <option value="false">Marketing Opt-Out: NO</option>
        </select>
      </div>

      {/* Customers Table */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden dark:border-slate-800 dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
              <tr>
                <th className="px-3 py-3 w-9">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAllVisible}
                    aria-label="Select all visible customers"
                  />
                </th>
                <th className="px-3 py-3 font-semibold">Customer</th>
                <th className="px-3 py-3 font-semibold">WhatsApp Number</th>
                <th className="px-3 py-3 font-semibold">Categories</th>
                <th className="px-3 py-3 font-semibold">Marketing Opt-In</th>
                <th className="px-3 py-3 font-semibold">Last Contact</th>
                <th className="px-3 py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    Loading customers...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    No customers match the current filters.
                  </td>
                </tr>
              ) : (
                items.map((c) => {
                  const checked = selectedIds.includes(c.id);
                  return (
                    <tr key={c.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40">
                      <td className="px-3 py-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            setSelectedIds((prev) =>
                              checked ? prev.filter((id) => id !== c.id) : [...prev, c.id]
                            );
                          }}
                        />
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-slate-900 dark:text-white">
                            {c.customer_name}
                          </span>
                          {c.added_by_balaji && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 dark:bg-indigo-950/70 px-2 py-0.5 text-[9px] font-extrabold text-indigo-700 dark:text-indigo-300">
                              New (Added by Balaji)
                            </span>
                          )}
                        </div>
                        {(c.business_name || c.city) && (
                          <div className="text-[11px] text-slate-500">
                            {[c.business_name, c.city].filter(Boolean).join(' • ')}
                          </div>
                        )}
                        {c.notes && (
                          <div className="text-[10px] text-slate-400 truncate max-w-[220px]" title={c.notes}>
                            {c.notes}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-mono">
                        <div>+{c.normalized_phone}</div>
                        {!c.is_phone_valid && (
                          <span className="text-[10px] text-rose-600 font-semibold">Invalid format</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        {c.categories.length === 0 ? (
                          <span className="inline-flex items-center rounded-full bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                            Uncategorized
                          </span>
                        ) : (
                          <div className="flex flex-wrap gap-1 max-w-xs">
                            {c.categories.map((cat) => (
                              <span
                                key={cat.id}
                                className="rounded-full bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 px-2 py-0.5 text-[10px] font-semibold text-blue-700 dark:text-blue-300"
                              >
                                {cat.name}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <button
                          type="button"
                          onClick={() => handleToggleOptIn(c)}
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold border transition ${
                            c.marketing_opt_in
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
                              : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800'
                          }`}
                        >
                          {c.marketing_opt_in ? (
                            <>
                              <CheckCircle2 className="h-3 w-3" /> Opted In
                            </>
                          ) : (
                            <>
                              <Ban className="h-3 w-3" /> Opted Out
                            </>
                          )}
                        </button>
                      </td>
                      <td className="px-3 py-2.5 text-[11px] text-slate-500 whitespace-nowrap">
                        {c.last_contact_at
                          ? new Date(c.last_contact_at).toLocaleDateString('en-IN', {
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric',
                            })
                          : '-'}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {onOpenConversation && c.is_phone_valid && (
                            <button
                              type="button"
                              onClick={() => handleOpenChat(c)}
                              title="Open WhatsApp Chat"
                              className="rounded-lg p-1.5 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                            >
                              <MessageSquare className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditModal(c)}
                            title="Edit customer"
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-blue-600 dark:hover:bg-slate-800 dark:hover:text-blue-400"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(c)}
                            title="Delete customer"
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {data && data.total_pages > 1 && (
          <div className="flex items-center justify-between border-t border-slate-200 dark:border-slate-800 px-4 py-3 text-xs text-slate-500">
            <span>
              Showing page <strong>{data.page}</strong> of <strong>{data.total_pages}</strong> ({data.total} matching)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-lg border border-slate-200 dark:border-slate-700 p-1.5 disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={page >= data.total_pages}
                onClick={() => setPage((p) => p + 1)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 p-1.5 disabled:opacity-40"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Add / Edit Customer Modal */}
      <Modal
        isOpen={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingCustomer ? 'Edit Customer' : 'Add New Customer'}
        subtitle="Normalized automatically to 91XXXXXXXXXX and synced immediately to Nexus Admin campaigns"
        maxWidth="lg"
      >
        <form onSubmit={handleSaveCustomer} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Customer Name *
              </label>
              <input
                type="text"
                required
                value={custName}
                onChange={(e) => setCustName(e.target.value)}
                placeholder="e.g. Sri Sai Photo Studio"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                WhatsApp Mobile Number *
              </label>
              <input
                type="text"
                required
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
                placeholder="e.g. 9876543210 or +91 98765 43210"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
              {mobile.trim() && (
                <p className="mt-1 text-[10px] font-mono text-slate-500">
                  Normalized: <strong>{normalizePhonePreview(mobile)}</strong>
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Business Name (Optional)
              </label>
              <input
                type="text"
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                City / Location (Optional)
              </label>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="e.g. Hyderabad"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Customer Categories (Multi-Select)
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 p-3 bg-slate-50/50 dark:bg-slate-800/40">
              {categories.map((cat) => {
                const active = formCategoryIds.includes(cat.id);
                return (
                  <label
                    key={cat.id}
                    className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs cursor-pointer transition ${
                      active
                        ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-200 font-semibold'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={active}
                      onChange={() => {
                        setFormCategoryIds((prev) =>
                          active ? prev.filter((id) => id !== cat.id) : [...prev, cat.id]
                        );
                      }}
                    />
                    <span className="truncate">{cat.name}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Notes (Optional)
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <label className="flex items-center gap-2.5 rounded-xl border border-slate-200 dark:border-slate-700 p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={marketingOptIn}
              onChange={(e) => setMarketingOptIn(e.target.checked)}
            />
            <div className="text-xs">
              <div className="font-bold text-slate-900 dark:text-white">
                Marketing Opt-In Enabled
              </div>
              <div className="text-[11px] text-slate-500">
                Include this customer in promotional WhatsApp campaigns from Nexus Admin.
              </div>
            </div>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold dark:border-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="rounded-lg bg-blue-600 px-5 py-2 text-xs font-bold text-white hover:bg-blue-500 disabled:opacity-50"
            >
              {isSaving ? 'Saving...' : editingCustomer ? 'Save Changes' : 'Add Customer'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Bulk Assign Categories Modal */}
      <Modal
        isOpen={bulkModalOpen}
        onClose={() => setBulkModalOpen(false)}
        title="Bulk Assign Customer Categories"
        subtitle="Quickly categorize selected customers, uncategorized contacts, or legacy weekday batches"
        maxWidth="md"
      >
        <form onSubmit={handleBulkAssign} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Target Customers
            </label>
            <select
              value={bulkScope}
              onChange={(e) => setBulkScope(e.target.value as any)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            >
              <option value="selected" disabled={selectedIds.length === 0}>
                Selected Rows ({selectedIds.length})
              </option>
              <option value="batch">Entire Legacy Weekday Batch</option>
              <option value="uncategorized">All Uncategorized Customers ({data?.summary.uncategorized_count ?? 0})</option>
            </select>
          </div>

          {bulkScope === 'batch' && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Select Legacy Weekday Batch
              </label>
              <select
                value={bulkBatchDay}
                onChange={(e) => setBulkBatchDay(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                <option value="MONDAY">Monday Batch</option>
                <option value="TUESDAY">Tuesday Batch</option>
                <option value="WEDNESDAY">Wednesday Batch</option>
                <option value="THURSDAY">Thursday Batch</option>
                <option value="FRIDAY">Friday Batch</option>
                <option value="SATURDAY">Saturday Batch</option>
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Assignment Mode
            </label>
            <select
              value={bulkMode}
              onChange={(e) => setBulkMode(e.target.value as any)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            >
              <option value="add">Add to existing categories</option>
              <option value="replace">Replace existing categories</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Categories to Assign
            </label>
            <div className="grid grid-cols-1 gap-1.5 max-h-48 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 p-2.5">
              {categories.map((cat) => {
                const active = bulkCategoryIds.includes(cat.id);
                return (
                  <label key={cat.id} className="flex items-center gap-2 text-xs cursor-pointer p-1">
                    <input
                      type="checkbox"
                      checked={active}
                      onChange={() => {
                        setBulkCategoryIds((prev) =>
                          active ? prev.filter((id) => id !== cat.id) : [...prev, cat.id]
                        );
                      }}
                    />
                    <span>{cat.name}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setBulkModalOpen(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold dark:border-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isBulkAssigning || (bulkScope === 'selected' && selectedIds.length === 0)}
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-500 disabled:opacity-50"
            >
              {isBulkAssigning ? 'Assigning...' : 'Apply Categories'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Smart Excel / CSV Import Modal (nexus_admin) */}
      <Modal
        isOpen={importOpen}
        onClose={() => setImportOpen(false)}
        title="Import Excel / CSV with Auto-Categorization"
        subtitle="Automatically reads Category columns OR applies your selected categories to all uploaded rows"
        maxWidth="lg"
      >
        <form onSubmit={handleExcelImportSubmit} className="space-y-4">
          <div className="rounded-xl border border-blue-200 bg-blue-50/50 dark:border-blue-900/60 dark:bg-blue-950/20 p-3.5 text-xs text-slate-700 dark:text-slate-300 space-y-2">
            <p className="font-bold text-blue-900 dark:text-blue-200">How Excel Categorization Works:</p>
            <ul className="list-disc pl-4 space-y-1 text-[11px]">
              <li>
                <strong>Automatic via Excel column:</strong> Add a <code className="font-mono font-bold">Category</code> column (comma-separated for multiple categories, e.g. <em>Fujifilm Processing Chemicals, Regular Customers</em>). Missing categories are created and assigned automatically.
              </li>
              <li>
                <strong>Raw Tally / Uncategorized Excel:</strong> Pick default categories below to auto-assign every customer in this Excel file immediately on upload.
              </li>
            </ul>
            <button
              type="button"
              onClick={() => void api.downloadCustomerImportTemplate()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 bg-white dark:bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-blue-700 dark:text-blue-300 hover:bg-blue-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download Sample Excel Template (.xlsx)</span>
            </button>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Select Excel or CSV File *
            </label>
            <input
              type="file"
              required
              accept=".xlsx,.xls,.csv"
              onChange={(e) => setImportFile(e.target.files?.[0] || null)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Also Auto-Assign These Categories to Every Row in This File (Optional)
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 p-2.5 bg-slate-50/50 dark:bg-slate-800/40">
              {categories.map((cat) => {
                const active = importCatIds.includes(cat.id);
                return (
                  <label key={cat.id} className="flex items-center gap-2 text-xs cursor-pointer p-1">
                    <input
                      type="checkbox"
                      checked={active}
                      onChange={() => {
                        setImportCatIds((prev) =>
                          active ? prev.filter((id) => id !== cat.id) : [...prev, cat.id]
                        );
                      }}
                    />
                    <span className="truncate">{cat.name}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={importAssignBatches}
              onChange={(e) => setImportAssignBatches(e.target.checked)}
            />
            <span>Also fill any open slots in Legacy Monday–Saturday batches (keep unchecked for category-only import)</span>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setImportOpen(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold dark:border-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isImporting}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              <UploadCloud className="h-3.5 w-3.5" />
              <span>{isImporting ? 'Importing...' : 'Upload & Auto-Categorize'}</span>
            </button>
          </div>
        </form>
      </Modal>

      {/* Delete Customer Confirmation */}
      <Modal
        isOpen={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        title="Delete Customer"
        maxWidth="sm"
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Delete <strong>{deleteTarget?.customer_name}</strong> (+{deleteTarget?.normalized_phone})? They will be immediately excluded from all future Nexus Admin campaigns.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold dark:border-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleDeleteCustomer}
              disabled={isDeleting}
              className="rounded-lg bg-rose-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-rose-500 disabled:opacity-50"
            >
              {isDeleting ? 'Deleting...' : 'Confirm Delete'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
