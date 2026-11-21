import React, { useEffect, useMemo, useState } from "react";

const styles = String.raw`
.category-performance-component{width:100%;min-width:0}
.category-performance-component .cp-panel{background:#fff;border:1px solid #e5e7eb;border-radius:10px;box-shadow:none;overflow:hidden;margin-bottom:18px}
.category-performance-component .cp-panel-head{padding:16px 18px 13px;background:#fff;border-bottom:1px solid #e5e7eb;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}
.category-performance-component .cp-panel-head h3{font-size:13px;margin:0;color:#1f2937;font-weight:700}
.category-performance-component .cp-result-count{font-size:11px;color:#6b7280}
.category-performance-component .cp-table-wrap{overflow:auto;max-height:570px;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}
.category-performance-component .cp-table{border-collapse:separate;border-spacing:0;width:max-content;min-width:100%;font-size:10.5px}
.category-performance-component .cp-table th{position:sticky;top:0;background:#dceaf5;color:#374151;font-size:9px;text-transform:uppercase;letter-spacing:.32px;text-align:left;padding:12px;white-space:normal;vertical-align:top;z-index:2;border-top:1px solid #e5e7eb;border-bottom:1px solid #e5e7eb}
.category-performance-component .cp-table td{padding:12px;border-bottom:1px solid #edf0f2;white-space:nowrap;color:#374151;font-variant-numeric:tabular-nums;background:#fff}
.category-performance-component .cp-table tbody tr:hover td{background:#f9fafb}
.category-performance-component .cp-table th:first-child,.category-performance-component .cp-table td:first-child{position:sticky;left:0;z-index:3;background:#fff;box-shadow:2px 0 4px rgba(15,23,42,.04)}
.category-performance-component .cp-table th:first-child{z-index:4;background:#dceaf5}
.category-performance-component .cp-category-name{font-weight:700;color:#1f2937}
.category-performance-component .cp-number{font-weight:650;color:#374151}
.category-performance-component .cp-empty{padding:35px;text-align:center;color:#6b7280;font-size:12px}
.category-performance-component .cp-panel-foot{padding:11px 16px;color:#6b7280;font-size:10px;background:#fff}
@media(max-width:760px){.category-performance-component .cp-panel-head{padding:15px 14px 12px}.category-performance-component .cp-table-wrap{max-height:62vh}.category-performance-component .cp-table{min-width:980px}}
`;

const asNumber = (value) => Number(value) || 0;
const money = (value) =>
  "₹" + Math.round(asNumber(value)).toLocaleString("en-IN");
const number = (value) => Math.round(asNumber(value)).toLocaleString("en-IN");
const isNotNull = (value) => value !== null && value !== undefined;
const hasAssignedEditor = (value) =>
  value !== null && value !== undefined && String(value).trim() !== '';

function buildCategoryMetrics(rows) {
  const groups = new Map();

  rows.forEach((campaign) => {
    const category = campaign.category || "Uncategorised";
    if (!groups.has(category)) {
      groups.set(category, {
        category,
        live: 0,
        locked: 0,
        spent: 0,
        assignedToEditor: 0,
        metaAdVideos: 0,
      });
    }

    const group = groups.get(category);
    const status = String(campaign.campaign_status || "").toLowerCase();

    // Amount spent includes only Live and Locked campaigns.
    if (status === "live" || status === "locked") {
      group[status] += 1;
      group.spent +=
        asNumber(campaign.influencer_fee) +
        asNumber(campaign.agency_fee) +
        asNumber(campaign.other_cost);
    }

    // Count campaign records where an editor has been assigned.
    if (hasAssignedEditor(campaign.editor_assigned_to)) {
      group.assignedToEditor += 1;
    }

    // Match the requested per_live_date IS NOT NULL condition.
    if (isNotNull(campaign.per_live_date)) {
      group.metaAdVideos += 1;
    }
  });

  return [...groups.values()].sort((a, b) =>
    String(a.category).localeCompare(String(b.category))
  );
}

export default function CategoryPerformance() {
  const [campaigns, setCampaigns] = useState(() => {
    const initial = window.__INFLUENCER_DASHBOARD_DATA__?.filteredCampaigns;
    return Array.isArray(initial) ? initial : [];
  });

  useEffect(() => {
    const handleFilteredCampaigns = (event) => {
      const rows = event.detail?.rows;
      setCampaigns(Array.isArray(rows) ? rows : []);
    };

    // The dashboard script sends the active filtered records after each filter change.
    window.addEventListener(
      "brand-workspace:filtered-campaigns",
      handleFilteredCampaigns
    );

    // Covers the case where the dashboard script populated data before this effect ran.
    const initial = window.__INFLUENCER_DASHBOARD_DATA__?.filteredCampaigns;
    if (Array.isArray(initial)) setCampaigns(initial);

    return () => {
      window.removeEventListener(
        "brand-workspace:filtered-campaigns",
        handleFilteredCampaigns
      );
    };
  }, []);

  const metrics = useMemo(() => buildCategoryMetrics(campaigns), [campaigns]);

  return (
    <section className="category-performance-component" aria-label="Category-wise performance">
      <style>{styles}</style>
      <div className="cp-panel">
        <div className="cp-panel-head">
          <h3>Category-wise performance</h3>
          <span className="cp-result-count">
            {metrics.length} categor{metrics.length === 1 ? "y" : "ies"}
          </span>
        </div>

        <div className="cp-table-wrap">
          <table className="cp-table">
            <thead>
              <tr>
                <th>Category</th>
                <th>Live</th>
                <th>Locked</th>
                <th>Amount spent<br />(Live + Locked)</th>
                <th>Assigned to Editor<br />(Count)</th>
                <th>Videos going live<br />on Meta Ad Platform</th>
              </tr>
            </thead>
            <tbody>
              {metrics.map((item) => (
                <tr key={item.category}>
                  <td><span className="cp-category-name">{item.category}</span></td>
                  <td><span className="cp-number">{number(item.live)}</span></td>
                  <td><span className="cp-number">{number(item.locked)}</span></td>
                  <td><span className="cp-number">{money(item.spent)}</span></td>
                  <td><span className="cp-number">{number(item.assignedToEditor)}</span></td>
                  <td><span className="cp-number">{number(item.metaAdVideos)}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
          {metrics.length === 0 && (
            <div className="cp-empty">No category results for the selected filters.</div>
          )}
        </div>

        <div className="cp-panel-foot">
          {number(campaigns.length)} filtered campaign{campaigns.length === 1 ? "" : "s"}
        </div>
      </div>
    </section>
  );
}
