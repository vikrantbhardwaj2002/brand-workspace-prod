import React from "react";

// CampaignTable provides the table shell used by Home.jsx.
// Home.jsx populates #campaignHead and #campaignRows from the active view,
// filters, and campaign data, so those existing features remain intact.

const styles = String.raw`
/* Shared filter-control styles retained for the existing CampaignFilters. */
.multi-select summary:hover{border-color:#cbd5e1;background:#f8fafc}
.multi-select details[open] summary{border-color:#94a3b8;background:#f8fafc;color:#334155}
.multi-select summary .selected-count{color:#334155;font-weight:700}
.filter-hint{font-size:10px;color:var(--muted);margin-top:10px;line-height:1.5}
.clear-btn,.secondary-btn{background:#f3f4f6;color:#374151}
.clear-btn:hover,.secondary-btn:hover{background:#e5e7eb}
.primary-btn{background:var(--accent);color:#fff}
.primary-btn:hover{filter:brightness(.95)}
.quiet-btn{background:#fff;color:#4b5563;border:1px solid #d1d5db}
.quiet-btn:hover{background:#f9fafb}
.period-pill{color:#4b5563;background:#f3f4f6;border-color:#e5e7eb}
.more-filters summary{color:#4b5563}
/* In the base layer: only a default, so it never overrides a dialog's or the header's own button styles. */
@layer base{button{border:0;border-radius:7px;padding:9px 13px;font:inherit;font-size:11px;font-weight:650;cursor:pointer}}
button:focus-visible,a:focus-visible{outline:3px solid rgba(71,85,105,.2);outline-offset:2px}
.campaignTable-component{width:100%;min-width:0}
.campaignTable-component *{box-sizing:border-box}
.campaignTable-component .panel{background:#fff;border:1px solid #e5e7eb;border-radius:10px;box-shadow:none;overflow:hidden;margin-bottom:18px}
.campaignTable-component .panel-head{padding:16px 18px 13px;background:#fff;border-bottom:1px solid #e5e7eb;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}
.campaignTable-component .panel-head h3{font-size:13px;margin:0;color:#1f2937;font-weight:700}
.campaignTable-component .panel-head p{font-size:10px;color:#6b7280;margin:5px 0 0;line-height:1.45}
.campaignTable-component .result-count{font-size:11px;color:#6b7280}
.campaignTable-component .table-wrap{overflow:auto;max-height:570px;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;touch-action:pan-x pan-y}
.campaignTable-component .data-table{border-collapse:separate;border-spacing:0;width:max-content;min-width:100%;font-size:10.5px}
.campaignTable-component .data-table th{position:sticky;top:0;background:#efebfa;color:#374151;font-size:9.5px;font-weight:600;text-transform:uppercase;letter-spacing:.4px;text-align:left;padding:8px 11px;white-space:normal;vertical-align:middle;z-index:2;border-top:1px solid #e5e7eb;border-bottom:1px solid #e5e7eb}
.campaignTable-component .data-table th .th-sort{display:inline-flex;align-items:center;gap:4px;padding:0;border:0;border-radius:0;background:none;color:inherit;font:inherit;text-transform:inherit;letter-spacing:inherit;text-align:inherit;cursor:pointer}
.campaignTable-component .data-table th .th-sort:hover,.campaignTable-component .data-table th .th-sort.active{color:#5f3dc4}
.campaignTable-component .data-table th .th-arrow{font-size:8px;flex-shrink:0}
.campaignTable-component .data-table th .th-label{display:inline-block;white-space:normal;overflow-wrap:normal;word-break:normal;hyphens:none;min-width:56px;max-width:120px;line-height:1.35}
.campaignTable-component .data-table td{padding:9px 11px;border-bottom:1px solid #f1eff7;white-space:nowrap;color:#374151;font-variant-numeric:tabular-nums;background:#fff}
.campaignTable-component .data-table tbody tr:hover td{background:#f9fafb}

/* Keep ID and Influencer Name fixed while scrolling */
.campaignTable-component .data-table th:first-child,
.campaignTable-component .data-table td:first-child {
  position: sticky;
  left: 0;
  width: 104px; /* fits the "CAMPAIGN ID" header on one line */
  min-width: 104px;
  max-width: 104px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  box-shadow: 2px 0 4px rgba(15,23,42,.06);
}

.campaignTable-component .data-table th:nth-child(2),
.campaignTable-component .data-table td:nth-child(2) {
  position: sticky;
  left: 104px; /* = width of the first column */
  width: 180px;
  min-width: 180px;
  max-width: 180px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  box-shadow: 2px 0 4px rgba(15,23,42,.04);
}
  
.campaignTable-component .data-table td:first-child,
.campaignTable-component .data-table td:nth-child(2){z-index:3;background:#fff}
.campaignTable-component .data-table th:first-child,
.campaignTable-component .data-table th:nth-child(2){z-index:5;background:#e5defa}
.campaignTable-component .data-table tbody tr:hover td:first-child,
.campaignTable-component .data-table tbody tr:hover td:nth-child(2){background:#f9fafb}

.campaignTable-component .id-edit-trigger{display:block;max-width:100%;overflow:hidden;text-overflow:ellipsis;padding:0;border:0;border-radius:0;background:none;color:#5f3dc4;text-align:left;font-size:10.5px;font-weight:750;line-height:1.35;cursor:pointer}
.campaignTable-component .id-edit-trigger:hover{text-decoration:underline;color:#1f2937}
.campaignTable-component .person-link{display:block;max-width:100%;overflow:hidden;text-overflow:ellipsis;padding:0;border:0;border-radius:0;background:none;color:#1f2937;text-align:left;font-size:11px;font-weight:700;line-height:1.3;text-decoration:none;cursor:pointer}
.campaignTable-component .person-link:hover{color:#111827;text-decoration:underline}
.campaignTable-component .handle{font-size:10px;color:#6b7280;margin-top:4px}
.campaignTable-component .posts-toggle{display:inline-block;max-width:100%;margin-top:5px;padding:2px 7px;border:1px solid #e5defa;border-radius:999px;background:#f6f3ff;color:#5f3dc4;font-size:9.5px;font-weight:700;line-height:1.4;cursor:pointer;white-space:normal;text-align:left}
.campaignTable-component .posts-toggle:hover{background:#ede7ff}
.campaignTable-component .posts-toggle.has-overdue{border-color:#fecaca;background:#fef2f2;color:#b91c1c}
.campaignTable-component .posts-toggle.has-overdue:hover{background:#fee2e2}
.campaignTable-component .panel-actions{display:flex;align-items:center;gap:10px}
.campaignTable-component .expand-all-btn{height:28px;padding:0 12px;border:1px solid #e5defa;border-radius:8px;background:#f6f3ff;color:#5f3dc4;font-size:10px;font-weight:700;cursor:pointer}
.campaignTable-component .expand-all-btn:hover{background:#ede7ff}
.campaignTable-component .expand-all-btn[hidden]{display:none}
.campaignTable-component .data-table tr.posts-row td{position:static;left:auto;z-index:auto;width:auto;min-width:0;max-width:none;overflow:visible;box-shadow:none;text-align:left;padding:0 12px 12px;background:#faf9fe;white-space:normal}
.campaignTable-component .data-table tbody tr.posts-row:hover td{background:#faf9fe}
.campaignTable-component .posts-panel{position:sticky;left:12px;display:inline-block;max-width:calc(100vw - 120px);padding:10px 12px;border:1px solid #e5defa;border-radius:10px;background:#fff}
.campaignTable-component .posts-table{border-collapse:collapse;font-size:10.5px}
.campaignTable-component .data-table .posts-table th:nth-child(n),.campaignTable-component .data-table .posts-table td:nth-child(n){width:auto;min-width:0;max-width:none;overflow:visible;box-shadow:none;text-align:left}
.campaignTable-component .data-table .posts-table th:nth-child(n){position:static;z-index:auto;padding:5px 10px;border:0;border-bottom:1px solid #eee9fb;background:none;color:#6b7280;font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:.3px;text-align:left}
.campaignTable-component .data-table .posts-table td:nth-child(n){position:static;z-index:auto;left:auto;padding:6px 10px;border-bottom:1px solid #f4f2fa;background:none;white-space:nowrap}
.campaignTable-component .date-link{color:#374151;text-decoration:none;font-weight:650}
.campaignTable-component .date-link:hover{text-decoration:underline}
.campaignTable-component .tag,
.campaignTable-component .metric-live,
.campaignTable-component .metric-locked,
.campaignTable-component .metric-cpv,
.campaignTable-component .metric-cpe{display:inline-block;white-space:nowrap;padding:4px 7px;border-radius:5px;font-size:9px;font-weight:650;background:#f3f4f6;color:#4b5563;border:1px solid #e5e7eb}
.campaignTable-component .metric-spend,
.campaignTable-component .metric-views,
.campaignTable-component .metric-engagement,
.campaignTable-component .metric-coupon,
.campaignTable-component .category-name,
.campaignTable-component .metric-strong{font-weight:650;color:#374151}

/* Colour-coded status and approval badges. */
.campaignTable-component .status-live{background:#dcfce7;color:#15803d;border-color:#bbf7d0}
.campaignTable-component .status-locked{background:#dbeafe;color:#1d4ed8;border-color:#bfdbfe}
.campaignTable-component .status-pending{background:#fef3c7;color:#b45309;border-color:#fde68a}
.campaignTable-component .status-completed{background:#cffafe;color:#0e7490;border-color:#a5f3fc}
.campaignTable-component .status-rejected{background:#fee2e2;color:#b91c1c;border-color:#fecaca}
.campaignTable-component .status-dropped{background:#f1f5f9;color:#475569;border-color:#e2e8f0}
.campaignTable-component .status-cancelled{background:#ffe4e6;color:#be123c;border-color:#fecdd3}
.campaignTable-component .approval-approved{background:#dcfce7;color:#15803d;border-color:#bbf7d0}
.campaignTable-component .approval-pending{background:#fef3c7;color:#b45309;border-color:#fde68a}
.campaignTable-component .approval-sent{background:#dbeafe;color:#1d4ed8;border-color:#bfdbfe}
.campaignTable-component .approval-changes{background:#ffedd5;color:#c2410c;border-color:#fed7aa}
.campaignTable-component .approval-rejected{background:#fee2e2;color:#b91c1c;border-color:#fecaca}
.campaignTable-component .approval-dropped{background:#f1f5f9;color:#475569;border-color:#e2e8f0}
.campaignTable-component .approval-cancelled{background:#ffe4e6;color:#be123c;border-color:#fecdd3}
.campaignTable-component .editor-badge{background:#eef2ff;color:#4338ca;border-color:#c7d2fe}
.campaignTable-component .approval-trigger{padding:0;border:0;border-radius:0;background:transparent;color:#374151;font-size:10px;cursor:pointer}
.campaignTable-component .approval-trigger:hover{text-decoration:underline}
.campaignTable-component .approval-trigger:hover .approval-approved,
.campaignTable-component .approval-trigger:hover .approval-pending,
.campaignTable-component .approval-trigger:hover .approval-cancelled{filter:brightness(.97)}

.campaignTable-component .empty{padding:35px;text-align:center;color:#6b7280;font-size:12px}
.campaignTable-component .table-foot{padding:11px 16px;color:#6b7280;font-size:10px;display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;background:#fff}.campaign-pager{display:inline-flex;align-items:center;gap:8px}.campaign-pager[hidden]{display:none}.campaign-pager button{height:28px;padding:0 12px;border:1px solid #e2e8f0;border-radius:8px;background:#fff;color:#475569;font-size:10px;font-weight:700;cursor:pointer}.campaign-pager button:hover:not(:disabled){background:#f8fafc}.campaign-pager button:disabled{opacity:.4;cursor:not-allowed}
.campaignTable-component .desktop-campaign{display:block}

/* Center-align all table headers and values */
.campaignTable-component .data-table th,
.campaignTable-component .data-table td {
  text-align: center;
}

/* Left-align ID and Influencer Name columns (headers + values) */
.campaignTable-component .data-table th:first-child,
.campaignTable-component .data-table td:first-child,
.campaignTable-component .data-table th:nth-child(2),
.campaignTable-component .data-table td:nth-child(2),
.campaignTable-component .id-edit-trigger,
.campaignTable-component .person-link,
.campaignTable-component .data-table td:nth-child(2) .handle {
  text-align: left;
}
/* A second line in a cell (e.g. the service under its category) follows its cell's alignment */
.campaignTable-component .data-table td .handle { text-align: inherit; }
.campaignTable-component .data-table td:nth-child(2) .handle { text-align: left; }

@media(max-width:760px){
  .campaignTable-component .panel-head{padding:15px 14px 12px}
  .campaignTable-component .table-wrap{max-height:62vh}
  .campaignTable-component .data-table{min-width:1050px}
}
@media(max-width:440px){.campaignTable-component .panel-head{gap:8px}}

/* Remove fixed columns on mobile */
@media (max-width: 760px) {
  .campaignTable-component .data-table td:first-child,
  .campaignTable-component .data-table td:nth-child(2) {
    position: static !important;
    left: auto !important;
    width: auto;
    min-width: 80px;
    max-width: none;
    box-shadow: none !important;
  }

  .campaignTable-component .data-table th:first-child,
  .campaignTable-component .data-table th:nth-child(2) {
    left: auto !important;
    box-shadow: none !important;
  }
}
`;

export default function CampaignTable() {
  return (
    <>
      <style>{styles}</style>
      <section
        aria-label="Influencer campaign records"
        className="campaignTable-component"
      >
        <div className="panel">
          <div className="panel-head">
            <div>
              <h3>Influencer campaign details</h3>
            </div>
            <div className="panel-actions">
              {/* Home.jsx's script shows it when a filtered campaign has 2+ posts, and sets its text. */}
              <button type="button" className="expand-all-btn" id="postsExpandAll" hidden aria-pressed="false">
                Expand all posts
              </button>
              <span className="result-count" id="tableCount">
                Showing campaigns
              </span>
            </div>
          </div>

          <div
            className="table-wrap desktop-campaign"
            id="campaignTableWrap"
          >
            <table
              className="data-table"
              id="campaignTable"
              aria-label="Campaign details"
            >
              <thead id="campaignHead" />
              <tbody id="campaignRows" />
            </table>
            <div className="empty" hidden id="emptyState">
              No campaigns found.
            </div>
          </div>

          <div className="table-foot">
            <span id="footerCount">Campaign records</span>
            {/* Pages of 10 rows; Home.jsx's script fills these in and hides them when there is one page. */}
            <span id="campaignPager" className="campaign-pager" hidden>
              <button type="button" id="pagerPrev" aria-label="Previous page">‹ Prev</button>
              <span id="pagerInfo">Page 1 of 1</span>
              <button type="button" id="pagerNext" aria-label="Next page">Next ›</button>
            </span>
            <span>Currency: INR</span>
          </div>
        </div>
      </section>
    </>
  );
}
