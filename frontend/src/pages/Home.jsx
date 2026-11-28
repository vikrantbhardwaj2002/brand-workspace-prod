import { useEffect, useRef, useState } from "react";
import { getCampaigns, getViews, updateCampaign, addCampaignActivity, saveViews, getCurrentUser } from "../utils/api";
import CampaignFilters from "../components/CampaignFilters";
import CampaignTable from "../components/CampaignTable";
import CampaignEditDialog from "../components/CampaignEditDialog";
import ApprovalDialog from "../components/ApprovalDialog";
import EditorStatusActivityDialog from "../components/EditorStatusActivityDialog";
import { STATUS_DIALOG_CONFIG, lockedLabel } from "../utils/workflows";
import ViewConfiguration from "../components/ViewConfiguration";
import { toastError } from "../utils/toast";

const homeStyles = ":root{--bg:#f8f7fc;--surface:#fff;--text:#25213a;--muted:#6e6880;--line:#e8e5f2;--accent:#7048e8;--accent-soft:#f3f0ff;--green:#19765c;--green-soft:#e9f4ef;--amber:#93620c;--amber-soft:#fbf3e3;--red:#ad514e;--red-soft:#f9eeed;--teal:#7048e8;--teal-soft:#f3f0ff;--violet:#6d648f;--violet-soft:#f1eff7;--shadow:0 4px 18px rgba(37,33,58,.045)}\n*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,\"Segoe UI\",sans-serif}\n.dashboard-header{background:#fff;border-bottom:1px solid var(--line);padding:20px 3.5%}.header-inner,.dashboard-main{max-width:1540px;margin:0 auto}.brandline{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}h1{font-size:21px;line-height:1.25;margin:0;font-weight:750;letter-spacing:-.35px}.subtitle{font-size:12px;color:var(--muted);margin-top:5px}.period-pill{font-size:11px;color:#4d5f9f;background:var(--accent-soft);border:1px solid #dce4ff;border-radius:30px;padding:7px 11px}\n.dashboard-main{padding:24px 3.5% 42px}.section-heading{display:flex;align-items:flex-end;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:13px}.section-heading h2{font-size:15px;margin:0;font-weight:720}.section-heading p{font-size:11px;color:var(--muted);margin:5px 0 0;line-height:1.5}";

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
// "Waiting for editing" / "Not applicable" while perf has not started; '' once editor status is Closed (workflows.js).
const perfLocked = (c) => window.__INFLUENCER_DASHBOARD_API__.lockedLabel?.(c, 'perf') || '';

// ---- filters ----
const filterOptions=[
 ['category','category','All categories'],['poc','poc','All POCs'],
 ['region','region','All regions'],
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
 if(key==='approval_status') ['Pending','Sent for approval','Changes Requested','Rejected','Dropped','Approved','Live'].forEach(v=>{if(!values.some(x=>String(x).toLowerCase()===v.toLowerCase()))values.push(v);});
 return values.sort((a,b)=>String(a).localeCompare(String(b)));
}
function dropdownSummary(selected,placeholder){
 if(!selected.length)return placeholder;
 if(selected.length===1)return String(selected[0]);
 return selected.length+' selected';
}
// Search box at the top of every filter menu. The options go in .multi-list (rebuilt on every
// change), so the box and what is typed in it survive a rebuild. Emptied when the menu closes.
function menuList(menu){
 let list=menu.querySelector('.multi-list');
 if(!list){
  menu.innerHTML='<input type="search" class="multi-search" placeholder="Search…" aria-label="Search options"><div class="multi-list"></div>';
  list=menu.querySelector('.multi-list');
  menu.querySelector('.multi-search').addEventListener('input',()=>applyMenuSearch(menu));
 }
 return list;
}
function applyMenuSearch(menu){
 const box=menu.querySelector('.multi-search'), term=box?box.value.trim().toLowerCase():'';
 menu.querySelectorAll('.multi-list label').forEach(l=>{
  const hide=term&&(l.classList.contains('multi-all')||!l.textContent.toLowerCase().includes(term));
  l.style.display=hide?'none':'';
 });
}
function clearMenuSearch(menu){const box=menu&&menu.querySelector('.multi-search');if(box&&box.value){box.value='';applyMenuSearch(menu);}}
function buildFilterDropdown(id){
 const def=filterOptions.find(x=>x[0]===id);if(!def)return;
 const [,key,placeholder]=def, details=$(id+'Dropdown'), menu=$(id+'Options');
 const wasOpen=details.open, values=filterValues(key);
 selectedFilters[id]=selectedFilters[id].filter(v=>values.some(x=>String(x)===String(v)));
 menuList(menu).innerHTML=\`<label class="multi-all"><input type="checkbox" data-filter-all="\${id}" \${selectedFilters[id].length?'':'checked'}> \${escapeHtml(placeholder)}</label>\`+
  values.map(v=>\`<label><input type="checkbox" data-filter-value="\${id}" value="\${escapeHtml(v)}" \${selectedFilters[id].some(x=>String(x)===String(v))?'checked':''}> \${escapeHtml(v)}</label>\`).join('');
 $(id+'Summary').textContent=dropdownSummary(selectedFilters[id],placeholder);
 applyMenuSearch(menu);
 details.open=wasOpen;
}
function buildFilterDropdowns(){filterOptions.forEach(([id])=>buildFilterDropdown(id));}
function updateFilterSelection(id,event){
 if(event.target.matches('.multi-search'))return;
 if(event.target.matches('[data-filter-all]'))selectedFilters[id]=[];
 else selectedFilters[id]=[...$(id+'Options').querySelectorAll(\`[data-filter-value="\${id}"]:checked\`)].map(x=>x.value);
 buildFilterDropdown(id);render();
}
filterOptions.forEach(([id])=>$(id+'Options').addEventListener('change',event=>updateFilterSelection(id,event)));

// Month/Year filters use the date column ("2026-11-24" or "Jan-2026").
const MONTH_KEYS=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
function dateYM(v){const t=String(v??'').trim();let m=t.match(/^(\\d{4})-(\\d{2})/);if(m)return{year:m[1],month:m[2]};m=t.match(/^([A-Za-z]{3})[A-Za-z]*[-\\s](\\d{4})$/);if(m){const i=MONTH_KEYS.indexOf(m[1].toLowerCase());if(i>=0)return{year:m[2],month:String(i+1).padStart(2,'0')};}return{year:'',month:''};}
function buildMultiOptions(){
 menuList($('monthOptions')).innerHTML='<label class="multi-all"><input type="checkbox" id="allMonths" '+(selectedMonths.length?'':'checked')+'> All months</label>'+monthNames.map((m,i)=>\`<label><input type="checkbox" data-month="\${i+1}" \${selectedMonths.includes(i+1)?'checked':''}> \${m}</label>\`).join('');
 const years=[...new Set([...Array.from({length:5},(_,i)=>defaultYear-i),...selectedYears])].sort((a,b)=>a-b);
 menuList($('yearOptions')).innerHTML='<label class="multi-all"><input type="checkbox" id="allYears" '+(selectedYears.length?'':'checked')+'> All years</label>'+years.map(y=>\`<label><input type="checkbox" data-year="\${y}" \${selectedYears.includes(y)?'checked':''}> \${y}</label>\`).join('');
 applyMenuSearch($('monthOptions'));applyMenuSearch($('yearOptions'));
 updateMultiSummary();
}
function updateMultiSummary(){
 $('monthSummary').textContent=selectedMonths.length?dropdownSummary(selectedMonths.map(m=>monthNames[m-1].slice(0,3)),'All months'):'All months';
 $('yearSummary').textContent=selectedYears.length?dropdownSummary(selectedYears,'All years'):'All years';
}
function updateMultiSelection(type,event){
 if(event.target.matches('.multi-search'))return;
 const isMonth=type==='month',allId=isMonth?'allMonths':'allYears',attribute=isMonth?'data-month':'data-year';
 if(event.target.id===allId){if(isMonth)selectedMonths=[];else selectedYears=[];}
 else {const values=[...document.querySelectorAll(\`[\${attribute}]\`)].filter(x=>x.checked).map(x=>Number(x.getAttribute(attribute)));if(isMonth)selectedMonths=values;else selectedYears=values;}
 buildMultiOptions();render();requestDateReload();
}
// Month / Year are filtered on the server: ask Home (React) to load that period again.
function requestDateReload(){
 $('tableCount').textContent='Loading…';
 window.dispatchEvent(new CustomEvent('brand-workspace:date-filter',{detail:{years:selectedYears.slice(),months:selectedMonths.slice()}}));
}
$('monthOptions').addEventListener('change',event=>updateMultiSelection('month',event));
$('yearOptions').addEventListener('change',event=>updateMultiSelection('year',event));

document.addEventListener('click',event=>{
 document.querySelectorAll('.multi-select details[open]').forEach(details=>{
  if(!details.contains(event.target)){details.open=false;clearMenuSearch(details.querySelector('.multi-menu'));}
 });
});
// Opening a filter menu puts the cursor in its search box.
document.querySelectorAll('.multi-select details').forEach(details=>details.addEventListener('toggle',()=>{
 if(details.open){const box=details.querySelector('.multi-search');if(box)box.focus();}
}));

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
function approvalClass(status){const s=String(status||'').toLowerCase();const map={'approved':'approval-approved','live':'status-live','pending':'approval-pending','sent for approval':'approval-sent','changes requested':'approval-changes','rejected':'approval-rejected','dropped':'approval-dropped','cancelled':'approval-cancelled'};return map[s]||'';}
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
 if(id==='id'){const idValue=c.id!==''&&c.id!=null?escapeHtml(c.id):'—';return '<button class="id-edit-trigger" type="button" data-edit="'+index+'" title="Edit campaign details">'+idValue+'</button>'; }
 if(id==='influencer_name')return influencerCell(c);
 if(id==='live_date')return liveDateCell(c);
 if(id==='category_services')return \`\${escapeHtml(c.category||'—')}<div class="handle">\${escapeHtml(c.services||'—')}</div>\`;
 if(id==='approval_status'){const s=currentApproval(c);return \`<button class="approval-trigger" type="button" data-approval="\${index}"><span class="tag \${approvalClass(s)}">\${escapeHtml(s||'Add status')}</span></button>\`;}
 if(id==='influencer_fee'||id==='agency_fee'||id==='other_cost')return c[id]!==''&&c[id]!=null?money(c[id]):'—';
 if(id==='follower_count')return c[id]!==''&&c[id]!=null?escapeHtml(fmtFollowers(c[id])):'—';
 if(id==='ad_rights_days')return c[id]!==''&&c[id]!=null?escapeHtml(c[id])+' days':'—';
 if(id==='comment_added')return c[id]?\`<span class="tag \${String(c[id]).toLowerCase()==='yes'?'status-live':''}">\${escapeHtml(c[id])}</span>\`:'—';
 if((id==='editor_assigned_to'||id==='editor_status')&&!editorAssigned(c))return '';
 if(id==='editor_assigned_to')return \`<button class="approval-trigger" type="button" data-status="editor:\${index}"><span class="tag editor-badge">\${escapeHtml(c[id]||'Add status')}</span></button>\`;
 if(id==='editor_status')return \`<button class="approval-trigger" type="button" data-status="editor:\${index}"><span class="tag \${pipelineClass(c[id])}">\${escapeHtml(c[id]||'Add status')}</span></button>\`;
 // Perf starts only when editor status is Closed: until then a grey, non-clickable label.
 if(id==='perf_team_status'&&perfLocked(c))return \`<span class="tag" style="opacity:.6">\${escapeHtml(perfLocked(c))}</span>\`;
 if(id==='per_live_date'&&perfLocked(c))return '—';
 if(id==='perf_team_status')return \`<button class="approval-trigger" type="button" data-status="perf:\${index}"><span class="tag \${pipelineClass(c[id])}">\${escapeHtml(c[id]||'—')}</span></button>\`;
 if(id==='profile_url'||id==='video_link')return c[id]?\`<a class="date-link" href="\${escapeHtml(c[id])}" target="_blank" rel="noopener noreferrer">Open ↗</a>\`:'—';
 const metric=getMetricById(id);if(metric)return calculateMetric(c,metric);
 return c[id]!==''&&c[id]!=null?escapeHtml(c[id]):'—';
}
// ---- pages of 10 rows (client side); back to page 1 when the filtered rows change ----
const PAGE_SIZE=10;
let currentPage=1, lastRowsKey='', lastRows=[];
// ---- click a column name to sort: ascending ▲, again descending ▼, a third time back to the
// filtered order. Blank values always go last. Sorting runs before paging, across every page. ----
let sortState={key:'',dir:'asc'};
const NUMERIC_COLUMNS=['id','follower_count','influencer_fee','agency_fee','other_cost','ad_rights_days'];
// The value a column sorts by: what the cell shows, as a number where it is one.
function sortValue(id,c){
 if(id==='approval_status')return currentApproval(c);
 // Campaign Date is "2026-11-24" or "Jan-2026": sort both by year, month, then day.
 if(id==='date'){const p=dateYM(c.date);return p.year?p.year+'-'+p.month+'-'+(String(c.date).slice(8,10)||'00'):(c.date||null);}
 if(id==='category_services')return (c.category||'')+' '+(c.services||'');
 if((id==='editor_assigned_to'||id==='editor_status')&&!editorAssigned(c))return '';
 if(id==='perf_team_status'&&perfLocked(c))return perfLocked(c);
 if(id==='per_live_date'&&perfLocked(c))return '';
 const metric=getMetricById(id);
 if(metric){const value=viewApi().calculateFormula?.(c,metric.formula);return Number.isFinite(value)?value:null;}
 const value=c[id];
 if(value===''||value==null)return null;
 if(NUMERIC_COLUMNS.includes(id)){const n=Number(value);return Number.isFinite(n)?n:value;}
 return value;
}
function compareSortValues(a,b){
 const aBlank=a==null||String(a).trim()==='', bBlank=b==null||String(b).trim()==='';
 if(aBlank||bBlank)return aBlank===bBlank?0:aBlank?1:-1;
 const result=typeof a==='number'&&typeof b==='number'?a-b:String(a).localeCompare(String(b),'en',{sensitivity:'base',numeric:true});
 return sortState.dir==='asc'?result:-result;
}
function sortCampaigns(rows){
 if(!sortState.key)return rows;
 const key=sortState.key;
 return rows.map(c=>({c,v:sortValue(key,c)})).sort((a,b)=>compareSortValues(a.v,b.v)).map(x=>x.c);
}
function renderCampaigns(filteredRows){
 lastRows=filteredRows;
 const entries=getViewEntries();
 // Keep the campaign ID first in every view and prevent duplicate columns.
 const visibleCols=[...new Set(['id','influencer_name',...getFixedIds(),...entries.map(x=>x.id)])];
 // A sorted column that the view no longer shows stops sorting.
 if(sortState.key&&!visibleCols.includes(sortState.key))sortState={key:'',dir:'asc'};
 const rows=sortCampaigns(filteredRows);
 const rowsKey=rows.map(c=>c.id).join('|');
 if(rowsKey!==lastRowsKey){currentPage=1;lastRowsKey=rowsKey;}
 const totalPages=Math.max(1,Math.ceil(rows.length/PAGE_SIZE));
 currentPage=Math.min(currentPage,totalPages);
 const start=(currentPage-1)*PAGE_SIZE;
 const pageRows=rows.slice(start,start+PAGE_SIZE);
 const catalog=[...getFixedColumns(),...getBaseCatalog(),...entries.filter(x=>x.kind==='metric').map(m=>({id:m.id,label:m.label}))];
 const columnLabel=id=>id==='id'?'Campaign ID':id==='influencer_name'?'Influencer Name':prettyLabel(catalog.find(c=>c.id===id)?.label||id);
 const prettyLabel=l=>/_/.test(l)?l.replace(/_+/g,' ').trim().replace(/^./,ch=>ch.toUpperCase()):l;
 $('campaignHead').innerHTML='<tr>'+visibleCols.map(id=>{
  const active=sortState.key===id, label=escapeHtml(columnLabel(id));
  const aria=active?(sortState.dir==='asc'?'ascending':'descending'):'none';
  const arrow=active?'<span class="th-arrow" aria-hidden="true">'+(sortState.dir==='asc'?'▲':'▼')+'</span>':'';
  return '<th aria-sort="'+aria+'"><button type="button" class="th-sort'+(active?' active':'')+'" data-sort="'+escapeHtml(id)+'" title="Sort by '+label+'"><span class="th-label">'+label+'</span>'+arrow+'</button></th>';
 }).join('')+'</tr>';
 $('campaignRows').innerHTML=pageRows.map(c=>{const i=campaigns.indexOf(c);return '<tr>'+visibleCols.map(id=>'<td>'+renderCell(id,c,i)+'</td>').join('')+'</tr>';}).join('');
 $('emptyState').hidden=rows.length!==0;
 $('tableCount').textContent='Showing '+rows.length+' campaigns';
 $('footerCount').textContent=rows.length>PAGE_SIZE
  ?'Showing '+(start+1)+'–'+(start+pageRows.length)+' of '+rows.length+' campaigns ('+campaigns.length+' in total)'
  :'Showing '+rows.length+' of '+campaigns.length+' campaigns';
 $('campaignPager').hidden=rows.length<=PAGE_SIZE;
 $('pagerInfo').textContent='Page '+currentPage+' of '+totalPages;
 $('pagerPrev').disabled=currentPage<=1;
 $('pagerNext').disabled=currentPage>=totalPages;
 fitFiveRows();
}
// 10 rows a page, but the table box shows the header + 5 rows; the other 5 scroll inside it.
function fitFiveRows(){
 const wrap=$('campaignTableWrap'),rows=[...$('campaignRows').rows];
 if(rows.length<=5){wrap.style.maxHeight='';return;}
 const head=$('campaignHead').offsetHeight;
 const body=rows.slice(0,5).reduce((sum,row)=>sum+row.offsetHeight,0);
 const scrollbar=wrap.offsetHeight-wrap.clientHeight;
 wrap.style.maxHeight=Math.ceil(head+body+scrollbar+1)+'px';
}
window.addEventListener('resize',fitFiveRows);
function goToPage(step){currentPage+=step;renderCampaigns(lastRows);$('campaignTableWrap').scrollTop=0;}
$('pagerPrev').addEventListener('click',()=>goToPage(-1));
$('pagerNext').addEventListener('click',()=>goToPage(1));
$('campaignHead').addEventListener('click',e=>{
 const button=e.target.closest('[data-sort]');if(!button)return;
 const key=button.dataset.sort;
 sortState=sortState.key!==key?{key,dir:'asc'}:sortState.dir==='asc'?{key,dir:'desc'}:{key:'',dir:'asc'};
 renderCampaigns(lastRows);$('campaignTableWrap').scrollTop=0;
});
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
$('clearFilters').addEventListener('click',()=>{searchFilterIds.forEach(id=>$(id).value='');filterOptions.forEach(([id])=>selectedFilters[id]=[]);selectedMonths=[];selectedYears=[defaultYear];buildFilterDropdowns();buildMultiOptions();[...document.querySelectorAll('.multi-select details')].forEach(d=>d.open=false);render();requestDateReload();});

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
window.addEventListener('brand-workspace:campaign-updated',()=>{buildFilterDropdowns();buildMultiOptions();render();}); // the save dialogs show the success toast
window.addEventListener('brand-workspace:view-changed',()=>render());
// The period's campaigns arrived from the server (Home replaced the array in place).
window.addEventListener('brand-workspace:campaigns-reloaded',()=>{
 campaigns.forEach(c=>{if(c.ad_rights_days===undefined&&c.ad_rights_months!==undefined)c.ad_rights_days=(Number(c.ad_rights_months)||0)*30;delete c.ad_rights_months;});
 buildFilterDropdowns();buildMultiOptions();render();
});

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

    // Month / Year changed in the filters: load that period from the server, then let the script redraw.
    // The array is replaced in place, so the script's `campaigns` and row indexes stay valid.
    let dateRequest = 0;
    const handleDateFilter = async (event) => {
      const requestId = ++dateRequest;
      try {
        const rows = await getCampaigns(event.detail || {});
        if (cancelled || requestId !== dateRequest) return;
        const list = window.__INFLUENCER_DASHBOARD_DATA__?.campaigns;
        if (!Array.isArray(list)) return;
        list.splice(0, list.length, ...rows);
        window.dispatchEvent(new CustomEvent("brand-workspace:campaigns-reloaded"));
      } catch (error) {
        if (!cancelled && requestId === dateRequest) toastError(error instanceof Error ? error.message : "Campaigns could not be loaded.");
      }
    };
    window.addEventListener("brand-workspace:date-filter", handleDateFilter);

    const mount = async () => {
      try {
        // Default period: this year, all months (the same as the filter's default).
        const [campaigns, views, me] = await Promise.all([
          getCampaigns({ years: [new Date().getFullYear()] }), getViews(), getCurrentUser(),
        ]);
        if (cancelled || !scriptHostRef.current) return;

        setCurrentUser(me);
        window.__INFLUENCER_DASHBOARD_DATA__ = { campaigns, views, user: me };
        window.__INFLUENCER_DASHBOARD_API__ = { updateCampaign, saveViews, lockedLabel };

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
      window.removeEventListener("brand-workspace:date-filter", handleDateFilter);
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

  // Status / approval dialogs send one new step: { status, comment, ...extras }.
  // The API appends the history row and sets the status together, then returns the saved campaign.
  const handleStatusActivity = async (activity) => {
    if (!statusDialog || statusDialog.index === null || statusDialog.index === undefined) return;
    const index = statusDialog.index;
    const localCampaigns = window.__INFLUENCER_DASHBOARD_DATA__?.campaigns;
    const base = (Array.isArray(localCampaigns) && localCampaigns[index]) || statusDialog.campaign;
    const saved = await addCampaignActivity(base.id, statusDialog.type, activity);
    if (Array.isArray(localCampaigns)) localCampaigns[index] = saved;
    setStatusDialog((prev) => (prev ? { ...prev, campaign: saved } : prev)); // refresh history
    window.dispatchEvent(new CustomEvent("brand-workspace:campaign-updated", {
      detail: { campaign: saved, index },
    }));
  };

  // `activity` already carries any stage fields (e.g. "Live" → live_date + video_link);
  // the server saves them on the campaign together with the step, in one call.
  const handleApprovalActivity = async (activity) => {
    if (approvalIndex === null || approvalIndex === undefined) return;
    const localCampaigns = window.__INFLUENCER_DASHBOARD_DATA__?.campaigns;
    const base = (Array.isArray(localCampaigns) && localCampaigns[approvalIndex]) || approvalCampaign;
    const saved = await addCampaignActivity(base.id, "approval", activity);
    if (Array.isArray(localCampaigns)) localCampaigns[approvalIndex] = saved;
    setApprovalCampaign(saved); // refresh the dialog's history
    window.dispatchEvent(new CustomEvent("brand-workspace:campaign-updated", {
      detail: { campaign: saved, index: approvalIndex },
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
    const saveKey = editCampaign.id;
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