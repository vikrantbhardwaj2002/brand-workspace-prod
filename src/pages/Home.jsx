import { useEffect, useRef, useState } from "react";
import { getCampaigns, getViews, updateCampaign, saveViews, getCurrentUser } from "../utils/api";
import CampaignFilters from "../components/CampaignFilters";
import CategoryPerformance from "../components/CategoryPerformance";
import CampaignTable from "../components/CampaignTable";
import CampaignEditDialog from "../components/CampaignEditDialog";
import ApprovalDialog from "../components/ApprovalDialog";
import EditorStatusActivityDialog from "../components/EditorStatusActivityDialog";
import { STATUS_DIALOG_CONFIG } from "../utils/workflows";
import ViewConfiguration from "../components/ViewConfiguration";

const homeStyles = ":root{--bg:#f5f7f8;--surface:#fff;--text:#202d36;--muted:#74818a;--line:#e3e9eb;--accent:#3e6878;--accent-soft:#eaf2f4;--green:#19765c;--green-soft:#e9f4ef;--amber:#93620c;--amber-soft:#fbf3e3;--red:#ad514e;--red-soft:#f9eeed;--teal:#287b78;--teal-soft:#eaf4f3;--violet:#6d648f;--violet-soft:#f1eff7;--shadow:0 4px 18px rgba(31,49,57,.045)}\n*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,\"Segoe UI\",sans-serif}\n.dashboard-header{background:#fff;border-bottom:1px solid var(--line);padding:20px 3.5%}.header-inner,.dashboard-main{max-width:1540px;margin:0 auto}.brandline{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}h1{font-size:21px;line-height:1.25;margin:0;font-weight:750;letter-spacing:-.35px}.subtitle{font-size:12px;color:var(--muted);margin-top:5px}.period-pill{font-size:11px;color:#4d5f9f;background:var(--accent-soft);border:1px solid #dce4ff;border-radius:30px;padding:7px 11px}\n.dashboard-main{padding:24px 3.5% 42px}.section-heading{display:flex;align-items:flex-end;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:13px}.section-heading h2{font-size:15px;margin:0;font-weight:720}.section-heading p{font-size:11px;color:var(--muted);margin:5px 0 0;line-height:1.5}";

const dashboardScript = `/* ==== DASHBOARD SCRIPT ==== */
const campaigns = window.__INFLUENCER_DASHBOARD_DATA__.campaigns;
campaigns.forEach(c=>{if(c.ad_rights_days===undefined&&c.ad_rights_months!==undefined)c.ad_rights_days=(Number(c.ad_rights_months)||0)*30;delete c.ad_rights_months;});
const currentUser = window.__INFLUENCER_DASHBOARD_DATA__.user?.name || '';
const $ = id => document.getElementById(id);
const money = n => '₹' + Math.round(Number(n)||0).toLocaleString('en-IN');
const number = n => Math.round(Number(n)||0).toLocaleString('en-IN');
const short = n => Number(n)>=100000 ? (Number(n)/100000).toFixed(2)+'L' : number(n);
// Follower count: stored numeric, shown compact as K/M.
const fmtFollowers = v => {
 if(v===''||v==null)return '';
 const n=Number(v);
 if(!isFinite(n))return String(v);
 const trim=x=>String(x).replace(/\.0$/,'');
 if(n>=1000000)return trim((n/1000000).toFixed(1))+'M';
 if(n>=1000)return trim((n/1000).toFixed(1))+'K';
 return String(Math.round(n));
};
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const unique = key => [...new Set(campaigns.map(x=>x[key]).filter(v=>v!=='' && v!==null && v!==undefined))].sort((a,b)=>String(a).localeCompare(String(b)));

campaigns.forEach(c=>{if(!Array.isArray(c.approval_history))c.approval_history=c.created_at?[{user:c.created_by||'',comment:'',status:'Pending',created_at:c.created_at}]:[];});

// ---- view API (owned by <ViewConfiguration>) ----
const viewApi = () => window.__VIEW_CONFIGURATION__ || {};
const getViewEntries = () => viewApi().getViewEntries?.() || [];
const getFixedColumns = () => viewApi().fixedColumnCatalog || [];
const getFixedIds = () => viewApi().fixedColumnIds || [];
const getBaseCatalog = () => viewApi().baseColumnCatalog || [];
const getMetricById = (id) => viewApi().getMetricById?.(id) || null;
const calculateMetric = (c, m) => viewApi().calculateMetric?.(c, m) || '—';
const getActiveView = () => viewApi().getActiveView?.() || { name: 'Default View', value: [] };
const currentApproval = (c) => viewApi().currentApproval?.(c) || '';
// Editor counts as assigned only if the name is filled and not 'Unassigned'.
const editorAssigned = (c) => { const v = String(c.editor_assigned_to ?? '').trim(); return v !== '' && v.toLowerCase() !== 'unassigned'; };

// ---- filters ----
const filterOptions=[
 ['category','category','All categories'],['poc','poc','All POCs'],
 ['status','campaign_status','All statuses'],['region','region','All regions'],
 ['approval','approval_status','All approval statuses']
];
const selectedFilters=Object.fromEntries(filterOptions.map(([id])=>[id,[]]));
const searchFilterIds=['influencer','profile'];
const monthNames=['January','February','March','April','May','June','July','August','September','October','November','December'];
const now=new Date();
const defaultMonth=now.getMonth()+1;
const defaultYear=now.getFullYear();
$('periodPill').textContent='DEFAULT FILTER · ALL MONTHS · '+defaultYear;
let selectedMonths=[],selectedYears=[defaultYear];

function filterValues(key){
 const values=unique(key);
 if(key==='campaign_status') ['Pending','Locked','Live','Rejected','Dropped'].forEach(v=>{if(!values.some(x=>String(x).toLowerCase()===v.toLowerCase()))values.push(v);});
 if(key==='approval_status') ['Pending','Sent for approval','Changes Requested','Rejected','Dropped','Approved'].forEach(v=>{if(!values.some(x=>String(x).toLowerCase()===v.toLowerCase()))values.push(v);});
 return values.sort((a,b)=>String(a).localeCompare(String(b)));
}
function dropdownSummary(selected,placeholder){
 if(!selected.length)return placeholder;
 if(selected.length===1)return String(selected[0]);
 return selected.length+' selected';
}
function buildFilterDropdown(id){
 const def=filterOptions.find(x=>x[0]===id);if(!def)return;
 const [,key,placeholder]=def, details=$(id+'Dropdown'), menu=$(id+'Options');
 const wasOpen=details.open, values=filterValues(key);
 selectedFilters[id]=selectedFilters[id].filter(v=>values.some(x=>String(x)===String(v)));
 menu.innerHTML=\`<label class="multi-all"><input type="checkbox" data-filter-all="\${id}" \${selectedFilters[id].length?'':'checked'}> \${escapeHtml(placeholder)}</label>\`+
  values.map(v=>\`<label><input type="checkbox" data-filter-value="\${id}" value="\${escapeHtml(v)}" \${selectedFilters[id].some(x=>String(x)===String(v))?'checked':''}> \${escapeHtml(v)}</label>\`).join('');
 $(id+'Summary').textContent=dropdownSummary(selectedFilters[id],placeholder);
 details.open=wasOpen;
}
function buildFilterDropdowns(){filterOptions.forEach(([id])=>buildFilterDropdown(id));}
function updateFilterSelection(id,event){
 if(event.target.matches('[data-filter-all]'))selectedFilters[id]=[];
 else selectedFilters[id]=[...$(id+'Options').querySelectorAll(\`[data-filter-value="\${id}"]:checked\`)].map(x=>x.value);
 buildFilterDropdown(id);render();
}
filterOptions.forEach(([id])=>$(id+'Options').addEventListener('change',event=>updateFilterSelection(id,event)));

// Month/Year filters use the date column ("2026-11-24" or "Jan-2026").
const MONTH_KEYS=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
function dateYM(v){const t=String(v??'').trim();let m=t.match(/^(\\d{4})-(\\d{2})/);if(m)return{year:m[1],month:m[2]};m=t.match(/^([A-Za-z]{3})[A-Za-z]*[-\\s](\\d{4})$/);if(m){const i=MONTH_KEYS.indexOf(m[1].toLowerCase());if(i>=0)return{year:m[2],month:String(i+1).padStart(2,'0')};}return{year:'',month:''};}
function buildMultiOptions(){
 $('monthOptions').innerHTML='<label class="multi-all"><input type="checkbox" id="allMonths" '+(selectedMonths.length?'':'checked')+'> All months</label>'+monthNames.map((m,i)=>\`<label><input type="checkbox" data-month="\${i+1}" \${selectedMonths.includes(i+1)?'checked':''}> \${m}</label>\`).join('');
 const years=[...new Set([...campaigns.map(c=>Number(dateYM(c.date).year)||null).filter(Boolean),defaultYear])].sort((a,b)=>a-b);
 $('yearOptions').innerHTML='<label class="multi-all"><input type="checkbox" id="allYears" '+(selectedYears.length?'':'checked')+'> All years</label>'+years.map(y=>\`<label><input type="checkbox" data-year="\${y}" \${selectedYears.includes(y)?'checked':''}> \${y}</label>\`).join('');
 updateMultiSummary();
}
function updateMultiSummary(){
 $('monthSummary').textContent=selectedMonths.length?dropdownSummary(selectedMonths.map(m=>monthNames[m-1].slice(0,3)),'All months'):'All months';
 $('yearSummary').textContent=selectedYears.length?dropdownSummary(selectedYears,'All years'):'All years';
}
function updateMultiSelection(type,event){
 const isMonth=type==='month',allId=isMonth?'allMonths':'allYears',attribute=isMonth?'data-month':'data-year';
 if(event.target.id===allId){if(isMonth)selectedMonths=[];else selectedYears=[];}
 else {const values=[...document.querySelectorAll(\`[\${attribute}]\`)].filter(x=>x.checked).map(x=>Number(x.getAttribute(attribute)));if(isMonth)selectedMonths=values;else selectedYears=values;}
 buildMultiOptions();render();
}
$('monthOptions').addEventListener('change',event=>updateMultiSelection('month',event));
$('yearOptions').addEventListener('change',event=>updateMultiSelection('year',event));

document.addEventListener('click',event=>{
 document.querySelectorAll('.multi-select details[open]').forEach(details=>{
  if(!details.contains(event.target))details.open=false;
 });
});

buildFilterDropdowns();buildMultiOptions();

function getFiltered(){
 const val=id=>$(id).value.trim().toLowerCase();
 return campaigns.filter(c=>{
  if(selectedFilters.category.length&&!selectedFilters.category.some(v=>String(c.category||'').toLowerCase()===String(v).toLowerCase()))return false;
  if(selectedMonths.length&&!selectedMonths.includes(Number(dateYM(c.date).month)))return false;
  if(selectedYears.length&&!selectedYears.includes(Number(dateYM(c.date).year)))return false;
  if(val('influencer')&&!String(c.influencer_name||'').toLowerCase().includes(val('influencer')))return false;
  if(val('profile')&&!String(c.social_handle||'').toLowerCase().includes(val('profile'))&&!String(c.profile_url||'').toLowerCase().includes(val('profile')))return false;
  for(const [id,key] of filterOptions){
   const actual=c[key];
   if(selectedFilters[id].length&&!selectedFilters[id].some(v=>String(actual||'').toLowerCase()===String(v).toLowerCase()))return false;
  }
  return true;
 });
}

window.__INFLUENCER_DASHBOARD_API__.getFiltered = getFiltered;
window.__INFLUENCER_DASHBOARD_API__.getCampaigns = () => campaigns;

function dateLabel(value){if(!value)return '—';const d=new Date(value+'T00:00:00');return isNaN(d)?escapeHtml(value):d.toLocaleDateString('en-IN',{day:'2-digit',month:'short',year:'numeric'});}
function timestampLabel(value){if(!value)return '—';const d=new Date(value);return isNaN(d)?escapeHtml(value):d.toLocaleString('en-IN',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});}
function statusClass(status){const s=String(status||'').toLowerCase();return s==='live'?'status-live':s==='locked'?'status-locked':s==='pending'?'status-pending':s==='rejected'?'status-rejected':s==='dropped'?'status-dropped':s==='completed'?'status-completed':s==='cancelled'?'status-cancelled':'';}
function approvalClass(status){const s=String(status||'').toLowerCase();const map={'approved':'approval-approved','pending':'approval-pending','sent for approval':'approval-sent','changes requested':'approval-changes','rejected':'approval-rejected','dropped':'approval-dropped','cancelled':'approval-cancelled'};return map[s]||'';}
function pipelineClass(status){const s=String(status||'').toLowerCase();const map={'pending':'approval-pending','wip':'status-locked','sent for approval':'approval-sent','changes requested':'approval-changes','closed':'approval-approved','live':'status-live','rejected':'approval-rejected','dropped':'approval-dropped'};return map[s]||'';}
function campaignSpend(c){return (Number(c.influencer_fee)||0)+(Number(c.agency_fee)||0)+(Number(c.other_cost)||0);}

function influencerCell(c){
 const name=escapeHtml(c.influencer_name||'Unnamed influencer');
 const nameMarkup=c.profile_url
  ? '<a class="person-link" href="'+escapeHtml(c.profile_url)+'" target="_blank" rel="noopener noreferrer" title="Open influencer profile">'+name+' ↗</a>'
  : '<span class="person-link">'+name+'</span>';
 const followers=c.follower_count!==''&&c.follower_count!=null?fmtFollowers(c.follower_count)+' followers':'Followers n/a';
 return nameMarkup+'<div class="handle">@'+escapeHtml(c.social_handle||'profile not added')+' · '+escapeHtml(followers)+'</div>';
}
function liveDateCell(c){const label=dateLabel(c.live_date);return c.video_link?\`<a class="date-link" href="\${escapeHtml(c.video_link)}" target="_blank" rel="noopener noreferrer" title="Open campaign video">\${label} ↗</a>\`:label;}

function renderCell(id,c,index){
 if(id==='inf_uid'){const idValue=c.inf_uid!==''&&c.inf_uid!=null?escapeHtml(c.inf_uid):'—';return '<button class="id-edit-trigger" type="button" data-edit="'+index+'" title="Edit campaign details">'+idValue+'</button>'; }
 if(id==='influencer_name')return influencerCell(c);
 if(id==='live_date')return liveDateCell(c);
 if(id==='category_services')return \`\${escapeHtml(c.category||'—')}<div class="handle">\${escapeHtml(c.services||'—')}</div>\`;
 if(id==='campaign_status')return \`<span class="tag \${statusClass(c.campaign_status)}">\${escapeHtml(c.campaign_status||'—')}</span>\`;
 if(id==='approval_status'){const s=currentApproval(c);return \`<button class="approval-trigger" type="button" data-approval="\${index}"><span class="tag \${approvalClass(s)}">\${escapeHtml(s||'Add status')}</span></button>\`;}
 if(id==='influencer_fee'||id==='agency_fee'||id==='other_cost')return c[id]!==''&&c[id]!=null?money(c[id]):'—';
 if(id==='follower_count')return c[id]!==''&&c[id]!=null?escapeHtml(fmtFollowers(c[id])):'—';
 if(id==='ad_rights_days')return c[id]!==''&&c[id]!=null?escapeHtml(c[id])+' days':'—';
 if(id==='comment_added')return c[id]?\`<span class="tag \${String(c[id]).toLowerCase()==='yes'?'status-live':''}">\${escapeHtml(c[id])}</span>\`:'—';
 if((id==='editor_assigned_to'||id==='editor_status')&&!editorAssigned(c))return '';
 if(id==='editor_assigned_to')return \`<button class="approval-trigger" type="button" data-status="editor:\${index}"><span class="tag editor-badge">\${escapeHtml(c[id]||'Add status')}</span></button>\`;
 if(id==='editor_status')return \`<button class="approval-trigger" type="button" data-status="editor:\${index}"><span class="tag \${pipelineClass(c[id])}">\${escapeHtml(c[id]||'Add status')}</span></button>\`;
 if(id==='perf_team_status')return \`<button class="approval-trigger" type="button" data-status="perf:\${index}"><span class="tag \${pipelineClass(c[id])}">\${escapeHtml(c[id]||'Add status')}</span></button>\`;
 if(id==='profile_url'||id==='video_link')return c[id]?\`<a class="date-link" href="\${escapeHtml(c[id])}" target="_blank" rel="noopener noreferrer">Open ↗</a>\`:'—';
 const metric=getMetricById(id);if(metric)return calculateMetric(c,metric);
 return c[id]!==''&&c[id]!=null?escapeHtml(c[id]):'—';
}
function renderCampaigns(rows){
 const entries=getViewEntries();
 // Keep inf_uid first in every view and prevent duplicate columns.
 const visibleCols=[...new Set(['inf_uid','influencer_name',...getFixedIds(),...entries.map(x=>x.id)])];
 const catalog=[...getFixedColumns(),...getBaseCatalog(),...entries.filter(x=>x.kind==='metric').map(m=>({id:m.id,label:m.label}))];
 const columnLabel=id=>id==='inf_uid'?'ID':id==='influencer_name'?'Influencer Name':prettyLabel(catalog.find(c=>c.id===id)?.label||id);
 const prettyLabel=l=>/_/.test(l)?l.replace(/_+/g,' ').trim().replace(/^./,ch=>ch.toUpperCase()):l;
 $('campaignHead').innerHTML='<tr>'+visibleCols.map(id=>'<th><span class="th-label">'+escapeHtml(columnLabel(id))+'</span></th>').join('')+'</tr>';
 $('campaignRows').innerHTML=rows.map(c=>{const i=campaigns.indexOf(c);return '<tr>'+visibleCols.map(id=>'<td>'+renderCell(id,c,i)+'</td>').join('')+'</tr>';}).join('');
 $('emptyState').hidden=rows.length!==0;
 $('tableCount').textContent='Showing '+rows.length+' campaigns';
 $('footerCount').textContent='Showing '+rows.length+' of '+campaigns.length+' campaigns';
}
function render(){
 const rows=getFiltered();
 window.__INFLUENCER_DASHBOARD_DATA__.filteredCampaigns = rows;
 window.dispatchEvent(new CustomEvent('brand-workspace:filtered-campaigns',{detail:{rows,totalCampaigns:campaigns.length}}));
 renderCampaigns(rows);
 $('filterSummary').textContent=rows.length+' campaign'+(rows.length===1?'':'s');
 const active=filterOptions.filter(([id])=>selectedFilters[id].length).length+searchFilterIds.filter(id=>$(id).value.trim()!=='').length+(selectedMonths.length?1:0)+(selectedYears.length?1:0);
 $('activeFilters').textContent=active?active+' filter group'+(active===1?'':'s')+' applied':'Current month selected';
}
searchFilterIds.forEach(id=>$(id).addEventListener('input',render));
$('clearFilters').addEventListener('click',()=>{searchFilterIds.forEach(id=>$(id).value='');filterOptions.forEach(([id])=>selectedFilters[id]=[]);selectedMonths=[];selectedYears=[defaultYear];buildFilterDropdowns();buildMultiOptions();[...document.querySelectorAll('.multi-select details')].forEach(d=>d.open=false);render();});

function showToast(message){window.dispatchEvent(new CustomEvent('brand-workspace:toast',{detail:{message}}));}
function showModal(id){$(id).hidden=false;document.body.style.overflow='hidden';}
function hideModal(id){$(id).hidden=true;document.body.style.overflow='';}

function openEditor(index){
 const record=campaigns[index];if(!record)return;
 window.dispatchEvent(new CustomEvent('brand-workspace:edit-campaign',{detail:{campaign:{...record},index}}));
}

// ---- approval dialog is owned by <ApprovalDialog> (React); row click just opens it ----
function openApproval(index){const record=campaigns[index];if(!record)return;window.dispatchEvent(new CustomEvent('brand-workspace:open-approval',{detail:{campaign:{...record},index}}));}
function openStatus(index,type){const record=campaigns[index];if(!record)return;window.dispatchEvent(new CustomEvent('brand-workspace:open-status',{detail:{campaign:{...record},index,type}}));}

// ---- row clicks ----
$('campaignRows').addEventListener('click',e=>{
 const edit=e.target.closest('[data-edit]');if(edit){openEditor(Number(edit.dataset.edit));return;}
 const approval=e.target.closest('[data-approval]');if(approval){openApproval(Number(approval.dataset.approval));return;}
 const stat=e.target.closest('[data-status]');if(stat){const[type,idx]=stat.dataset.status.split(':');openStatus(Number(idx),type);}
});

// ---- external events ----
window.addEventListener('brand-workspace:campaign-updated',()=>{buildFilterDropdowns();buildMultiOptions();render();showToast('Record updated.');});
window.addEventListener('brand-workspace:view-changed',()=>render());

// ---- initial paint ----
render();
`;

export default function Home() {
  const scriptHostRef = useRef(null);
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [editCampaign, setEditCampaign] = useState(null);
  const [editCampaignIndex, setEditCampaignIndex] = useState(null);
  const [currentUser, setCurrentUser] = useState(null);
  const [statusDialog, setStatusDialog] = useState(null); // { campaign, index, type }
  const [approvalCampaign, setApprovalCampaign] = useState(null);
  const [approvalIndex, setApprovalIndex] = useState(null);

  useEffect(() => {
    let cancelled = false;
    let scriptElement = null;
    const trackedDocumentListeners = [];
    const trackedWindowListeners = [];
    const originalDocumentAdd = document.addEventListener;
    const originalWindowAdd = window.addEventListener;

    const handleEditCampaign = (event) => {
      const campaign = event.detail?.campaign;
      const index = event.detail?.index;
      if (!campaign) return;
      setEditCampaign({ ...campaign });
      setEditCampaignIndex(Number.isInteger(index) ? index : null);
    };
    window.addEventListener("brand-workspace:edit-campaign", handleEditCampaign);

    const handleOpenApproval = (event) => {
      const campaign = event.detail?.campaign;
      const index = event.detail?.index;
      if (!campaign) return;
      setApprovalCampaign({ ...campaign });
      setApprovalIndex(Number.isInteger(index) ? index : null);
    };
    window.addEventListener("brand-workspace:open-approval", handleOpenApproval);

    const handleOpenStatus = (event) => {
      const { campaign, index, type } = event.detail || {};
      if (!campaign || !type) return;
      setStatusDialog({ campaign: { ...campaign }, index: Number.isInteger(index) ? index : null, type });
    };
    window.addEventListener("brand-workspace:open-status", handleOpenStatus);

    const mount = async () => {
      try {
        const [campaigns, views, me] = await Promise.all([getCampaigns(), getViews(), getCurrentUser()]);
        if (cancelled || !scriptHostRef.current) return;

        setCurrentUser(me);
        window.__INFLUENCER_DASHBOARD_DATA__ = { campaigns, views, user: me };
        window.__INFLUENCER_DASHBOARD_API__ = { updateCampaign, saveViews };

        // Let ViewConfiguration hydrate from window globals before the script runs.
        window.dispatchEvent(new CustomEvent("brand-workspace:data-ready"));

        document.addEventListener = function (type, listener, options) {
          trackedDocumentListeners.push([type, listener, options]);
          return originalDocumentAdd.call(this, type, listener, options);
        };
        window.addEventListener = function (type, listener, options) {
          trackedWindowListeners.push([type, listener, options]);
          return originalWindowAdd.call(this, type, listener, options);
        };

        try {
          scriptElement = document.createElement("script");
          scriptElement.dataset.influencerDashboard = "home";
          scriptElement.textContent = `(function () {\n${dashboardScript}\n})();`;
          scriptHostRef.current.appendChild(scriptElement);
        } finally {
          document.addEventListener = originalDocumentAdd;
          window.addEventListener = originalWindowAdd;
        }
        setLoading(false);
      } catch (error) {
        console.error("Unable to load influencer dashboard", error);
        if (!cancelled) {
          setLoadError(error instanceof Error ? error.message : "Unable to load dashboard");
          setLoading(false);
        }
      }
    };

    mount();
    return () => {
      cancelled = true;
      window.removeEventListener("brand-workspace:edit-campaign", handleEditCampaign);
      window.removeEventListener("brand-workspace:open-approval", handleOpenApproval);
      window.removeEventListener("brand-workspace:open-status", handleOpenStatus);
      trackedDocumentListeners.forEach(([type, listener, options]) => document.removeEventListener(type, listener, options));
      trackedWindowListeners.forEach(([type, listener, options]) => window.removeEventListener(type, listener, options));
      if (scriptElement) scriptElement.remove();
      if (scriptHostRef.current) scriptHostRef.current.replaceChildren();
      document.body.style.overflow = "";
      delete window.__INFLUENCER_DASHBOARD_DATA__;
      delete window.__INFLUENCER_DASHBOARD_API__;
      delete window.__VIEW_CONFIGURATION__;
    };
  }, []);

  const closeEditDialog = () => { setEditCampaign(null); setEditCampaignIndex(null); };

  const closeApproval = () => { setApprovalCampaign(null); setApprovalIndex(null); };

  const closeStatus = () => setStatusDialog(null);

  const handleStatusActivity = async (updates) => {
    if (!statusDialog || statusDialog.index === null || statusDialog.index === undefined) return;
    const index = statusDialog.index;
    const localCampaigns = window.__INFLUENCER_DASHBOARD_DATA__?.campaigns;
    const base = (Array.isArray(localCampaigns) && localCampaigns[index]) || statusDialog.campaign;
    const nextCampaign = {
      ...base,
      ...updates,
      modified_at: new Date().toISOString(),
      modified_by: currentUser?.name || "Workspace User",
    };
    const saved = await updateCampaign(index, nextCampaign);
    if (Array.isArray(localCampaigns)) localCampaigns[index] = saved || nextCampaign;
    setStatusDialog((prev) => (prev ? { ...prev, campaign: saved || nextCampaign } : prev)); // refresh history
    window.dispatchEvent(new CustomEvent("brand-workspace:campaign-updated", {
      detail: { campaign: saved || nextCampaign, index },
    }));
  };

  const handleApprovalActivity = async (updates) => {
    if (approvalIndex === null || approvalIndex === undefined) return;
    const localCampaigns = window.__INFLUENCER_DASHBOARD_DATA__?.campaigns;
    const base = (Array.isArray(localCampaigns) && localCampaigns[approvalIndex]) || approvalCampaign;
    const nextCampaign = {
      ...base,
      ...updates,
      modified_at: new Date().toISOString(),
      modified_by: currentUser?.name || "Workspace User",
    };
    const saved = await updateCampaign(approvalIndex, nextCampaign);
    if (Array.isArray(localCampaigns)) localCampaigns[approvalIndex] = saved || nextCampaign;
    setApprovalCampaign(saved || nextCampaign); // refresh the dialog's history
    window.dispatchEvent(new CustomEvent("brand-workspace:campaign-updated", {
      detail: { campaign: saved || nextCampaign, index: approvalIndex },
    }));
  };

  const handleSaveCampaign = async (updatedCampaign) => {
    if (!editCampaign) return;
    const totalCost = [updatedCampaign.influencer_fee, updatedCampaign.agency_fee, updatedCampaign.other_cost]
      .reduce((sum, v) => sum + (Number(v) || 0), 0);
    const nextCampaign = {
      ...editCampaign,
      ...updatedCampaign,
      poc: editCampaign.poc ?? updatedCampaign.poc ?? "",
      total_cost: totalCost,
      modified_at: new Date().toISOString(),
      modified_by: currentUser?.name || "Workspace User",
    };
    const saveKey = editCampaign.id ?? editCampaignIndex;
    if (saveKey === null || saveKey === undefined) {
      throw new Error("Unable to identify this campaign. Close the dialog and open it again.");
    }
    const savedCampaign = await updateCampaign(saveKey, nextCampaign);
    const localCampaigns = window.__INFLUENCER_DASHBOARD_DATA__?.campaigns;
    if (Array.isArray(localCampaigns) && Number.isInteger(editCampaignIndex)) {
      localCampaigns[editCampaignIndex] = savedCampaign || nextCampaign;
    }
    window.dispatchEvent(new CustomEvent("brand-workspace:campaign-updated", {
      detail: { campaign: savedCampaign || nextCampaign, index: editCampaignIndex },
    }));
    closeEditDialog();
  };

  if (loadError) {
    return <div className="home-load-error">Dashboard could not be loaded: {loadError}</div>;
  }

  return (
    <>
      <style>{homeStyles}</style>
      <div className="home-page min-w-0 w-full bg-slate-50">
        {loading && <div className="home-loading">Loading campaign dashboard…</div>}
        <div className="dashboard-header">
          <div className="header-inner brandline">
            <div>
              <h1>Campaign Overview</h1>
            </div>
            <div className="period-pill" id="periodPill">DEFAULT FILTER · ALL MONTHS</div>
          </div>
        </div>
        <main className="dashboard-main">
          <ViewConfiguration />

          <CategoryPerformance />

          <CampaignFilters />

          <CampaignTable />

          <CampaignEditDialog
            open={Boolean(editCampaign)}
            campaign={editCampaign || {}}
            onClose={closeEditDialog}
            onSave={handleSaveCampaign}
          />
          {approvalCampaign && (
            <ApprovalDialog
              campaign={approvalCampaign}
              user={currentUser}
              onClose={closeApproval}
              onAddActivity={handleApprovalActivity}
            />
          )}
          {statusDialog && (
            <EditorStatusActivityDialog
              campaign={statusDialog.campaign}
              config={STATUS_DIALOG_CONFIG[statusDialog.type]}
              workflowKey={statusDialog.type}
              user={currentUser}
              onClose={closeStatus}
              onAdd={handleStatusActivity}
            />
          )}

          <div ref={scriptHostRef} aria-hidden="true" />
        </main>
      </div>
    </>
  );
}