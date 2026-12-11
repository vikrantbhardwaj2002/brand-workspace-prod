import React, { useEffect, useMemo, useState } from "react";
import { createCategory, createService, getAllServices, getCategories } from "../utils/api";
import { toastError, toastSuccess } from "../utils/toast";
import Pagination, { usePagination, useVisibleRows } from "../components/Pagination";
import { SortableTh, useTableSort } from "../components/SortableHeader";

const INPUT_CLASS = "h-[35px] rounded-lg border border-slate-200 px-3 text-xs text-slate-700 outline-none transition placeholder:text-slate-400 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10";
const PRIMARY_BUTTON = "inline-flex h-[34px] items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 text-[11px] font-bold text-white shadow-sm transition hover:bg-brand-700 focus:outline-none focus:ring-4 focus:ring-brand-500/15";
const SECONDARY_BUTTON = "inline-flex h-[34px] items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-[11px] font-bold text-brand-700 transition hover:border-brand-200 hover:bg-brand-50";

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function AuditCell({ value }) {
  return <span className="text-[10px] text-slate-500">{value || "—"}</span>;
}

export default function CategoriesServices() {
  const [categories, setCategories] = useState([]);
  const [services, setServices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedCategoryId, setSelectedCategoryId] = useState("all");
  const [search, setSearch] = useState("");
  // dialog: null | "category" | "service"
  const [dialog, setDialog] = useState(null);
  const [form, setForm] = useState({});
  const [formError, setFormError] = useState(""); // form checks only; API results are shown as toasts
  const [saving, setSaving] = useState(false);

  async function load() {
    setLoading(true);
    setError("");
    try {
      const [categoryRows, serviceRows] = await Promise.all([getCategories(), getAllServices()]);
      setCategories(categoryRows);
      setServices(serviceRows);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Categories and services could not be loaded.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);

  useEffect(() => {
    if (!dialog) return undefined;
    const handleKeyDown = (event) => { if (event.key === "Escape" && !saving) closeDialog(); };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [dialog, saving]);

  const visibleServices = useMemo(() => {
    const term = search.trim().toLowerCase();
    return services.filter((service) =>
      (selectedCategoryId === "all" || service.category_id === selectedCategoryId) &&
      (!term || [service.service_name, service.category, service.remarks].some((v) => String(v ?? "").toLowerCase().includes(term)))
    );
  }, [services, selectedCategoryId, search]);
  // 10 rows a page (client side); back to page 1 when the search changes.
  // Click a column name to sort (Status sorts Active / Inactive); sorted before paging.
  const serviceSort = useTableSort(visibleServices, (service, key) =>
    key === "is_active" ? (service.is_active ? "Active" : "Inactive") : service[key]);
  const pager = usePagination(serviceSort.sortedRows, (service) => service.id);
  const scroll = useVisibleRows([pager.pageRows, loading]); // 5 rows in view, the other 5 scroll

  const selectedCategory = categories.find((category) => category.id === selectedCategoryId);

  function openDialog(type) {
    setDialog(type);
    setForm(type === "category"
      ? { name: "", remarks: "" }
      : { category_id: selectedCategory ? String(selectedCategory.id) : "", service_name: "", remarks: "" });
    setFormError("");
  }

  function closeDialog() {
    setDialog(null);
    setForm({});
    setFormError("");
  }

  function updateField(key, value) {
    setForm((current) => ({ ...current, [key]: value }));
    setFormError("");
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (saving) return;
    if (dialog === "category" && !String(form.name ?? "").trim()) { setFormError("Category name is required."); return; }
    if (dialog === "service" && !form.category_id) { setFormError("Select a category."); return; }
    if (dialog === "service" && !String(form.service_name ?? "").trim()) { setFormError("Service name is required."); return; }

    setSaving(true); // locks every field until the API answers
    setFormError("");
    try {
      if (dialog === "category") {
        const created = await createCategory(form);
        setCategories((current) => [...current, created]);
        setSelectedCategoryId(created.id);
        toastSuccess(`Category "${created.name}" added. Add its services next.`);
      } else {
        const created = await createService(form);
        setServices((current) => [...current, created]);
        setCategories((current) => current.map((category) =>
          category.id === created.category_id ? { ...category, service_count: category.service_count + 1 } : category));
        toastSuccess(`Service "${created.service_name}" added to ${created.category}.`);
      }
      closeDialog(); // success → close and reset the form
    } catch (saveError) {
      toastError(saveError, "Could not be saved."); // failure → keep the form as typed
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="mx-auto min-h-[calc(100vh-155px)] w-full max-w-[1500px] px-3 py-4 text-ink-800 sm:px-4 md:px-[2.5%] md:py-6">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-500">Workspace directory</div>
          <h1 className="mb-1 mt-1 text-[18px] font-bold tracking-[-0.3px] text-ink-800 md:text-[20px]">Categories &amp; Services</h1>
          <p className="m-0 max-w-[720px] text-xs leading-relaxed text-slate-500">Create the categories and services used in the campaign Category and Services dropdowns.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => openDialog("category")} className={SECONDARY_BUTTON}>
            <span className="text-base leading-none">+</span> Add Category
          </button>
          <button type="button" onClick={() => openDialog("service")} className={PRIMARY_BUTTON} disabled={!categories.length}>
            <span className="text-base leading-none">+</span> Add Service
          </button>
        </div>
      </div>

      {error && <div className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-700" role="alert">{error}</div>}

      {loading ? (
        <div className="rounded-[14px] border border-slate-200 bg-white px-5 py-9 text-center text-[11px] text-slate-500">Loading categories…</div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
          {/* Categories */}
          <section className="overflow-hidden rounded-[14px] border border-slate-200 bg-white shadow-[0_4px_18px_rgba(37,33,58,0.035)]">
            <div className="border-b border-slate-100 px-4 py-4">
              <div className="text-[13px] font-bold text-slate-700">Categories</div>
              <div className="mt-1 text-[10px] text-slate-500">{categories.length} {categories.length === 1 ? "category" : "categories"}</div>
            </div>
            <nav className="max-h-[560px] overflow-y-auto p-2" aria-label="Categories">
              {[{ id: "all", name: "All categories", service_count: services.length }, ...categories].map((category) => {
                const active = selectedCategoryId === category.id;
                return (
                  <button
                    key={category.id}
                    type="button"
                    onClick={() => setSelectedCategoryId(category.id)}
                    aria-current={active ? "true" : undefined}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-[11px] transition ${active ? "bg-brand-50 font-bold text-brand-700" : "text-slate-600 hover:bg-slate-50"}`}
                  >
                    <span className="truncate">{category.name}</span>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[9px] font-bold ${active ? "bg-white text-brand-700" : "bg-slate-100 text-slate-500"}`}>{category.service_count}</span>
                  </button>
                );
              })}
            </nav>
          </section>

          {/* Services */}
          <section className="min-w-0 overflow-hidden rounded-[14px] border border-slate-200 bg-white shadow-[0_4px_18px_rgba(37,33,58,0.035)]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-4 sm:px-5">
              <div>
                <div className="text-[13px] font-bold text-slate-700">{selectedCategory ? `Services in ${selectedCategory.name}` : "All services"}</div>
                <div className="mt-1 text-[10px] text-slate-500">
                  {visibleServices.length} {visibleServices.length === 1 ? "service" : "services"}
                  {selectedCategory?.remarks ? ` · ${selectedCategory.remarks}` : ""}
                </div>
              </div>
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search service…"
                aria-label="Search services"
                className="h-[34px] w-full rounded-lg border border-slate-200 bg-white px-3 text-[11px] text-slate-700 outline-none transition placeholder:text-slate-400 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10 sm:w-[260px]"
              />
            </div>

            <div ref={scroll.ref} style={scroll.style} className="overflow-x-auto">
              <table className="w-full min-w-[900px] border-collapse whitespace-nowrap text-left text-[11px]">
                <thead>
                  <tr className="bg-slate-50 text-[9px] font-bold uppercase tracking-[0.045em] text-slate-500 [&>th]:sticky [&>th]:top-0 [&>th]:z-10 [&>th]:bg-slate-50">
                    <SortableTh sortKey="service_name" sort={serviceSort.sort} onToggle={serviceSort.toggle} className="px-4 py-3.5">Service</SortableTh>
                    <SortableTh sortKey="category" sort={serviceSort.sort} onToggle={serviceSort.toggle} className="px-4 py-3.5">Category</SortableTh>
                    <SortableTh sortKey="is_active" sort={serviceSort.sort} onToggle={serviceSort.toggle} className="px-4 py-3.5">Status</SortableTh>
                    <SortableTh sortKey="remarks" sort={serviceSort.sort} onToggle={serviceSort.toggle} className="px-4 py-3.5">Remarks</SortableTh>
                    <SortableTh sortKey="created_at" sort={serviceSort.sort} onToggle={serviceSort.toggle} className="px-4 py-3.5">Created At</SortableTh>
                    <SortableTh sortKey="created_by" sort={serviceSort.sort} onToggle={serviceSort.toggle} className="px-4 py-3.5">Created By</SortableTh>
                    <SortableTh sortKey="modified_at" sort={serviceSort.sort} onToggle={serviceSort.toggle} className="px-4 py-3.5">Modified At</SortableTh>
                    <SortableTh sortKey="modified_by" sort={serviceSort.sort} onToggle={serviceSort.toggle} className="px-4 py-3.5">Modified By</SortableTh>
                  </tr>
                </thead>
                <tbody>
                  {visibleServices.length === 0 && (
                    <tr className="border-t border-slate-100">
                      <td colSpan={8} className="px-5 py-10 text-center">
                        <div className="text-[12px] font-semibold text-slate-600">No services found</div>
                        <p className="mt-1 text-[10px] text-slate-400">{selectedCategory ? "Add the first service to this category." : "Add a service or change your search."}</p>
                      </td>
                    </tr>
                  )}
                  {pager.pageRows.map((service) => (
                    <tr key={service.id} className="border-t border-slate-100 text-slate-600 transition hover:bg-slate-50/80">
                      <td className="px-4 py-3.5 font-bold text-slate-700">{service.service_name}</td>
                      <td className="px-4 py-3.5">{service.category}</td>
                      <td className="px-4 py-3.5">
                        <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[9px] font-bold ${service.is_active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                          {service.is_active ? "Active" : "Inactive"}
                        </span>
                      </td>
                      <td className="max-w-[220px] truncate px-4 py-3.5" title={service.remarks}>{service.remarks || "—"}</td>
                      <td className="px-4 py-3.5"><AuditCell value={formatDate(service.created_at)} /></td>
                      <td className="px-4 py-3.5"><AuditCell value={service.created_by} /></td>
                      <td className="px-4 py-3.5"><AuditCell value={formatDate(service.modified_at)} /></td>
                      <td className="px-4 py-3.5"><AuditCell value={service.modified_by} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination pager={pager} label="services" />
          </section>
        </div>
      )}

      {dialog && (
        <div
          className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-950/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
          onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) closeDialog(); }}
        >
          <section role="dialog" aria-modal="true" aria-labelledby="catalog-dialog-title" className="flex max-h-[92dvh] w-full max-w-[520px] flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
            <header className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
              <div>
                <h2 id="catalog-dialog-title" className="text-[15px] font-bold text-slate-800">{dialog === "category" ? "Add Category" : "Add Service"}</h2>
                <p className="mt-1 text-[10px] text-slate-500">
                  {dialog === "category" ? "New categories appear in the campaign Category dropdown." : "New services appear under their category in the campaign Services dropdown."}
                </p>
              </div>
              <button type="button" onClick={closeDialog} disabled={saving} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50" aria-label="Close dialog">×</button>
            </header>

            <form onSubmit={handleSubmit} aria-busy={saving} className="min-h-0 overflow-y-auto">
             <fieldset className="form-lock" disabled={saving}>
              <div className="grid grid-cols-1 gap-4 px-5 py-5">
                {dialog === "category" ? (
                  <label className="flex flex-col gap-1.5">
                    <span className="text-[11px] font-semibold text-slate-600">Category Name <span className="text-rose-600">*</span></span>
                    <input autoFocus value={form.name} onChange={(event) => updateField("name", event.target.value)} maxLength={100} placeholder="e.g. Hair Care" className={INPUT_CLASS} />
                  </label>
                ) : (
                  <>
                    <label className="flex flex-col gap-1.5">
                      <span className="text-[11px] font-semibold text-slate-600">Category <span className="text-rose-600">*</span></span>
                      <select value={form.category_id} onChange={(event) => updateField("category_id", event.target.value)} className={`${INPUT_CLASS} bg-white`}>
                        <option value="">Select category</option>
                        {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                      </select>
                    </label>
                    <label className="flex flex-col gap-1.5">
                      <span className="text-[11px] font-semibold text-slate-600">Service Name <span className="text-rose-600">*</span></span>
                      <input autoFocus value={form.service_name} onChange={(event) => updateField("service_name", event.target.value)} maxLength={100} placeholder="e.g. Keratin Treatment" className={INPUT_CLASS} />
                    </label>
                  </>
                )}
                <label className="flex flex-col gap-1.5">
                  <span className="text-[11px] font-semibold text-slate-600">Remarks</span>
                  <textarea value={form.remarks} onChange={(event) => updateField("remarks", event.target.value)} rows={3} maxLength={500} placeholder="Optional notes" className="rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-700 outline-none transition placeholder:text-slate-400 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10" />
                </label>
                <div className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-[10px] leading-relaxed text-slate-500">
                  Created At, Modified At, Created By and Modified By are filled automatically from your login.
                </div>
                {formError && <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-700" role="alert">{formError}</div>}
              </div>
              <footer className="sticky bottom-0 flex items-center justify-end gap-2 border-t border-slate-100 bg-white px-5 py-3.5">
                <button type="button" onClick={closeDialog} disabled={saving} className="h-[33px] rounded-lg border border-slate-200 px-4 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50">Cancel</button>
                <button type="submit" disabled={saving} className="h-[33px] min-w-[112px] rounded-lg bg-brand-600 px-4 text-[11px] font-bold text-white transition hover:bg-brand-700 disabled:cursor-wait disabled:opacity-60">
                  {saving ? "Saving…" : dialog === "category" ? "Add Category" : "Add Service"}
                </button>
              </footer>
             </fieldset>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}
