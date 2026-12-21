import { DELIVERY_LABELS, deliverySummary, postDeliveryState } from '../utils/postDelivery.js';
import { APPROVAL_STAGES, statusOptions, hasLivePost } from '../utils/workflows.js';
import { AUDIENCE_COLUMNS, audienceSummary } from '../utils/audienceText.js';
import { passScrollToPageAtEdges } from '../utils/scrollPassThrough.js';
import { PAGE_SIZE_OPTIONS, heightToFillWindow, readPageSize, savePageSize } from '../utils/tableSizing.js';

// Draws the Home dashboard: filters, campaign table, sorting and paging. Home.jsx loads the data, puts it
// on window.__INFLUENCER_DASHBOARD_DATA__ and then calls this once.
export function startHomeDashboard() {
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
// ---- filters ----
const filterOptions=[
 ['category','category','All categories'],['poc','poc','All POCs'],
 ['region','region','All regions'],
 ['platform','platform','All platforms'],
 ['stage','approval_stage','All approval stages'],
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

// Every platform a campaign posts on: its posts' platforms (c.platform is "YouTube,Instagram").
const platformsOf=c=>{const list=(c.posts||[]).map(p=>p.platform).filter(Boolean);return list.length?list:String(c.platform||'').split(',').map(x=>x.trim()).filter(Boolean);};
function filterValues(key){
 if(key==='platform')return [...new Set(campaigns.flatMap(platformsOf))].sort((a,b)=>String(a).localeCompare(String(b)));
 const values=unique(key);
 // Stages in flow order; statuses in flow order, plus "Live" (any post live).
 if(key==='approval_stage')return [...APPROVAL_STAGES];
 if(key==='approval_status')return [...statusOptions('approval'),'Live'];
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
// Multi-select filters: nothing picked = all, and then every option shows ticked, so one or two can be
// unticked; ticking every option goes back to all. Unticking "All" (or the last option) unticks
// everything, so one or two can be ticked: the table still shows all until one is ticked, and the
// list goes back to "All" when the dropdown closes. `cleared` = the filters in that state
// ('month' / 'year' for those two).
const cleared=new Set();
const pickedOrAll=(values,total)=>values.length===total?[]:values;
const tickAll=key=>!cleared.has(key);
function buildFilterDropdown(id){
 const def=filterOptions.find(x=>x[0]===id);if(!def)return;
 const [,key,placeholder]=def, details=$(id+'Dropdown'), menu=$(id+'Options');
 const wasOpen=details.open, values=filterValues(key);
 selectedFilters[id]=selectedFilters[id].filter(v=>values.some(x=>String(x)===String(v)));
 menuList(menu).innerHTML=`<label class="multi-all"><input type="checkbox" data-filter-all="${id}" ${!selectedFilters[id].length&&tickAll(id)?'checked':''}> ${escapeHtml(placeholder)}</label>`+
  values.map(v=>`<label><input type="checkbox" data-filter-value="${id}" value="${escapeHtml(v)}" ${(!selectedFilters[id].length&&tickAll(id))||selectedFilters[id].some(x=>String(x)===String(v))?'checked':''}> ${escapeHtml(v)}</label>`).join('');
 $(id+'Summary').textContent=dropdownSummary(selectedFilters[id],placeholder);
 applyMenuSearch(menu);
 details.open=wasOpen;
}
function buildFilterDropdowns(){filterOptions.forEach(([id])=>buildFilterDropdown(id));}
function updateFilterSelection(id,event){
 if(event.target.matches('.multi-search'))return;
 if(event.target.matches('[data-filter-all]')){selectedFilters[id]=[];event.target.checked?cleared.delete(id):cleared.add(id);}
 else {const boxes=$(id+'Options').querySelectorAll(`[data-filter-value="${id}"]`);const ticked=[...boxes].filter(x=>x.checked).map(x=>x.value);selectedFilters[id]=pickedOrAll(ticked,boxes.length);ticked.length?cleared.delete(id):cleared.add(id);}
 buildFilterDropdown(id);render();
}
filterOptions.forEach(([id])=>$(id+'Options').addEventListener('change',event=>updateFilterSelection(id,event)));

// Month/Year filters use the date column ("2026-11-24" or "Jan-2026").
const MONTH_KEYS=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
function dateYM(v){const t=String(v??'').trim();let m=t.match(/^(\d{4})-(\d{2})/);if(m)return{year:m[1],month:m[2]};m=t.match(/^([A-Za-z]{3})[A-Za-z]*[-\s](\d{4})$/);if(m){const i=MONTH_KEYS.indexOf(m[1].toLowerCase());if(i>=0)return{year:m[2],month:String(i+1).padStart(2,'0')};}return{year:'',month:''};}
function buildMultiOptions(){
 menuList($('monthOptions')).innerHTML='<label class="multi-all"><input type="checkbox" id="allMonths" '+(!selectedMonths.length&&tickAll('month')?'checked':'')+'> All months</label>'+monthNames.map((m,i)=>`<label><input type="checkbox" data-month="${i+1}" ${(!selectedMonths.length&&tickAll('month'))||selectedMonths.includes(i+1)?'checked':''}> ${m}</label>`).join('');
 const years=[...new Set([...Array.from({length:5},(_,i)=>defaultYear-i),...selectedYears])].sort((a,b)=>a-b);
 menuList($('yearOptions')).innerHTML='<label class="multi-all"><input type="checkbox" id="allYears" '+(!selectedYears.length&&tickAll('year')?'checked':'')+'> All years</label>'+years.map(y=>`<label><input type="checkbox" data-year="${y}" ${(!selectedYears.length&&tickAll('year'))||selectedYears.includes(y)?'checked':''}> ${y}</label>`).join('');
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
 if(event.target.id===allId){if(isMonth)selectedMonths=[];else selectedYears=[];event.target.checked?cleared.delete(type):cleared.add(type);}
 else {const boxes=[...document.querySelectorAll(`[${attribute}]`)];const ticked=boxes.filter(x=>x.checked).map(x=>Number(x.getAttribute(attribute)));const values=pickedOrAll(ticked,boxes.length);if(isMonth)selectedMonths=values;else selectedYears=values;ticked.length?cleared.delete(type):cleared.add(type);}
 buildMultiOptions();render();requestDateReload();
}
// Month / Year are filtered on the server: ask Home (React) to load that period again.
// Ticking several months in a row sends one request, 250 ms after the last tick.
let dateReloadTimer=0;
function requestDateReload(){
 $('tableCount').textContent='Loading…';
 clearTimeout(dateReloadTimer);
 dateReloadTimer=setTimeout(()=>{
  if(!$('campaignRows'))return; // Home was left meanwhile
  window.dispatchEvent(new CustomEvent('brand-workspace:date-filter',{detail:{years:selectedYears.slice(),months:selectedMonths.slice()}}));
 },250);
}
$('monthOptions').addEventListener('change',event=>updateMultiSelection('month',event));
// A dropdown closed with nothing ticked goes back to "All" (every option ticked).
filterOptions.forEach(([id])=>$(id+'Dropdown')?.addEventListener('toggle',e=>{if(!e.target.open&&cleared.delete(id))buildFilterDropdown(id);}));
['month','year'].forEach(type=>$(type+'Dropdown')?.addEventListener('toggle',e=>{if(!e.target.open&&cleared.delete(type))buildMultiOptions();}));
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

// "Live" in the approval status filter = at least one of the campaign's posts is Live (workflows.js, hasLivePost).
function getFiltered(){
 // The search boxes are read once per filtering, not once per campaign.
 const search={};searchFilterIds.forEach(id=>{search[id]=$(id).value.trim().toLowerCase();});
 const val=id=>search[id];
 return campaigns.filter(c=>{
  if(selectedFilters.category.length&&!selectedFilters.category.some(v=>String(c.category||'').toLowerCase()===String(v).toLowerCase()))return false;
  if(selectedMonths.length&&!selectedMonths.includes(Number(dateYM(c.date).month)))return false;
  if(selectedYears.length&&!selectedYears.includes(Number(dateYM(c.date).year)))return false;
  if(val('influencer')&&!String(c.influencer_name||'').toLowerCase().includes(val('influencer')))return false;
  // any of its posts' profiles (a campaign can be on Instagram and YouTube)
  if(val('profile')&&![c.profile_url,...(c.posts||[]).map(p=>p.profile_url)].some(u=>String(u||'').toLowerCase().includes(val('profile'))))return false;
  // Platform: shown when ANY of the campaign's posts is on a chosen platform.
  if(selectedFilters.platform.length){const mine=platformsOf(c).map(x=>x.toLowerCase());if(!selectedFilters.platform.some(v=>mine.includes(String(v).toLowerCase())))return false;}
  for(const [id,key] of filterOptions){
   if(id==='platform')continue; // checked above
   const actual=c[key];
   if(selectedFilters[id].length&&!selectedFilters[id].some(v=>String(actual||'').toLowerCase()===String(v).toLowerCase()||(id==='approval'&&String(v).toLowerCase()==='live'&&hasLivePost(c))))return false;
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

// ---- posts: one campaign (one cost) can have several posts, e.g. Instagram reel + story + YouTube video.
// With 2+ posts the name cell shows "3 posts · 2 live ▾"; a click opens the posts under
// the row. "Expand all posts" opens every filtered campaign's posts. A campaign with ONE post shows
// its platform instead: "IG ↗". Followers have their own column.
// Delivery states (live / not live) come from utils/postDelivery.js.
const expandedPosts=new Set(); // campaign ids whose posts are open
const expandedProfiles=new Set(); // campaign ids whose audience + quote cells show every line
const hasManyPosts=c=>(c.posts||[]).length>1;
const DELIVERY_TAG={live:'status-live',not_live:'approval-pending'};
// One link per distinct profile of the posts, named by platform: [{platform, url}].
function profileLinks(c){
 const seen=new Map();
 (c.posts||[]).forEach(p=>{const url=String(p.profile_url||'').trim();if(url&&!seen.has(url))seen.set(url,p.platform||'Profile');});
 return [...seen].map(([url,platform])=>({platform,url}));
}
// Colour of a platform's name: Instagram violet, YouTube red (CampaignTable.jsx styles).
// Short platform name under the influencer name (full name in the tooltip): YouTube → YT, Instagram → IG.
const platformShort=p=>({youtube:'YT',instagram:'IG'})[String(p||'').toLowerCase()]||String(p||'');
const platformClass=p=>{const k=String(p||'').toLowerCase();return k==='instagram'?' platform-instagram':k==='youtube'?' platform-youtube':'';};
function influencerCell(c,index){
 const name=escapeHtml(c.influencer_name||'Unnamed influencer');
 const profiles=profileLinks(c);
 // Two or more profiles (e.g. Instagram + YouTube): the name is plain text and each profile gets
 // its own link under it, so it is clear which one opens.
 if(profiles.length>1){
  const links=profiles.map(p=>'<a class="date-link'+platformClass(p.platform)+'" href="'+escapeHtml(p.url)+'" target="_blank" rel="noopener noreferrer" title="Open '+escapeHtml(p.platform)+' profile">'+escapeHtml(platformShort(p.platform))+' ↗</a>').join(' · ');
  return '<span class="person-link" title="'+name+'">'+name+'</span><div class="handle">'+links+'</div>'+postsToggle(c,index);
 }
 const nameMarkup=c.profile_url
  ? '<a class="person-link" href="'+escapeHtml(c.profile_url)+'" target="_blank" rel="noopener noreferrer" title="Open influencer profile">'+name+' ↗</a>'
  : '<span class="person-link" title="'+name+'">'+name+'</span>';
 if(hasManyPosts(c))return nameMarkup+postsToggle(c,index);
 // One post: its platform under the name, like a multi-platform campaign ("Instagram ↗").
 const platform=String((c.posts||[])[0]?.platform||c.platform||'').trim();
 if(platform){
  const platformMarkup=c.profile_url
   ? '<a class="date-link'+platformClass(platform)+'" href="'+escapeHtml(c.profile_url)+'" target="_blank" rel="noopener noreferrer" title="Open '+escapeHtml(platform)+' profile">'+escapeHtml(platformShort(platform))+' ↗</a>'
   : '<span class="'+platformClass(platform).trim()+'" title="'+escapeHtml(platform)+'">'+escapeHtml(platformShort(platform))+'</span>';
  return '<span class="person-link" title="'+name+'">'+name+'</span><div class="handle">'+platformMarkup+'</div>';
 }
 return nameMarkup;
}
// "3 posts · 2 live" under the name (empty for a single-post campaign). Only a label: the posts
// open and close with the arrow at the end of the row (postsExpander).
function postsToggle(c){
 if(!hasManyPosts(c))return '';
 const d=deliverySummary(c.posts);
 return '<span class="posts-toggle" title="'+escapeHtml(c.posts_summary||d.total+' posts')+'">'+escapeHtml(d.total+' posts · '+d.live+' live')+'</span>';
}
// The arrow in the last column that opens / closes a campaign's posts. Shown on every row; on a
// single-post campaign it does nothing (no data-posts, so the click handler ignores it).
function postsExpander(c,index){
 if(!hasManyPosts(c))return '<button type="button" class="posts-expander" aria-disabled="true" tabindex="-1" title="Only one post"><span aria-hidden="true">▾</span></button>';
 const open=expandedPosts.has(c.id);
 const tip=(open?'Hide':'Show')+' posts';
 return '<button type="button" class="posts-expander'+(open?' open':'')+'" data-posts="'+index+'" aria-expanded="'+open+'" aria-label="'+tip+'" title="'+tip+'"><span aria-hidden="true">▾</span></button>';
}
const POSTS_PANEL_COLUMNS=['Post','Platform','Followers','Post status','Live date','Views','Likes','Comments','Shares','Reposts','Saves','Engagement','Comment added'];
const POSTS_NUMERIC=new Set(['Influencer fee','Agency fee','Other cost','Total cost','Views','Likes','Comments','Shares','Reposts','Saves','Engagement']);
const postsHead=cols=>cols.map(h=>'<th'+(POSTS_NUMERIC.has(h)?' class="num"':'')+'>'+h+'</th>').join('');
const POSTS_COST_COLUMNS=['Post','Platform','Followers','Post status','Influencer fee','Agency fee','Other cost','Total cost'];
// A campaign's opened posts: costs per post in the Shortlisting view (view.posts === "cost"),
// live date and performance in the others.
function postsPanel(c){
 const num=v=>v!==''&&v!=null?Number(v).toLocaleString('en-IN'):'—';
 const link=(url,text)=>url?'<a class="date-link" href="'+escapeHtml(url)+'" target="_blank" rel="noopener noreferrer">'+text+' ↗</a>':text;
 const POST_STATUS_TAG={Live:'approval-approved',Pending:'approval-pending',Dropped:'approval-dropped'};
 const postCells=p=>'<td>Post '+escapeHtml(p.post_no)+'</td>'
  +'<td><strong class="'+platformClass(p.platform).trim()+'">'+escapeHtml(p.platform||'Not set')+'</strong>'+(p.post_type?'<div class="handle">'+escapeHtml(p.post_type)+'</div>':'')+'</td>'
  // Followers: the count, linked to the profile when there is one.
  +'<td>'+(()=>{const n=p.follower_count!==''&&p.follower_count!=null?escapeHtml(fmtFollowers(p.follower_count)):'';return p.profile_url?link(p.profile_url,n||'Profile'):(n||'—');})()+'</td>'
  // Post status: Pending / Live / Dropped
  +'<td>'+(()=>{const st=p.post_status||'Pending';return '<span class="tag '+(POST_STATUS_TAG[st]||'approval-pending')+'">'+escapeHtml(st)+'</span>';})()+'</td>';
 if(getActiveView()?.posts==='cost'){
  const fee=v=>v!==''&&v!=null?money(v):'—';
  const cost=p=>['influencer_fee','agency_fee','other_cost'].reduce((s,k)=>s+(Number(p[k])||0),0);
  const active=(c.posts||[]).filter(p=>p.post_status!=='Dropped');
  const sum=k=>active.reduce((s,p)=>s+(Number(p[k])||0),0);
  const rows=(c.posts||[]).map(p=>'<tr>'+postCells(p)+'<td class="num">'+fee(p.influencer_fee)+'</td><td class="num">'+fee(p.agency_fee)+'</td><td class="num">'+fee(p.other_cost)+'</td><td class="num">'+money(cost(p))+'</td></tr>').join('');
  const total='<tr class="posts-total"><td colspan="4">Total</td><td class="num">'+money(sum('influencer_fee'))+'</td><td class="num">'+money(sum('agency_fee'))+'</td><td class="num">'+money(sum('other_cost'))+'</td><td class="num">'+money(active.reduce((s,p)=>s+cost(p),0))+'</td></tr>';
  return '<div class="posts-panel"><table class="posts-table"><thead><tr>'+postsHead(POSTS_COST_COLUMNS)+'</tr></thead><tbody>'+rows+total+'</tbody></table></div>';
 }
 const liveCell=p=>{
  if(p.live_date)return link(p.video_link,dateLabel(p.live_date));
  const state=postDeliveryState(p);
  return '<span class="tag '+DELIVERY_TAG[state]+'">'+escapeHtml(DELIVERY_LABELS[state])+'</span>';
 };
 const rows=(c.posts||[]).map(p=>'<tr>'
  +postCells(p)
  +'<td>'+liveCell(p)+'</td>'
  +['views','likes','comments','shares','reposts','saves'].map(k=>'<td class="num">'+num(p[k])+'</td>').join('')
  +'<td class="num">'+(p.live_date?num(p.total_engagement):'—')+'</td>'
  +'<td>'+(p.comment_added?escapeHtml(p.comment_added):'—')+'</td>'
  +'</tr>').join('');
 return '<div class="posts-panel"><table class="posts-table"><thead><tr>'+postsHead(POSTS_PANEL_COLUMNS)+'</tr></thead><tbody>'
  +rows+'</tbody></table></div>';
}
// "Expand all posts" / "Collapse all posts": every filtered campaign with 2+ posts (all pages).
function updateExpandAllButton(rows){
 const button=$('postsExpandAll');if(!button)return;
 const many=rows.filter(hasManyPosts);
 button.hidden=many.length===0;
 const allOpen=many.length>0&&many.every(c=>expandedPosts.has(c.id));
 button.textContent=allOpen?'Collapse all posts':'Expand all posts';
 button.setAttribute('aria-pressed',String(allOpen));
}
// "Expand all metrics" / "Collapse all metrics": the audience + quote cells of every filtered campaign
// that has any of them (all pages). Hidden when the view shows none of those columns.
const hasProfile=c=>AUDIENCE_COLUMNS.some(id=>audienceSummary(id,c));
const viewHasProfile=()=>getViewEntries().some(x=>AUDIENCE_COLUMNS.includes(x.id));
function updateExpandProfilesButton(rows){
 const button=$('profilesExpandAll');if(!button)return;
 const withData=viewHasProfile()?rows.filter(hasProfile):[];
 button.hidden=withData.length===0;
 const allOpen=withData.length>0&&withData.every(c=>expandedProfiles.has(c.id));
 button.textContent=allOpen?'Collapse all metrics':'Expand all metrics';
 button.setAttribute('aria-pressed',String(allOpen));
}
function toggleAllProfiles(){
 const withData=lastRows.filter(hasProfile);
 const allOpen=withData.every(c=>expandedProfiles.has(c.id));
 withData.forEach(c=>allOpen?expandedProfiles.delete(c.id):expandedProfiles.add(c.id));
 renderCampaigns(lastRows);
}
function toggleAllPosts(){
 const many=lastRows.filter(hasManyPosts);
 const allOpen=many.every(c=>expandedPosts.has(c.id));
 many.forEach(c=>allOpen?expandedPosts.delete(c.id):expandedPosts.add(c.id));
 renderCampaigns(lastRows);
}
function liveDateCell(c){const label=dateLabel(c.live_date);return c.video_link?`<a class="date-link" href="${escapeHtml(c.video_link)}" target="_blank" rel="noopener noreferrer" title="Open campaign video">${label} ↗</a>`:label;}

// On a campaign with 2+ posts these columns are a summary of its posts (see 0012_campaign_posts.sql),
// so the cell says which: "earliest of 3 posts", "highest of 3 posts", "total of 3 posts".
// Custom metrics (CPV etc.) are left alone: they are per campaign by design.
const POSTS_NOTE={live_date:'earliest',follower_count:'highest',views:'total',total_engagement:'total',
 likes:'total',comments:'total',shares:'total',reposts:'total',saves:'total'};
function renderCell(id,c,index){
 const html=cellHtml(id,c,index), kind=POSTS_NOTE[id];
 if(!kind||!hasManyPosts(c)||html==='—')return html;
 const n=c.posts.length;
 return html+'<div class="handle" title="'+(kind==='total'?'Sum of':kind==='earliest'?'Earliest live date of':'Highest follower count of')+' this campaign\'s '+n+' posts">'+kind+' of '+n+' posts</div>';
}
function cellHtml(id,c,index){
 if(id==='id'){const idValue=c.id!==''&&c.id!=null?escapeHtml(c.id):'—';return '<button class="id-edit-trigger" type="button" data-edit="'+index+'" title="Edit campaign details">'+idValue+'</button>'; }
 if(id==='influencer_name')return influencerCell(c,index);
 if(id==='live_date')return liveDateCell(c);
 if(id==='created_at')return dateLabel(String(c.created_at||'').slice(0,10));
 // Audience / First quote: bold main value, muted second line, the full list on hover.
 if(AUDIENCE_COLUMNS.includes(id)){
  const s=audienceSummary(id,c);if(!s)return '—';
  // A click on any of these cells opens / closes all of them for the row (expandedProfiles).
  if(expandedProfiles.has(c.id)){
   const t=s.table, tr=(cells,tag)=>'<tr>'+cells.map(v=>`<${tag}>${escapeHtml(v)}</${tag}>`).join('')+'</tr>';
   return `<div class="summary-cell open" data-profile="${index}" title="Click to close"><table class="mini-table">${t.head?'<thead>'+tr(t.head,'th')+'</thead>':''}<tbody>${t.rows.map(r=>tr(r,'td')).join('')}</tbody>${t.foot?'<tfoot>'+tr(t.foot,'td')+'</tfoot>':''}</table></div>`;
  }
  return `<div class="summary-cell" data-profile="${index}" title="${escapeHtml((s.detail?s.detail+'\n\n':'')+'Click to open the full profile')}"><div class="summary-main">${escapeHtml(s.main)} <span class="summary-caret" aria-hidden="true">▾</span></div>${s.sub?`<div class="handle">${escapeHtml(s.sub)}</div>`:''}</div>`;
 }
 if(id==='category_services')return `${escapeHtml(c.category||'—')}<div class="handle">${escapeHtml(c.services||'—')}</div>`;
 // "Negotiation · Sent for approval", coloured by the status.
 if(id==='approval_status'){const s=currentApproval(c);return `<button class="approval-trigger" type="button" data-approval="${index}"><span class="tag ${approvalClass(c.approval_status)}">${escapeHtml(s||'Add status')}</span></button>`;}
 if(id==='influencer_fee'||id==='agency_fee'||id==='other_cost'||id==='total_cost'||id==='cost_per_redeemed_order')return c[id]!==''&&c[id]!=null?money(c[id]):'—';
 if(id==='follower_count')return c[id]!==''&&c[id]!=null?escapeHtml(fmtFollowers(c[id])):'—';
 if(id==='ad_rights_days')return c[id]!==''&&c[id]!=null?escapeHtml(c[id])+' days':'—';
 if(id==='comment_added')return c[id]?`<span class="tag ${String(c[id]).toLowerCase()==='yes'?'status-live':''}">${escapeHtml(c[id])}</span>`:'—';
 // Editor / perf columns sum up the campaign's ad videos ("2 of 3 ready"); a click opens only its Ad Videos.
 if(id==='ad_video_editors'||id==='ad_videos_ready'||id==='ad_videos_live'){
  const videos=c.ad_videos||[];
  if(!videos.length)return id!=='ad_videos_live'?'<button class="approval-trigger" type="button" data-videos="'+index+'" title="Open ad videos"><span class="tag" style="opacity:.6">No ad videos</span></button>':'—';
  const text=id==='ad_video_editors'?(c[id]||'Unassigned'):c[id];
  return `<button class="approval-trigger" type="button" data-videos="${index}" title="Open ad videos"><span class="tag ${id==='ad_video_editors'?'editor-badge':''}">${escapeHtml(text||'—')}</span></button>`;
 }
 if(id==='first_ad_live_date'||id==='ad_video_assigned_date')return dateLabel(c[id]);
 if(id==='ad_video_links'){
  const urls=(c.ad_videos||[]).filter(v=>v.editor_output_url);
  return urls.length?urls.map(v=>`<a class="date-link" href="${escapeHtml(v.editor_output_url)}" target="_blank" rel="noopener noreferrer">Ad Video ${v.video_no} ↗</a>`).join('<br>'):'—';
 }
 if(id==='profile_url'||id==='video_link')return c[id]?`<a class="date-link" href="${escapeHtml(c[id])}" target="_blank" rel="noopener noreferrer">Open ↗</a>`:'—';
 const metric=getMetricById(id);if(metric)return calculateMetric(c,metric);
 return c[id]!==''&&c[id]!=null?escapeHtml(c[id]):'—';
}
// ---- pages of rows (client side, rows per page remembered); back to page 1 when the filtered rows change ----
let pageSize=readPageSize('home');
let currentPage=1, lastRowsKey='', lastRows=[];
// ---- click a column name to sort: ascending ▲, again descending ▼, a third time back to the
// filtered order. Blank values always go last. Sorting runs before paging, across every page. ----
let sortState={key:'',dir:'asc'};
// Numbers are right-aligned (header too) so digits line up; text stays left-aligned. Campaign ID is an
// identifier, not a quantity, so it stays left.
const isNumericColumn=id=>id!=='id'&&(NUMERIC_COLUMNS.includes(id)||Boolean(viewApi().isNumeric?.(id)));
const NUMERIC_COLUMNS=['id','follower_count','influencer_fee','agency_fee','other_cost','total_cost','cost_per_redeemed_order','ad_rights_days'];
// The value a column sorts by: what the cell shows, as a number where it is one.
function sortValue(id,c){
 if(id==='approval_status')return currentApproval(c);
 if(AUDIENCE_COLUMNS.includes(id))return audienceSummary(id,c)?.sort??null; // female %, biggest share, quote total
 // Campaign Date is "2026-11-24" or "Jan-2026": sort both by year, month, then day.
 if(id==='date'){const p=dateYM(c.date);return p.year?p.year+'-'+p.month+'-'+(String(c.date).slice(8,10)||'00'):(c.date||null);}
 if(id==='category_services')return (c.category||'')+' '+(c.services||'');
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
// Opened posts fill the visible width of the table (not the whole, possibly much wider, row).
function sizePostsPanels(){
 const wrap=$('campaignRows')?.closest('.table-wrap');
 if(wrap)wrap.style.setProperty('--posts-panel-width',Math.max(320,wrap.clientWidth-24)+'px');
}
window.addEventListener('resize',sizePostsPanels);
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
 const totalPages=Math.max(1,Math.ceil(rows.length/pageSize));
 currentPage=Math.min(currentPage,totalPages);
 const start=(currentPage-1)*pageSize;
 const pageRows=rows.slice(start,start+pageSize);
 const catalog=[...getFixedColumns(),...getBaseCatalog(),...entries.filter(x=>x.kind==='metric').map(m=>({id:m.id,label:m.label}))];
 const columnLabel=id=>id==='id'?'Campaign ID':id==='influencer_name'?'Influencer Name':prettyLabel(catalog.find(c=>c.id===id)?.label||id);
 const prettyLabel=l=>/_/.test(l)?l.replace(/_+/g,' ').trim().replace(/^./,ch=>ch.toUpperCase()):l;
 const numCols=new Set(visibleCols.filter(isNumericColumn));
 $('campaignHead').innerHTML='<tr>'+visibleCols.map(id=>{
  const active=sortState.key===id, label=escapeHtml(columnLabel(id));
  const aria=active?(sortState.dir==='asc'?'ascending':'descending'):'none';
  const arrow=active?'<span class="th-arrow" aria-hidden="true">'+(sortState.dir==='asc'?'▲':'▼')+'</span>':'';
  return '<th'+(isNumericColumn(id)?' class="num"':'')+' aria-sort="'+aria+'"><button type="button" class="th-sort'+(active?' active':'')+'" data-sort="'+escapeHtml(id)+'" title="Sort by '+label+'"><span class="th-label">'+label+'</span>'+arrow+'</button></th>';
 }).join('')+'<th class="expander-col" title="Open or close the campaign\'s posts">Posts</th></tr>';
 sizePostsPanels();
 $('campaignRows').innerHTML=pageRows.map(c=>{const i=campaigns.indexOf(c);
  const row='<tr>'+visibleCols.map(id=>(numCols.has(id)?'<td class="num">':'<td>')+renderCell(id,c,i)+'</td>').join('')+'<td class="expander-col">'+postsExpander(c,i)+'</td></tr>';
  return expandedPosts.has(c.id)&&hasManyPosts(c)?row+'<tr class="posts-row"><td colspan="'+(visibleCols.length+1)+'">'+postsPanel(c)+'</td></tr>':row;
 }).join('');
 $('emptyState').hidden=rows.length!==0;
 $('tableCount').textContent='Showing '+rows.length+' campaigns';
 $('footerCount').textContent=rows.length>pageSize
  ?'Showing '+(start+1)+'–'+(start+pageRows.length)+' of '+rows.length+' campaigns ('+campaigns.length+' in total)'
  :'Showing '+rows.length+' of '+campaigns.length+' campaigns';
 updateExpandAllButton(rows);
 updateExpandProfilesButton(rows);
 $('campaignPager').hidden=rows.length<=PAGE_SIZE_OPTIONS[0];
 $('pagerInfo').textContent='Page '+currentPage+' of '+totalPages;
 $('pagerPrev').disabled=currentPage<=1;
 $('pagerNext').disabled=currentPage>=totalPages;
 fitWindowHeight();
}
// The table box fills the window below the app's top bar; its rows scroll inside it.
function fitWindowHeight(){
 const wrap=$('campaignTableWrap');
 wrap.style.maxHeight=heightToFillWindow(wrap)+'px';
}
// At most once per frame while the window is being resized.
let fitFrame=0;
window.addEventListener('resize',()=>{cancelAnimationFrame(fitFrame);fitFrame=requestAnimationFrame(fitWindowHeight);});
function goToPage(step){currentPage+=step;renderCampaigns(lastRows);$('campaignTableWrap').scrollTop=0;}
passScrollToPageAtEdges($('campaignTableWrap'));
$('pagerPrev').addEventListener('click',()=>goToPage(-1));
$('pagerSize').value=String(pageSize);
$('pagerSize').addEventListener('change',e=>{pageSize=Number(e.target.value);savePageSize('home',pageSize);currentPage=1;renderCampaigns(lastRows);$('campaignTableWrap').scrollTop=0;});
$('postsExpandAll')?.addEventListener('click',toggleAllPosts);
$('profilesExpandAll')?.addEventListener('click',toggleAllProfiles);
$('pagerNext').addEventListener('click',()=>goToPage(1));
$('campaignHead').addEventListener('click',e=>{
 const button=e.target.closest('[data-sort]');if(!button)return;
 const key=button.dataset.sort;
 sortState=sortState.key!==key?{key,dir:'asc'}:sortState.dir==='asc'?{key,dir:'desc'}:{key:'',dir:'asc'};
 renderCampaigns(lastRows);$('campaignTableWrap').scrollTop=0;
});
function render(){
 if(!$('campaignRows'))return; // Home was left while a delayed redraw was waiting
 const rows=getFiltered();
 renderCampaigns(rows);
 $('filterSummary').textContent=rows.length+' campaign'+(rows.length===1?'':'s');
 const active=filterOptions.filter(([id])=>selectedFilters[id].length).length+searchFilterIds.filter(id=>$(id).value.trim()!=='').length+(selectedMonths.length?1:0)+(selectedYears.length?1:0);
 $('activeFilters').textContent=active?active+' filter group'+(active===1?'':'s')+' applied':'Current month selected';
}
// Typing in a search box redraws the table 150 ms after the last key, not on every key.
let searchTimer=0;
searchFilterIds.forEach(id=>$(id).addEventListener('input',()=>{clearTimeout(searchTimer);searchTimer=setTimeout(render,150);}));
$('clearFilters').addEventListener('click',()=>{cleared.clear();searchFilterIds.forEach(id=>$(id).value='');filterOptions.forEach(([id])=>selectedFilters[id]=[]);selectedMonths=[];selectedYears=[defaultYear];buildFilterDropdowns();buildMultiOptions();[...document.querySelectorAll('.multi-select details')].forEach(d=>d.open=false);render();requestDateReload();});

function showModal(id){$(id).hidden=false;document.body.style.overflow='hidden';}
function hideModal(id){$(id).hidden=true;document.body.style.overflow='';}

function openEditor(index){
 const record=campaigns[index];if(!record)return;
 window.dispatchEvent(new CustomEvent('brand-workspace:edit-campaign',{detail:{campaign:{...record},index}}));
}

// ---- approval dialog is owned by <ApprovalDialog> (React); row click just opens it ----
function openApproval(index){const record=campaigns[index];if(!record)return;window.dispatchEvent(new CustomEvent('brand-workspace:open-approval',{detail:{campaign:{...record},index}}));}
// ---- ad videos dialog is owned by <AdVideosDialog> (React) ----
function openVideos(index){const record=campaigns[index];if(!record)return;window.dispatchEvent(new CustomEvent('brand-workspace:open-ad-videos',{detail:{campaign:{...record}}}));}

// ---- row clicks ----
$('campaignRows').addEventListener('click',e=>{
 const videos=e.target.closest('[data-videos]');if(videos){openVideos(Number(videos.dataset.videos));return;}
 const profile=e.target.closest('[data-profile]');if(profile){const c=campaigns[Number(profile.dataset.profile)];if(c){expandedProfiles.has(c.id)?expandedProfiles.delete(c.id):expandedProfiles.add(c.id);renderCampaigns(lastRows);}return;}
 const posts=e.target.closest('[data-posts]');if(posts){const c=campaigns[Number(posts.dataset.posts)];if(c){expandedPosts.has(c.id)?expandedPosts.delete(c.id):expandedPosts.add(c.id);renderCampaigns(lastRows);}return;}
 const edit=e.target.closest('[data-edit]');if(edit){openEditor(Number(edit.dataset.edit));return;}
 const approval=e.target.closest('[data-approval]');if(approval){openApproval(Number(approval.dataset.approval));return;}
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
}
