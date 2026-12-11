import React, { useEffect, useMemo, useState } from "react";
import { createAgency, getAgencies, updateAgency } from "../utils/api";
import { toastError, toastSuccess } from "../utils/toast";
import Pagination, { usePagination, useVisibleRows } from "../components/Pagination";
import { SortableTh, useTableSort } from "../components/SortableHeader";

const EMPTY_FORM = { agency_name: "", poc: "", mobile_number: "" };
const CURRENT_USER = "Demo User";

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function AuditCell({ value }) {
  return <span className="text-[10px] text-slate-500">{value || "—"}</span>;
}

export default function AgencyDetails() {
  const [agencies, setAgencies] = useState([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingAgency, setEditingAgency] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState(""); // form checks only; API results are shown as toasts

  async function loadAgencies() {
    setLoading(true);
    setError("");
    try {
      setAgencies(await getAgencies());
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Agency records could not be loaded.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadAgencies(); }, []);

  useEffect(() => {
    if (!dialogOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape" && !saving) closeDialog();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [dialogOpen, saving]);

  const filteredAgencies = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return agencies;
    return agencies.filter((agency) =>
      [agency.agency_name, agency.poc, agency.mobile_number]
        .some((value) => String(value ?? "").toLowerCase().includes(term))
    );
  }, [agencies, search]);
  // Click a column name to sort; 10 rows a page (client side); back to page 1 when the search or sort changes.
  const { sort, toggle, sortedRows } = useTableSort(filteredAgencies);
  const pager = usePagination(sortedRows, (agency) => agency.id);
  const scroll = useVisibleRows([pager.pageRows, loading]); // 5 rows in view, the other 5 scroll

  function openCreateDialog() {
    setEditingAgency(null);
    setForm(EMPTY_FORM);
    setFormError("");
    setDialogOpen(true);
  }

  function openEditDialog(agency) {
    setEditingAgency(agency);
    setForm({
      agency_name: agency.agency_name ?? "",
      poc: agency.poc ?? "",
      mobile_number: agency.mobile_number ?? "",
    });
    setFormError("");
    setDialogOpen(true);
  }

  function closeDialog() {
    setDialogOpen(false);
    setEditingAgency(null);
    setForm(EMPTY_FORM);
    setFormError("");
  }

  function updateField(key, value) {
    setForm((current) => ({ ...current, [key]: value }));
    setFormError("");
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (saving) return;
    if (!form.agency_name.trim()) {
      setFormError("Agency Name is required.");
      return;
    }
    setSaving(true); // locks every field until the API answers
    setFormError("");
    try {
      if (editingAgency) {
        const updated = await updateAgency(editingAgency.id, form);
        setAgencies((current) => current.map((agency) => agency.id === updated.id ? updated : agency));
        toastSuccess("Agency details updated successfully.");
      } else {
        const created = await createAgency(form);
        setAgencies((current) => [created, ...current]);
        toastSuccess("Agency added successfully.");
      }
      closeDialog(); // success → close and reset the form
    } catch (saveError) {
      toastError(saveError, "Agency details could not be saved."); // failure → keep the form as typed
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="mx-auto min-h-[calc(100vh-155px)] w-full max-w-[1500px] px-3 py-4 text-ink-800 sm:px-4 md:px-[2.5%] md:py-6">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-500">Workspace directory</div>
          <h1 className="mb-1 mt-1 text-[18px] font-bold tracking-[-0.3px] text-ink-800 md:text-[20px]">Agency Details</h1>
          <p className="m-0 max-w-[720px] text-xs leading-relaxed text-slate-500">Maintain agency contacts and view system-generated audit information.</p>
        </div>
        <button
          type="button"
          onClick={openCreateDialog}
          className="inline-flex h-[34px] items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 text-[11px] font-bold text-white shadow-sm transition hover:bg-brand-700 focus:outline-none focus:ring-4 focus:ring-brand-500/15"
        >
          <span className="text-base leading-none">+</span> Add Agency
        </button>
      </div>

      {error && <div className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-700" role="alert">{error}</div>}

      <section className="overflow-hidden rounded-[14px] border border-slate-200 bg-white shadow-[0_4px_18px_rgba(37,33,58,0.035)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-4 sm:px-5">
          <div>
            <div className="text-[13px] font-bold text-slate-700">Agencies</div>
            <div className="mt-1 text-[10px] text-slate-500">{filteredAgencies.length} {filteredAgencies.length === 1 ? "record" : "records"}</div>
          </div>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search agency, POC or mobile…"
            aria-label="Search agencies"
            className="h-[34px] w-full rounded-lg border border-slate-200 bg-white px-3 text-[11px] text-slate-700 outline-none transition placeholder:text-slate-400 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10 sm:w-[290px]"
          />
        </div>

        {loading ? (
          <div className="px-5 py-9 text-center text-[11px] text-slate-500">Loading agencies…</div>
        ) : (
          <div ref={scroll.ref} style={scroll.style} className="overflow-x-auto">
            <table className="w-full min-w-[1100px] border-collapse whitespace-nowrap text-left text-[11px] [&_thead_th]:whitespace-normal [&_thead_th]:align-top [&_thead_th]:break-words">
              <thead>
                <tr className="bg-slate-50 text-[9px] font-bold uppercase tracking-[0.045em] text-slate-500 [&>th]:sticky [&>th]:top-0 [&>th]:z-10 [&>th]:bg-slate-50">
                  <SortableTh sortKey="agency_name" sort={sort} onToggle={toggle} className="px-4 py-3.5">Agency Name</SortableTh>
                  <SortableTh sortKey="poc" sort={sort} onToggle={toggle} className="px-4 py-3.5">POC</SortableTh>
                  <SortableTh sortKey="mobile_number" sort={sort} onToggle={toggle} className="px-4 py-3.5">Mobile Number</SortableTh>
                  <SortableTh sortKey="created_at" sort={sort} onToggle={toggle} className="px-4 py-3.5">Created At</SortableTh>
                  <SortableTh sortKey="modified_at" sort={sort} onToggle={toggle} className="px-4 py-3.5">Modified At</SortableTh>
                  <SortableTh sortKey="created_by" sort={sort} onToggle={toggle} className="px-4 py-3.5">Created By</SortableTh>
                  <SortableTh sortKey="modified_by" sort={sort} onToggle={toggle} className="px-4 py-3.5">Modified By</SortableTh>
                  <th className="px-4 py-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredAgencies.length === 0 && (
                  <tr className="border-t border-slate-100">
                    <td colSpan={8} className="px-5 py-10 text-center">
                      <div className="text-[12px] font-semibold text-slate-600">No agencies found</div>
                      <p className="mt-1 text-[10px] text-slate-400">Add an agency or change your search.</p>
                    </td>
                  </tr>
                )}
                {pager.pageRows.map((agency) => (
                  <tr key={agency.id} className="border-t border-slate-100 text-slate-600 transition hover:bg-slate-50/80">
                    <td className="px-4 py-3.5 font-bold text-slate-700">{agency.agency_name || "—"}</td>
                    <td className="px-4 py-3.5">{agency.poc || "—"}</td>
                    <td className="px-4 py-3.5">{agency.mobile_number || "—"}</td>
                    <td className="px-4 py-3.5"><AuditCell value={formatDate(agency.created_at)} /></td>
                    <td className="px-4 py-3.5"><AuditCell value={formatDate(agency.modified_at)} /></td>
                    <td className="px-4 py-3.5"><AuditCell value={agency.created_by} /></td>
                    <td className="px-4 py-3.5"><AuditCell value={agency.modified_by} /></td>
                    <td className="px-4 py-3.5 text-right">
                      <button
                        type="button"
                        onClick={() => openEditDialog(agency)}
                        className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-[10px] font-semibold text-brand-700 transition hover:border-brand-200 hover:bg-brand-50"
                        aria-label={`Edit ${agency.agency_name}`}
                      >Edit</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination pager={pager} label="agencies" />
      </section>

      {dialogOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-950/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
          onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) closeDialog(); }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="agency-dialog-title"
            className="flex max-h-[92dvh] w-full max-w-[520px] flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl"
          >
            <header className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
              <div>
                <h2 id="agency-dialog-title" className="text-[15px] font-bold text-slate-800">{editingAgency ? "Edit Agency" : "Add Agency"}</h2>
                <p className="mt-1 text-[10px] text-slate-500">Agency contact fields can be edited. Audit details are system-generated.</p>
              </div>
              <button type="button" onClick={closeDialog} disabled={saving} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50" aria-label="Close dialog">×</button>
            </header>

            <form onSubmit={handleSubmit} aria-busy={saving} className="min-h-0 overflow-y-auto">
             <fieldset className="form-lock" disabled={saving}>
              <div className="grid grid-cols-1 gap-4 px-5 py-5">
                <label className="flex flex-col gap-1.5">
                  <span className="text-[11px] font-semibold text-slate-600">Agency Name <span className="text-rose-600">*</span></span>
                  <input autoFocus value={form.agency_name} onChange={(event) => updateField("agency_name", event.target.value)} required maxLength={100} placeholder="Enter agency name" className="h-[35px] rounded-lg border border-slate-200 px-3 text-xs text-slate-700 outline-none transition placeholder:text-slate-400 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10" />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="text-[11px] font-semibold text-slate-600">POC</span>
                  <input value={form.poc} onChange={(event) => updateField("poc", event.target.value)} maxLength={100} placeholder="Enter point of contact" className="h-[35px] rounded-lg border border-slate-200 px-3 text-xs text-slate-700 outline-none transition placeholder:text-slate-400 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10" />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="text-[11px] font-semibold text-slate-600">Mobile Number</span>
                  <input type="tel" value={form.mobile_number} onChange={(event) => updateField("mobile_number", event.target.value)} maxLength={20} placeholder="Enter mobile number" className="h-[35px] rounded-lg border border-slate-200 px-3 text-xs text-slate-700 outline-none transition placeholder:text-slate-400 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10" />
                </label>
                <div className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-[10px] leading-relaxed text-slate-500">
                  Created At, Modified At, Created By and Modified By are populated automatically by the system. Current demo user: {CURRENT_USER}.
                </div>
                {formError && <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-700" role="alert">{formError}</div>}
              </div>
              <footer className="sticky bottom-0 flex items-center justify-end gap-2 border-t border-slate-100 bg-white px-5 py-3.5">
                <button type="button" onClick={closeDialog} disabled={saving} className="h-[33px] rounded-lg border border-slate-200 px-4 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50">Cancel</button>
                <button type="submit" disabled={saving} className="h-[33px] min-w-[112px] rounded-lg bg-brand-600 px-4 text-[11px] font-bold text-white transition hover:bg-brand-700 disabled:cursor-wait disabled:opacity-60">{saving ? "Saving…" : editingAgency ? "Save Changes" : "Add Agency"}</button>
              </footer>
             </fieldset>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}
