'use strict';
importScripts('policy.js');
const BUILD = '1.0.3-r20261206.15';
let listError = '';
const openingTabs = new Set();

// A persisted network rule runs inside Chrome's request pipeline, without
// waiting for the MV3 worker. It covers external app launches and tabs alike.
const GLOBAL_RULE_ID = 1;
const EMERGENCY_RULE_ID = 2; // persisted, higher priority than any normal grant
const POLICY_BARRIER_ID = 3; // independent crash-safe guard during policy transactions
const FAILSAFE_RULESET_ID = 'failsafe';
const FAILSAFE_RULE_ID = 1;
const GLOBAL_PRIORITY = 10;
const ONE_TIME_PRIORITY = 100;
const WHITE_PRIORITY = 50; // native main-frame allow; black rules retain priority 200
const GRANT_MIN_ID = 10000;
const GRANT_TTL_MS = 25000;
// Recent visit hints are observational only; never authorize a request.
const RECENT_VISIT_MS = 25000;
const VISIT_LIMIT = 512;
const recentVisits = new Map();
// Recovery only for already-intercepted confirmation documents, not a visit counter.
const autoRecovery = new Map();
const EVENT_KEY = 'leg_events';
const UI_KEY = 'leg_ui';
const PREFILL_KEY = 'leg_menu_prefill';
let prefillQueue = Promise.resolve();
const BACKUP_KEY = 'leg_lists_backup_v1';
const LIST_KEY = 'leg_lists_v1';
const LIST_BASE = 1000, LIST_LIMIT = 300, LIST_RULE_END = LIST_BASE + 2*LIST_LIMIT;
let listFault = true; // Unknown until the persisted policy has been verified.
const DEFAULT_POSITION = Object.freeze({top:0,right:110});
const DEFAULT_UI = Object.freeze({name:'未命名浏览器',show:true,position:DEFAULT_POSITION});
const MAX_NAME_LENGTH = 24;
const MAX_EVENTS = 100;
const CONFIRM_PREFIX = chrome.runtime.getURL('confirm.html') + '#';
const activeGrants = new Map();
let grantRuleId = GRANT_MIN_ID;
let ruleQueue = Promise.resolve();
let logQueue = Promise.resolve();
let uiWriteQueue = Promise.resolve();
let globalReady = false;
let grantCleanupFault = false;
let lastError = '';
let logStorageSafe = false;
let storageAccessReady;
function ensureStorageAccess(){
  if (storageAccessReady) return storageAccessReady;
  storageAccessReady = Promise.resolve().then(()=>chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }))
  .then(() => { logStorageSafe = true; })
  .catch(async error => {
    // Chrome exposes storage.local to content scripts by default. Never write
    // navigation history if trusted-context isolation could not be enforced.
    console.warn('[LEG] privacy isolation failed; persistent logging disabled');
    try { await chrome.storage.local.remove(EVENT_KEY); } catch { /* diagnostic only */ }
  }).finally(()=>{ if(!logStorageSafe) storageAccessReady=undefined; });
  return storageAccessReady;
}
ensureStorageAccess();

function normalizeName(value) {
  if (typeof value !== 'string') throw new Error('备注必须是文字');
  const cleaned = value.replace(/[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g,' ').replace(/\s+/g,' ').trim();
  return cleaned.slice(0, MAX_NAME_LENGTH) || DEFAULT_UI.name;
}
function normalizePosition(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) ||
      !Number.isInteger(raw.top) || !Number.isInteger(raw.right) ||
      raw.top < 0 || raw.top > 8192 || raw.right < 0 || raw.right > 8192 ||
      Object.keys(raw).some(key => !['top','right'].includes(key))) {
    throw new Error('悬浮标签位置无效');
  }
  return {top:raw.top,right:raw.right};
}
async function readUi() {
  await ensureStorageAccess();
  if (!logStorageSafe) throw new Error('设置存储不可用');
  const data = await chrome.storage.local.get(UI_KEY);
  const raw = data[UI_KEY];
  return {
    name: typeof raw?.name === 'string' ? normalizeName(raw.name) : DEFAULT_UI.name,
    show: raw?.show !== false,
    position: raw?.position === undefined ? {...DEFAULT_POSITION} :
      (() => { try { return normalizePosition(raw.position); } catch { return {...DEFAULT_POSITION}; } })()
  };
}
async function broadcastUi(state) {
  try {
    const tabs = await chrome.tabs.query({});
    await Promise.allSettled(tabs.filter(tab => Number.isInteger(tab.id))
      .map(tab => chrome.tabs.sendMessage(tab.id,{type:'leg-ui-changed',ui:state})));
    // Extension pages (e.g. confirm.html) are not content-script targets.
    // A separate extension-runtime message updates the label there as well.
    await chrome.runtime.sendMessage({type:'leg-ui-changed',ui:state}).catch(() => {});
  } catch { /* Newly opened pages will read the saved profile settings. */ }
}
function saveUi(changes) {
  // Popup and floating labels in different tabs may update different fields at
  // the same time. Serialize read/merge/write to prevent lost settings.
  const task = uiWriteQueue.catch(() => {}).then(async () => {
    const current = await readUi();
    const next = {...current};
    if (Object.hasOwn(changes,'name')) next.name = normalizeName(changes.name);
    if (Object.hasOwn(changes,'show')) {
      if (typeof changes.show !== 'boolean') throw new Error('显示状态无效');
      next.show = changes.show;
    }
    if (Object.hasOwn(changes,'position')) next.position = normalizePosition(changes.position);
    await chrome.storage.local.set({[UI_KEY]:next});
    await broadcastUi(next);
    updateActionTitle(next.name);
    return next;
  });
  uiWriteQueue = task.catch(() => {});
  return task;
}
function safeUrl(url) {
  if (!GuardPolicy.isWebUrl(url)) return false;
  const u = new URL(url); return !u.username && !u.password;
}
function host(url) { return GuardPolicy.domainOnly(url); }
function exactRegex(url) {
  // One-time grants and persistent exact rules must use identical matching.
  // Only the fragment is ignored, just as in the stored list policy.
  const u = new URL(url); u.hash = '';
  return ListPolicy.regex({scope:'url',url:u.href});
}
function pruneVisits(now=Date.now()) {
  for(const [id,v] of recentVisits) if(now-v.at>=RECENT_VISIT_MS)recentVisits.delete(id);
}
function rememberVisit(tabId,url) {
  const now=Date.now();pruneVisits(now);
  recentVisits.delete(tabId);recentVisits.set(tabId,{origin:new URL(url).origin,at:now});
  while(recentVisits.size>VISIT_LIMIT)recentVisits.delete(recentVisits.keys().next().value);
}
function recentVisitHint(tabId,url) {
  pruneVisits();const old=recentVisits.get(tabId);
  if(!old||!safeUrl(url))return '';
  return old.origin===new URL(url).origin?'same-origin':'cross-origin';
}
// Redirect tracking. Only explicit HTTP redirect edges, never
// same-tab/time/domain guesses. Session storage survives MV3 worker suspension
// but is not disk history. No headers, bodies, cookies or blocking listeners.
const CHAIN_KEY='leg_redirect_chains_v1', PRIVATE_CHAIN_KEY='leg_private_redirect_chains_v1', CHAIN_SUMMARY_KEY='leg_recent_redirect_summary_v1', CHAIN_TTL=5*60*1000, CHAIN_MAX=64;
let chainQueue=Promise.resolve(), redirectListening=false;
function chainDisplayUrl(raw){try{const u=new URL(raw);return (u.origin+u.pathname).slice(0,180)+(u.search?'?…':'');}catch{return '';}}
function chainUrl(raw){try{if(GuardPolicy.navigationError(raw))return '';const u=new URL(raw);u.hash='';return u.href;}catch{return '';}}
function chainJob(fn,tabId=null){
  const task=chainQueue.catch(()=>{}).then(async()=>{
    if(!redirectListening||!chrome.storage.session)return null;
    // Private navigation uses a separate, memory-only session partition. Never
    // expose it in the normal partition or use it to reorganize saved rules.
    let keys=[CHAIN_KEY,PRIVATE_CHAIN_KEY];
    if(tabId!==null){
      let tab;try{tab=await chrome.tabs.get(tabId);}catch{return null;}
      keys=[tab.incognito===true?PRIVATE_CHAIN_KEY:CHAIN_KEY];
    }
    const now=Date.now();let result=null;
    for(const key of keys){
      const raw=(await chrome.storage.session.get(key))[key];
      const state=Array.isArray(raw)?raw.filter(c=>c&&c.at>now-(c.phase==='request'?30000:CHAIN_TTL)&&Array.isArray(c.urls)&&c.urls.length&&c.urls.length<=CHAIN_MAX):[];
      const before=JSON.stringify(raw||[]);
      result=await fn(state,now,key===PRIVATE_CHAIN_KEY);
      if(!redirectListening)return null;
      const bounded=state.slice(key===PRIVATE_CHAIN_KEY?-8:-32);
      if(key===PRIVATE_CHAIN_KEY)while(bounded.length&&JSON.stringify(bounded).length>160000)bounded.shift();
      if(JSON.stringify(bounded)!==before){
        if(bounded.length)await chrome.storage.session.set({[key]:bounded});
        else await chrome.storage.session.remove(key);
      }
    }
    return result;
  });chainQueue=task.catch(()=>{});return task.catch(()=>null);
}
function chainPut(state,tab,entry){const i=state.findIndex(c=>c.tab===tab);if(i>=0)state.splice(i,1);if(entry)state.push(entry);}
function chainRequest(d){
  if(!Number.isInteger(d.tabId)||d.tabId<0||d.frameId!==0||typeof d.requestId!=='string'||!chainUrl(d.url))return;
  const url=chainUrl(d.url);
  chainJob((state,now)=>{
    const c=state.find(x=>x.tab===d.tabId);
    if(c?.phase==='resume'&&c.urls.at(-1)===url){c.request=d.requestId;c.phase='request';c.at=now;delete c.interceptedAt;delete c.reloadProof;return;}
    if(c?.phase==='request'&&c.request===d.requestId&&c.urls.at(-1)===url){c.at=now;return;}
    chainPut(state,d.tabId,null); // no browsing history for ordinary requests
  },d.tabId);
}
function chainRedirect(d){
  if(!Number.isInteger(d.tabId)||d.tabId<0||d.frameId!==0||typeof d.requestId!=='string'||![301,302,303,307,308].includes(d.statusCode))return;
  const from=chainUrl(d.url);if(!from)return;
  // Some Chromium builds keep the existing confirmation document when only
  // its hash changes. An actual network redirect into that exact extension
  // page is stronger evidence than a same-document fragment event alone.
  if(typeof d.redirectUrl==='string'&&d.redirectUrl.startsWith(CONFIRM_PREFIX)){
    const target=chainUrl(d.redirectUrl.slice(CONFIRM_PREFIX.length));
    if(d.method==='GET'&&target===from)chainJob((state,now)=>{
      const c=state.find(x=>x.tab===d.tabId);
      if(c?.phase==='request'&&c.request===d.requestId&&c.urls.at(-1)===from&&c.autoEligible===true)c.interceptedAt=now;
    },d.tabId);
    return;
  }
  const to=chainUrl(d.redirectUrl);if(!to)return;
  chainJob((state,now)=>{
    let c=state.find(x=>x.tab===d.tabId);
    if(!c||c.phase!=='request'||c.request!==d.requestId||c.urls.at(-1)!==from){
      c={tab:d.tabId,id:crypto.randomUUID(),request:d.requestId,phase:'request',urls:[from],at:now,started:now,autoEligible:true};chainPut(state,d.tabId,c);
    }
    if(c.urls.length>=CHAIN_MAX){chainPut(state,d.tabId,null);return;} // metadata cap only
    c.autoEligible=c.autoEligible===true&&d.method==='GET';
    c.urls.push(to);c.at=now;delete c.interceptedAt;delete c.reloadProof;
  },d.tabId);
}
async function saveChainSummary(c,complete,privateContext){
  if(privateContext||!c||c.urls.length<2||!chrome.storage.session)return;
  const hops=c.urls.map((url,i)=>({url:chainDisplayUrl(url),automatic:Array.isArray(c.autoPassed)&&c.autoPassed.includes(i)}));
  await chrome.storage.session.set({[CHAIN_SUMMARY_KEY]:{at:Date.now(),complete,hops}}).catch(()=>{});
}
async function readChainSummary(){
  if(!chrome.storage.session||!redirectListening)return null;
  try{await chainQueue;const data=(await chrome.storage.session.get(CHAIN_SUMMARY_KEY))[CHAIN_SUMMARY_KEY];return data&&data.at>Date.now()-CHAIN_TTL&&Array.isArray(data.hops)&&data.hops.length<=CHAIN_MAX?data:null;}catch{return null;}
}
function chainCommit(d,fragmentOnly=false){
  if(d.frameId!==0)return;
  const target=d.url.startsWith(CONFIRM_PREFIX)?chainUrl(d.url.slice(CONFIRM_PREFIX.length)):'';
  chainJob(async(state,now,privateContext)=>{
    const c=state.find(x=>x.tab===d.tabId);
    if(target&&c?.urls.at(-1)===target&&c.phase==='request'){
      c.phase='waiting';c.document=d.documentId||'';
      const intercepted=Number.isFinite(c.interceptedAt)&&now-c.interceptedAt<=3000;
      c.autoDocument=c.autoEligible===true&&(!fragmentOnly&&d.transitionQualifiers?.includes('server_redirect')||intercepted)?c.document:'';
      if(fragmentOnly&&intercepted&&c.autoDocument)c.reloadProof=now;
      delete c.interceptedAt;
      c.at=now;await saveChainSummary(c,false,privateContext);return {c,complete:false,privateContext};
    }
    // Fragment-only extension navigations can reuse confirm.html, whose script
    // then reloads. Keep the verified chain only on that explicit reload.
    if(target&&c?.urls.at(-1)===target&&['waiting','uncertain'].includes(c.phase)&&(d.transitionType==='reload'||(d.documentId&&c.document===d.documentId))){
      if(c.document!==d.documentId){
        // Transfer proof only for the immediate, once-only reload triggered
        // by a verified intercepted fragment change. Ordinary reloads remain manual.
        const transfer=c.autoDocument===c.document&&c.document&&d.documentId&&d.transitionType==='reload'&&Number.isFinite(c.reloadProof)&&now-c.reloadProof<=3000;
        c.autoDocument=transfer?d.documentId:'';delete c.reloadProof;
      }
      c.document=d.documentId||'';c.at=now;return;
    }
    // A completed document ends HTTP tracking. Client redirects have no
    // trustworthy per-hop source here; show uncertainty, not an inferred edge.
    if(target&&d.transitionQualifiers?.includes('client_redirect')){
      chainPut(state,d.tabId,{tab:d.tabId,id:crypto.randomUUID(),phase:'uncertain',document:d.documentId||'',urls:[target],at:now});return;
    }
    chainPut(state,d.tabId,null);
    if(!target&&c?.phase==='request'&&c.urls.at(-1)===chainUrl(d.url)){await saveChainSummary(c,true,privateContext);return {c,complete:true,privateContext};}
  },d.tabId).then(result=>{if(!result?.privateContext&&result?.c?.urls.length>1)autoAssociateExisting(result.c).catch(()=>{});});
}
function chainResume(tab,url,expected,inherited=false,rows=null,documentId=null){
  if(!expected?.startsWith(CONFIRM_PREFIX))return Promise.resolve();
  return chainJob(async(state,now)=>{
    const c=state.find(x=>x.tab===tab),target=chainUrl(url);
    if(inherited&&!(await chainTrustPlan(c,rows,url,documentId)).allowed)return false;
    if(c&&c.urls.at(-1)===target&&c.phase==='waiting'){c.phase='resume';c.autoDocument='';delete c.reloadProof;delete c.interceptedAt;c.at=now;if(inherited)c.autoPassed=[...new Set([...(c.autoPassed||[]),c.urls.length-1])];return true;}
    else chainPut(state,tab,null);
    return false;
  },tab);
}
function chainClear(tab){return chainJob(state=>chainPut(state,tab,null));}
function chainSnapshot(tab,url,documentId){return chainJob(state=>{
  const c=state.find(x=>x.tab===tab);
  return c&&c.urls.at(-1)===chainUrl(url)&&['waiting','uncertain'].includes(c.phase)&&(!documentId||!c.document||c.document===documentId)?c:null;
},tab);}
const TRUST_TTL=120000;
async function chainTrustPlan(c,rows,target,documentId){
  const denied={allowed:false};
  if(!c||c.phase!=='waiting'||!documentId||c.autoDocument!==documentId||c.autoEligible!==true||!Number.isFinite(c.started)||Date.now()-c.started>=TRUST_TTL||c.urls.length<2||c.urls.at(-1)!==chainUrl(target)||new Set(c.urls).size!==c.urls.length||(c.autoPassed?.length||0)>=16)return denied;
  if(c.urls.some(url=>listStatus(rows,url).kind==='black'))return denied;
  let anchor=null;
  for(let i=0;i<c.urls.length;i++){
    const to=c.urls[i],state=listStatus(rows,to),from=c.urls[i-1];
    if(!RedirectTrust.page(to)){anchor=null;continue;}
    if(state.kind==='white'){
      if(!anchor||!RedirectTrust.page(from))anchor=await RedirectTrust.anchor(state.matches[0]);
      continue;
    }
    if(!anchor||!RedirectTrust.page(from)){anchor=null;continue;}
    if(new URL(from).origin===new URL(to).origin)continue;
    const source=RedirectTrust.page(from);
    if(source.length>1024){anchor=null;continue;}
    const context=rows.some(r=>r.kind==='white'&&r.scope==='url'&&r.redirectTrust?.entry===anchor&&r.redirectTrust.source===source&&listStatus(rows,r.url).kind==='white'&&RedirectTrust.comparable(r.url,to));
    if(context)continue;
    if(i===c.urls.length-1)return {allowed:false,offer:{entry:anchor,source,token:c.id}};
    anchor=null; // unknown hop breaks inheritance until an independently white HTTPS URL
  }
  if(!anchor||!RedirectTrust.page(target))return denied;
  return {allowed:true};
}
async function currentTrust(tab,url,rows,documentId){
  return chainTrustPlan(await chainSnapshot(tab,url,documentId),rows,url,documentId).catch(()=>({allowed:false}));
}
function chainPlan(c,rows,target){
  if(!c||c.urls.length<2||c.phase==='uncertain'||c.urls.at(-1)!==chainUrl(target))return null;
  const ancestors=c.urls.slice(0,-1), exact=rows.filter(r=>r.scope==='url'&&r.kind==='white');
  const current=rows.find(r=>r.scope==='url'&&r.url===chainUrl(target));
  if(current?.group||current?.groupDetached||listStatus(rows,target).kind==='black')return null;
  const anchors=ancestors.map((url,i)=>({r:exact.find(r=>r.url===url),i})).filter(x=>x.r?.group);
  if(new Set(anchors.map(x=>x.r.group.id)).size>1)return null;
  const anchor=anchors[0],offset=anchor?anchor.r.group.level-anchor.i:0;
  if(anchors.some(x=>x.r.group.level!==offset+x.i))return null;
  if(!Number.isSafeInteger(offset+c.urls.length-1)||offset+c.urls.length-1<0)return null;
  const name=anchor?anchor.r.group.name:host(c.urls[0]);
  const id=anchor?anchor.r.group.id:c.id;
  const members=[];const seen=new Set([chainUrl(target)]);
  for(let i=0;i<ancestors.length;i++){
    const url=ancestors[i],r=exact.find(x=>x.url===url);
    if(seen.has(url)||!r||r.group||r.groupDetached||offset+i<0||!Number.isSafeInteger(offset+i)||listStatus(rows,url).kind!=='white')continue;
    seen.add(url);members.push({url,level:offset+i});
  }
  return {id,name,level:offset+c.urls.length-1,members};
}
async function autoAssociateExisting(c){
  // Required webRequest permission enables observation by default. Never record a new URL or change
  // a rule's kind/scope/regex. Private tabs do not reorganize permanent lists.
  if(!redirectListening)return;
  let tab;try{tab=await chrome.tabs.get(c.tab);}catch{return;}
  if(tab.incognito)return;
  return runRules(async()=>{
    if(!redirectListening)return;
    const old=await readList();
    const candidates=[];const seen=new Set();
    for(let i=0;i<c.urls.length;i++){
      const url=c.urls[i],r=old.find(x=>x.scope==='url'&&x.kind==='white'&&x.url===url);
      if(!r||seen.has(url)||r.groupDetached||listStatus(old,url).kind!=='white')continue;
      seen.add(url);candidates.push({r,i});
    }
    if(candidates.length<2)return;
    const anchors=candidates.filter(x=>x.r.group);
    if(new Set(anchors.map(x=>x.r.group.id)).size>1)return;
    const anchor=anchors[0],offset=anchor?anchor.r.group.level-anchor.i:0;
    if(anchors.some(x=>x.r.group.level!==offset+x.i))return; // conflicting branches
    const id=anchor?anchor.r.group.id:c.id,name=anchor?anchor.r.group.name:host(c.urls[0]);
    const additions=new Map(candidates.filter(x=>!x.r.group&&offset+x.i>=0&&Number.isSafeInteger(offset+x.i)).map(x=>[ListPolicy.key(x.r),{id,name,level:offset+x.i,method:'http'}]));
    if(!additions.size)return;
    const rows=old.map(r=>additions.has(ListPolicy.key(r))?{...r,group:additions.get(ListPolicy.key(r))}:r);
    // This storage-only transaction deliberately does not touch native DNR
    // or temporary grants. Rule ordering and all effective policy are equal.
    if(JSON.stringify(stable(networkListRules(old)))!==JSON.stringify(stable(networkListRules(rows))))return;
    await persistAssociationOnly(old,rows);
  });
}
async function chainInfo(tab,url,rows,documentId){
  let privateContext;try{privateContext=(await chrome.tabs.get(tab)).incognito===true;}catch{return {enabled:redirectListening,unavailable:true};}
  const base={enabled:redirectListening,privateContext};
  const c=await chainSnapshot(tab,url,documentId);if(!c)return base;
  if(c.urls.length<2)return {...base,uncertain:c.phase==='uncertain'};
  const current=rows.find(r=>r.scope==='url'&&r.url===chainUrl(url));
  const plan=privateContext?null:chainPlan(c,rows,url);
  const trust=await chainTrustPlan(c,rows,url,documentId).catch(()=>({allowed:false}));
  return {...base,level:c.urls.length-1,source:chainDisplayUrl(c.urls.at(-2)),entry:chainDisplayUrl(c.urls[0]),
    hops:c.urls.map(chainDisplayUrl),
    ...(trust.allowed&&listStatus(rows,url).kind==='none'?{trusted:true}:!privateContext&&trust.offer?{crossOffer:{token:trust.offer.token}}:{}),
    ...(plan?{offer:{token:c.id,name:plan.name,level:plan.level,existing:plan.members.length}}:
      privateContext?{}:current?.group?{group:{name:current.group.name,level:current.group.level}}:
      {independentReason:current?.groupDetached?'detached':listStatus(rows,url).kind==='black'?'blocked':'conflict'})};
}
function startRedirectObserver(){
  if(redirectListening||!chrome.webRequest?.onBeforeRedirect)return;
  const filter={urls:['http://*/*','https://*/*'],types:['main_frame']};
  try{
    if(!chrome.webRequest.onBeforeRequest.hasListener?.(chainRequest))chrome.webRequest.onBeforeRequest.addListener(chainRequest,filter);
    if(!chrome.webRequest.onBeforeRedirect.hasListener?.(chainRedirect))chrome.webRequest.onBeforeRedirect.addListener(chainRedirect,filter);
    redirectListening=true;
  }catch{stopRedirectObserver();}
}
function stopRedirectObserver(){
  redirectListening=false;
  try{chrome.webRequest?.onBeforeRequest.removeListener(chainRequest);}catch{}
  try{chrome.webRequest?.onBeforeRedirect.removeListener(chainRedirect);}catch{}
  const job=chainQueue.catch(()=>{}).then(async()=>{await chrome.storage.session?.remove(CHAIN_KEY);await chrome.storage.session?.remove(PRIVATE_CHAIN_KEY);await chrome.storage.session?.remove(CHAIN_SUMMARY_KEY);});chainQueue=job.catch(()=>{});
}
// Register synchronously at worker startup. Keep permission events as a
// defensive recovery path for browser-managed changes; no UI grant prompts.
if(chrome.webRequest)startRedirectObserver();
chrome.permissions?.onAdded?.addListener(p=>{if(p.permissions?.includes('webRequest'))startRedirectObserver();});
chrome.permissions?.onRemoved?.addListener(p=>{if(p.permissions?.includes('webRequest'))stopRedirectObserver();});

function runRules(fn) {
  const job = ruleQueue.catch(() => {}).then(fn);
  ruleQueue = job.catch(() => {});
  return job;
}
async function readList() {
  await ensureStorageAccess();
  if (!logStorageSafe) throw new Error('名单存储不可用');
  const data = await chrome.storage.local.get(LIST_KEY);
  const raw = data[LIST_KEY] === undefined ? [] : data[LIST_KEY]; // null is corrupt, not an empty list
  if (!Array.isArray(raw) || raw.length > LIST_LIMIT) throw new Error('名单数据异常');
  let rows;
  try { rows = raw.map(r => ListPolicy.normalize(r)); } catch { throw new Error('名单数据异常'); }
  if (new Set(rows.map(ListPolicy.key)).size !== rows.length) throw new Error('名单数据重复');
  return rows;
}
function normalizeRows(raw) {
  if (!Array.isArray(raw) || raw.length > LIST_LIMIT) throw new Error('名单最多300条');
  const rows = raw.map(r=>ListPolicy.normalize(r));
  if (new Set(rows.map(ListPolicy.key)).size !== rows.length) throw new Error('名单数据重复');
  return rows;
}
function listStatus(rows,url) {
  const matches = ListPolicy.match(rows,url);
  return {kind:matches[0]?.kind || 'none',matches};
}
function networkListRules(rows) {
  // Native allow preserves HTTP method, body, cookies and redirect context.
  // Never use allowAllRequests: each redirected request must be checked again.
  return rows.flatMap((r,i) => ListPolicy.conditions(r).map((match,j)=>({id:LIST_BASE+i+j*LIST_LIMIT,priority:r.kind==='black'?200:WHITE_PRIORITY,
    action:r.kind==='black'?{type:'redirect',redirect:match.urlFilter?{url:CONFIRM_PREFIX+r.url}:{regexSubstitution:CONFIRM_PREFIX+'\\0'}}:{type:'allow'},
    condition:{...match,isUrlFilterCaseSensitive:true,resourceTypes:['main_frame']}}))).sort((a,b)=>a.id-b.id);
}
function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(k=>[k,stable(value[k])]));
  return value;
}
async function syncList(rows) {
  const expected = networkListRules(rows);
  const current = (await chrome.declarativeNetRequest.getDynamicRules()).filter(r=>r.id>=LIST_BASE && r.id<LIST_RULE_END).sort((a,b)=>a.id-b.id);
  if (JSON.stringify(stable(current)) === JSON.stringify(stable(expected))) return;
  // A persisted barrier survives a worker crash between DNR and storage writes.
  await setPolicyBarrier(true);
  for (const rule of expected) {
    if(!rule.condition.regexFilter)continue;
    const result = await chrome.declarativeNetRequest.isRegexSupported({regex:rule.condition.regexFilter,isCaseSensitive:true});
    if (!result.isSupported) throw new Error('网址规则过长或不支持');
  }
  await chrome.declarativeNetRequest.updateDynamicRules({removeRuleIds:current.map(r=>r.id),addRules:expected});
  const actual = (await chrome.declarativeNetRequest.getDynamicRules()).filter(r=>r.id>=LIST_BASE && r.id<LIST_RULE_END).sort((a,b)=>a.id-b.id);
  if (JSON.stringify(stable(actual)) !== JSON.stringify(stable(expected))) throw new Error('名单规则校验失败');
  // Caller releases the policy barrier only after authoritative storage and rules agree.
}
async function protectListFault(){
  listFault=true;refreshBadge(false);
  try{await setPolicyBarrier(true);}catch{record('error','policy-barrier-failed');}
}
async function verifiedList() {
  let rows;
  try { rows=await readList(); }
  catch(e) {
    listFault=true;listError=e.message==='名单存储不可用'?'LEG-11':e.message.startsWith('名单数据')?'LEG-12':'LEG-13';
    await protectListFault();throw new Error('名单读取异常');
  }
  try {
    await syncList(rows);
    if(!globalReady)throw new Error('全局规则异常');
    await setPolicyBarrier(false);listFault=false;listError='';return rows;
  } catch {listError='LEG-14';await protectListFault();throw new Error('名单规则异常');}
}
async function checkLists() {
  try {await verifiedList();return true;} catch {return false;}
}

// The same list transaction lock protects association-only writes. Since the
// stored authorization and DNR projection are byte-equivalent, no barrier or
// grant revocation is necessary for grouping, renaming or detaching.
function withoutAssociation(rows){return rows.map(({group,groupDetached,...rule})=>rule);}
async function persistAssociationOnly(old,rows){
  if(JSON.stringify(stable(withoutAssociation(old)))!==JSON.stringify(stable(withoutAssociation(rows))))throw new Error('无效操作');
  await chrome.storage.local.set({[LIST_KEY]:rows,[BACKUP_KEY]:{at:Date.now(),rows:old}});
  if(JSON.stringify(stable(await readList()))!==JSON.stringify(stable(rows)))throw new Error('名单保存失败，请重试');
}
async function changeList(message, confirmUrl, quickTarget = null, sourceCheck = null, chainTab = null, chainDocument = null) {
  return runRules(async()=>{
    const old = await verifiedList();
    if (sourceCheck) await sourceCheck();
    // Quick controls also need optimistic concurrency checks. Compare just
    // the rules affecting the displayed URL, not unrelated edits elsewhere.
    if (quickTarget !== null) {
      const expected = normalizeRows(message.expectedMatches);
      const actual = listStatus(old,quickTarget).matches;
      if (JSON.stringify(stable(expected)) !== JSON.stringify(stable(actual)))
        throw new Error('名单已变化，请刷新');
    }
    let rows = old.slice();
    if (message.op === 'delete') {
      const entry = old.find(r=>ListPolicy.key(r)===message.key);
      if (!entry || (confirmUrl && !ListPolicy.match([entry],confirmUrl).length)) throw new Error('名单已变化，请刷新');
      rows = rows.filter(r=>ListPolicy.key(r)!==message.key);
    } else if (message.op === 'save') {
      let next = ListPolicy.normalize(message.rule);
      if(quickTarget!==null){delete next.group;delete next.groupDetached;delete next.redirectTrust;const prior=old.find(r=>ListPolicy.key(r)===ListPolicy.key(next));if(prior?.group)next.group=prior.group;if(prior?.groupDetached)next.groupDetached=true;if(next.kind==='white'&&prior?.redirectTrust)next.redirectTrust=prior.redirectTrust;}
      if(message.keepIndependent===true&&chainTab!==null&&next.kind==='white'&&next.scope==='url'&&next.url===chainUrl(quickTarget)&&!next.group)next.groupDetached=true;
      if(message.chainToken!==undefined){
        if(chainTab===null||(await chrome.tabs.get(chainTab)).incognito===true||next.kind!=='white'||next.scope!=='url'||next.url!==chainUrl(quickTarget))throw new Error('无效操作');
        const c=await chainSnapshot(chainTab,quickTarget,chainDocument),plan=chainPlan(c,old,quickTarget);
        if(!plan||c.id!==message.chainToken)throw new Error('关联已变化，请刷新');
        delete next.groupDetached;next.group={id:plan.id,name:plan.name,level:plan.level,method:'http'};
        rows=rows.map(r=>{const member=plan.members.find(m=>r.scope==='url'&&r.kind==='white'&&r.url===m.url);return member?{...r,group:{id:plan.id,name:plan.name,level:member.level,method:'http'}}:r;});
      }
      if(message.trustToken!==undefined){
        if(chainTab===null||(await chrome.tabs.get(chainTab)).incognito===true||message.continueVisit!==true||next.kind!=='white'||next.scope!=='url'||next.groupDetached||next.url!==chainUrl(quickTarget))throw new Error('无效操作');
        const trust=await currentTrust(chainTab,quickTarget,old,chainDocument);
        if(!trust.offer||trust.offer.token!==message.trustToken)throw new Error('关联已变化，请刷新');
        next.redirectTrust={entry:trust.offer.entry,source:trust.offer.source};
      }
      if (confirmUrl && !ListPolicy.match([next],confirmUrl).length) throw new Error('只能修改当前网址');
      const key = ListPolicy.key(next);
      if (message.oldKey && !old.some(r=>ListPolicy.key(r)===message.oldKey)) throw new Error('名单已变化，请刷新');
      if (message.oldKey && message.oldKey!==key) {
        if (confirmUrl) throw new Error('确认页不能修改其他规则');
        rows=rows.filter(r=>ListPolicy.key(r)!==message.oldKey);
      }
      rows=rows.filter(r=>ListPolicy.key(r)!==key); rows.push(next);
      if (rows.length>LIST_LIMIT) throw new Error('名单最多300条');
    } else if (message.op === 'batch' || message.op === 'restore') {
      if (confirmUrl) throw new Error('无效操作');
      // Compare the full normalized snapshot under the rule lock: stale tabs
      // cannot silently overwrite newer edits. Never accept a blind replace.
      const expected = normalizeRows(message.expected);
      if (JSON.stringify(stable(expected)) !== JSON.stringify(stable(old))) throw new Error('名单已变化，请刷新');
      if (message.op === 'restore') {
        const saved = (await chrome.storage.local.get(BACKUP_KEY))[BACKUP_KEY];
        if (!saved || !Number.isFinite(saved.at)) throw new Error('暂无备份');
        rows = normalizeRows(saved.rows);
      } else rows = normalizeRows(message.rows);
    } else throw new Error('无效操作');
    if(rows.some(r=>r.redirectTrust)){
      const anchors=new Set(await Promise.all(rows.filter(r=>r.kind==='white'&&RedirectTrust.page(r.url)).map(r=>RedirectTrust.anchor(r))));
      rows=rows.map(r=>{if(!r.redirectTrust||anchors.has(r.redirectTrust.entry))return r;const {redirectTrust,...rest}=r;return rest;});
    }
    if (JSON.stringify(stable(rows)) === JSON.stringify(stable(old))) return old;
    if(JSON.stringify(stable(withoutAssociation(old)))===JSON.stringify(stable(withoutAssociation(rows)))){
      if(sourceCheck)await sourceCheck();
      try{await persistAssociationOnly(old,rows);}catch{throw new Error('名单保存失败，请重试');}
      return rows;
    }
    // Validate all rows before touching live rules or the stored policy.
    const existingKeys = new Set(old.map(ListPolicy.key));
    for (const r of rows) {
      if(existingKeys.has(ListPolicy.key(r)))continue;
      for(const condition of ListPolicy.conditions(r))if(condition.regexFilter&&!(await chrome.declarativeNetRequest.isRegexSupported({regex:condition.regexFilter,isCaseSensitive:true})).isSupported)throw new Error('网址规则过长或不支持');
    }
    try {
      // Revoke temporary grants before changing the policy, including orphan grants.
      for (const tabId of activeGrants.keys()) await clearGrant(tabId);
      await cleanupExpired();
      if (grantCleanupFault) throw new Error('临时放行清理失败');
      if(sourceCheck)await sourceCheck();
      // Install the barrier BEFORE changing either persistent representation.
      // If the worker dies after either write, startup verifies storage first.
      await setPolicyBarrier(true);
      await syncList(rows);
      if(sourceCheck)await sourceCheck();
      await chrome.storage.local.set({[LIST_KEY]:rows,[BACKUP_KEY]:{at:Date.now(),rows:old}});
      const saved=await readList();
      if(JSON.stringify(stable(saved))!==JSON.stringify(stable(rows)))throw new Error('名单保存校验失败');
      await syncList(saved);
      await setPolicyBarrier(false);listFault=false;listError='';
    } catch (e) {
      // A failed write may actually have persisted. Reconcile from storage,
      // never blindly restore an old allow rule against newer stored policy.
      try { await verifiedList(); } catch { listFault=true;listError='LEG-14';refreshBadge(false); }
      throw new Error(e.message==='确认页已失效'?'确认页已失效':'名单保存失败，请重试');
    }
    return rows;
  });
}
function record(type, reason, url = '', stage = '', privateContext = false) {
  if(privateContext)return;
  const entry = { at: Date.now(), type, reason, host: host(url), stage };
  logQueue = logQueue.catch(() => {}).then(async () => {
    await ensureStorageAccess();
    if (!logStorageSafe) return;
    const old = await chrome.storage.local.get(EVENT_KEY);
    const rows = Array.isArray(old[EVENT_KEY]) ? old[EVENT_KEY] : [];
    rows.unshift(entry);
    await chrome.storage.local.set({ [EVENT_KEY]: rows.slice(0, MAX_EVENTS) });
  }).catch(error => console.warn('[LEG] event log failed'));
}
function globalRule() {
  // Unknown URLs reach confirmation; native whitelist rules and explicit
  // one-time grants override this rule at higher priority.
  return {
    id: GLOBAL_RULE_ID,
    priority: GLOBAL_PRIORITY,
    action: { type: 'redirect', redirect: {
      regexSubstitution: CONFIRM_PREFIX + '\\0'
    } },
    condition: { regexFilter: '^https?://.*$', resourceTypes: ['main_frame'] }
  };
}
function hasExpectedGlobalRule(rule) {
  const expected = globalRule();
  const action = rule?.action;
  const condition = rule?.condition;
  // Reject even newly added restricting fields: a rule with the right ID
  // and redirect action can otherwise silently exclude some destinations.
  if (!rule || !action || !condition) return false;
  const onlyKeys = (object, allowed) => Object.keys(object).every(key => allowed.includes(key));
  return rule.id === expected.id && rule.priority === expected.priority &&
    action.type === 'redirect' && action.redirect?.regexSubstitution === expected.action.redirect.regexSubstitution &&
    onlyKeys(action, ['type', 'redirect']) &&
    onlyKeys(action.redirect, ['regexSubstitution']) &&
    condition.regexFilter === expected.condition.regexFilter &&
    Array.isArray(condition.resourceTypes) && condition.resourceTypes.length === 1 &&
    condition.resourceTypes[0] === 'main_frame' &&
    condition.isUrlFilterCaseSensitive !== true &&
    onlyKeys(condition, ['regexFilter', 'resourceTypes', 'isUrlFilterCaseSensitive']);
}
async function ensureFailsafe() {
  // Detect disabled static rules as well as a disabled whole ruleset. Both
  // configurations persist and cannot be inferred from the manifest alone.
  let enabled = await chrome.declarativeNetRequest.getEnabledRulesets();
  if (!enabled.includes(FAILSAFE_RULESET_ID)) {
    await chrome.declarativeNetRequest.updateEnabledRulesets({
      enableRulesetIds: [FAILSAFE_RULESET_ID]
    });
    enabled = await chrome.declarativeNetRequest.getEnabledRulesets();
  }
  if (!enabled.includes(FAILSAFE_RULESET_ID)) throw new Error('静态兜底规则集未启用');
  let disabled = await chrome.declarativeNetRequest.getDisabledRuleIds({rulesetId: FAILSAFE_RULESET_ID});
  if (disabled.includes(FAILSAFE_RULE_ID)) {
    await chrome.declarativeNetRequest.updateStaticRules({
      rulesetId: FAILSAFE_RULESET_ID, enableRuleIds: [FAILSAFE_RULE_ID]
    });
    disabled = await chrome.declarativeNetRequest.getDisabledRuleIds({rulesetId: FAILSAFE_RULESET_ID});
  }
  if (disabled.includes(FAILSAFE_RULE_ID)) throw new Error('静态兜底拦截规则未启用');
}
async function installGlobalRuleNow() {
  try {
    const rules = await chrome.declarativeNetRequest.getDynamicRules();
    const unexpected = rules.filter(r => r.id !== GLOBAL_RULE_ID && r.id !== EMERGENCY_RULE_ID && r.id !== POLICY_BARRIER_ID && !(r.id >= LIST_BASE && r.id < LIST_RULE_END)).map(r => r.id);
    if (unexpected.length) await chrome.declarativeNetRequest.updateDynamicRules({removeRuleIds:unexpected});
    if (!hasExpectedGlobalRule(rules.find(r => r.id === GLOBAL_RULE_ID))) {
      await chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds: [GLOBAL_RULE_ID], addRules: [globalRule()]
      });
    }
    const actual = await chrome.declarativeNetRequest.getDynamicRules();
    globalReady = actual.some(hasExpectedGlobalRule) && actual.every(r => r.id === GLOBAL_RULE_ID || r.id === EMERGENCY_RULE_ID || r.id === POLICY_BARRIER_ID || (r.id >= LIST_BASE && r.id < LIST_RULE_END));
    if (!globalReady) throw new Error('动态确认规则未能正确安装');
    await ensureFailsafe();
    if (!grantCleanupFault) lastError = '';
  } catch (error) {
    globalReady = false;
    lastError = '请求前确认规则或静态兜底异常';
    record('error', 'rule-check-failed');
    await protectListFault();
    console.error('[LEG] protection health check failed');
  }
  return globalReady;
}
let pendingGlobalRuleCheck = null;
function installGlobalRule() {
  if (!pendingGlobalRuleCheck) {
    const task = installGlobalRuleNow();
    const finished = task.finally(() => {
      if (pendingGlobalRuleCheck === finished) pendingGlobalRuleCheck = null;
    });
    pendingGlobalRuleCheck = finished;
  }
  return pendingGlobalRuleCheck;
}
function updateActionTitle(name) {
  const safe = typeof name === 'string' ? normalizeName(name) : DEFAULT_UI.name;
  // Chrome internal/new-tab pages do not allow DOM badges. Keep the full note
  // discoverable via the browser's native extension-icon tooltip instead.
  // Tooltip failure must never turn a successful Profile setting save into
  // an apparent failure, or interrupt startup network protections.
  try {
    const change = chrome.action.setTitle({title:`LinkEntryGuard · ${safe} · 链接访问保护`});
    change?.catch?.(() => {});
  } catch { /* Optional browser UI only; never affects the security rules. */ }
}
function refreshBadge(healthy) {
  chrome.action.setBadgeBackgroundColor({color:healthy?'#146d4b':'#b91c1c'}).catch(() => {});
  chrome.action.setBadgeText({text:healthy?'ON':'ERR'}).catch(() => {});
}
async function checkGlobalRule() {
  // A rule with the expected numeric ID but altered action/condition is NOT
  // adequate protection; repair it before ever displaying ON.
  return runRules(async()=>{
    const ruleReady = await installGlobalRule();
    await cleanupExpired();
    const listReady = await checkLists();
    const healthy = ruleReady && listReady && !grantCleanupFault;
    refreshBadge(healthy);
    return healthy;
  });
}
function isPopup(sender) {
  return sender?.id === chrome.runtime.id && !sender.tab &&
    sender.url === chrome.runtime.getURL('popup.html');
}
function isTeamsContent(sender) {
  return sender?.id === chrome.runtime.id && Number.isInteger(sender.tab?.id) &&
    (GuardPolicy.isTeamsUrl(sender.url) ||
      (/^about:blank(?:[?#]|$)/i.test(sender.url || '') &&
       GuardPolicy.isTeamsUrl(sender.origin)));
}
function isPageContent(sender) {
  return sender?.id === chrome.runtime.id && Number.isInteger(sender.tab?.id) &&
    sender.frameId === 0 && safeUrl(sender.url) && !GuardPolicy.isTeamsUrl(sender.url);
}
function activeSender(sender){return sender?.documentLifecycle===undefined||sender.documentLifecycle==='active';}
function isConfirm(sender) {
  return sender?.id === chrome.runtime.id && Number.isInteger(sender.tab?.id) &&
    sender.frameId === 0 && activeSender(sender) && typeof sender.url === 'string' &&
    sender.url.startsWith(CONFIRM_PREFIX);
}
// Session-rule deletion can fail while the stale allow rule remains effective.
// Install a separate, higher-priority block as a best-effort fail-closed barrier.
// It survives worker restarts and is removed ONLY after a successful cleanup.
function emergencyRule() {
  return {id:EMERGENCY_RULE_ID,priority:1000,action:{type:'block'},
    condition:{regexFilter:'^https?://.*$',resourceTypes:['main_frame']}};
}
async function setPolicyBarrier(enabled){
  return setPersistentBlock(enabled,{...emergencyRule(),id:POLICY_BARRIER_ID,priority:1100});
}
async function setEmergencyBlock(enabled) {
  return setPersistentBlock(enabled,emergencyRule());
}
async function setPersistentBlock(enabled,expected) {
  const same=rule=>{
    if(!rule)return false;
    const condition={...rule.condition};
    if(condition.isUrlFilterCaseSensitive===false)delete condition.isUrlFilterCaseSensitive;
    return JSON.stringify(stable({...rule,condition}))===JSON.stringify(stable(expected));
  };
  const current=(await chrome.declarativeNetRequest.getDynamicRules()).find(r=>r.id===expected.id);
  if(enabled ? !same(current) : Boolean(current)) {
    await chrome.declarativeNetRequest.updateDynamicRules({removeRuleIds:[expected.id],addRules:enabled?[expected]:[]});
  }
  const actual=(await chrome.declarativeNetRequest.getDynamicRules()).find(r=>r.id===expected.id);
  if(enabled ? !same(actual) : Boolean(actual)) throw new Error('emergency rule mismatch');
}
async function quarantineGrants() {
  grantCleanupFault=true;refreshBadge(false);
  try {await setEmergencyBlock(true);}
  catch {lastError='临时权限及紧急拦截异常，请停止访问并重新加载扩展';record('error','emergency-block-failed');}
}
async function clearGrant(tabId) {
  const old = activeGrants.get(tabId);
  if (!old) return;
  try {
    await chrome.declarativeNetRequest.updateSessionRules({removeRuleIds:old.rules.map(r=>r.id)});
    if ((await chrome.declarativeNetRequest.getSessionRules()).some(r=>old.rules.some(x=>x.id===r.id))) throw new Error('grant remains');
  } catch (error) {
    // Fail visible rather than losing track of a still-active allow rule.
    // The 1-minute alarm and subsequent browser restarts can retry cleanup.
    old.needsRemoval = true;
    grantCleanupFault = true;
    lastError = '单次放行规则撤销失败';
    record('error', 'allow-rule-removal-failed', old.url, 'cleanup',old.privateContext);
    refreshBadge(false);
    console.warn('[LEG] grant cleanup failed; retained for retry');
    await quarantineGrants();
    throw error;
  }
  clearTimeout(old.timer);
  if (activeGrants.get(tabId) === old) activeGrants.delete(tabId);
}
async function cleanupExpired() {
  pruneVisits();
  let cleanupSucceeded = true;
  const now = Date.now();
  for (const [tabId, state] of activeGrants) {
    if (state.needsRemoval || now - state.created >= GRANT_TTL_MS) {
      try { await clearGrant(tabId); } catch { cleanupSucceeded = false; /* retry on next alarm */ }
    }
  }
  // Recover after service-worker restarts: stale session rules are removed.
  const liveIds = new Set([...activeGrants.values()].flatMap(g=>g.rules.map(r=>r.id)));
  try {
    const rules = await chrome.declarativeNetRequest.getSessionRules();
    const orphans = rules.filter(r => !liveIds.has(r.id)).map(r => r.id);
    if (orphans.length) await chrome.declarativeNetRequest.updateSessionRules({removeRuleIds:orphans});
    const actual = await chrome.declarativeNetRequest.getSessionRules();
    if (actual.some(r => !liveIds.has(r.id))) throw new Error('orphan rules remain');
    for (const [tabId, state] of activeGrants) {
      if (state.rules.some(expected=>!actual.some(r=>r.id===expected.id&&JSON.stringify(stable(r))===JSON.stringify(stable(expected))))) {
        await clearGrant(tabId);
        record('error','allow-rule-mismatch',state.url,'cleanup',state.privateContext);
      }
    }
  } catch (error) {
    cleanupSucceeded = false;
    grantCleanupFault = true;
    lastError = '过期放行规则未能清理';
    console.warn('[LEG] orphan cleanup failed');
  }
  if (cleanupSucceeded) {
    try {
      await setEmergencyBlock(false);
      grantCleanupFault = false;
      if (globalReady) lastError = '';
    } catch {grantCleanupFault=true;lastError='紧急拦截尚未解除，请重试';refreshBadge(false);}
  } else await quarantineGrants();
}
async function assertCurrentTab(tabId, expected, documentId = null) {
  const tab = await chrome.tabs.get(tabId);
  const blankPending = expected === 'about:blank' && tab.pendingUrl === expected && (!tab.url || ['chrome://newtab/','chrome://new-tab-page/'].includes(tab.url));
  if ((!blankPending && tab.url !== expected) || (tab.pendingUrl && tab.pendingUrl !== expected)) throw new Error('确认页已失效');
  if(documentId){
    // Same URL after reload is a different document. Never replay an old approval.
    // webNavigation.getFrame filters chrome-extension: pages in Chromium.
    // Query the extension's own active contexts instead (Chrome 116+).
    let contexts;try{contexts=await chrome.runtime.getContexts({contextTypes:['TAB'],tabIds:[tabId],frameIds:[0]});}catch{throw new Error('确认页已失效');}
    if(!Array.isArray(contexts)||contexts.length!==1||contexts[0].documentId!==documentId||contexts[0].documentUrl!==expected)throw new Error('确认页已失效');
    const current=await chrome.tabs.get(tabId);
    if(current.url!==expected||(current.pendingUrl&&current.pendingUrl!==expected))throw new Error('确认页已失效');
  }
  return tab;
}
async function finishIncognitoSource(tabId, expected, documentId) {
  try { await assertCurrentTab(tabId, expected, documentId); } catch { return; }
  await chrome.tabs.update(tabId,{url:'about:blank'}).catch(()=>{});
}
async function allowOnce(tabId, url, automatic = false, expected = null, sourceCheck = null, explicitSave = false, documentId = null) {
  return runRules(async () => {
    const privateContext=(await chrome.tabs.get(tabId)).incognito===true;
    const rows=await verifiedList();
    const status = listStatus(rows,url).kind;
    const inherited=automatic&&status==='none'&&(await currentTrust(tabId,url,rows,documentId)).allowed;
    if (status === 'black') throw new Error('黑名单已阻止，请先移除规则');
    if (automatic && status !== 'white' && !inherited) throw new Error('白名单已变化，请手动确认');
    if (listFault) throw new Error('名单规则异常');
    const recoveryKey=exactRegex(url);
    if(automatic&&!explicitSave&&autoRecovery.get(tabId)===recoveryKey){
      record('error','whitelist-returned-to-confirmation',url,'before-navigation',privateContext);
      throw new Error('白名单放行后仍返回确认页，请点击下方“检测网络规则”');
    }
    if(!automatic)autoRecovery.delete(tabId);
    // A current whitelist match, not a visit counter, decides automatic access.
    await cleanupExpired();
    if(grantCleanupFault) throw new Error('临时放行清理失败');
    await clearGrant(tabId);
    const validation=GuardPolicy.navigationError(url);
    if(validation)throw new Error(validation);
    const normalized=new URL(url);normalized.hash='';
    const conditions=ListPolicy.conditions({scope:'url',url:normalized.href});
    for(const match of conditions)if(match.regexFilter&&!(await chrome.declarativeNetRequest.isRegexSupported({regex:match.regexFilter,isCaseSensitive:true})).isSupported)throw new Error('该网址暂不支持精确单次放行');
    const entries=conditions.map(match=>({id:++grantRuleId,priority:ONE_TIME_PRIORITY,action:{type:'allow'},condition:{...match,isUrlFilterCaseSensitive:true,resourceTypes:['main_frame'],tabIds:[tabId],...(inherited?{requestMethods:['get']}: {})}}));
    const id=entries[0].id;
    if (sourceCheck) await sourceCheck();
    if (expected !== null) await assertCurrentTab(tabId, expected);
    // Track the attempted grant even if the API fails; cleanup must cover
    // uncertain installation outcomes as well as an unexpected read-back.
    const timer = setTimeout(() => {
      runRules(() => activeGrants.get(tabId)?.id===id ? clearGrant(tabId) : undefined).catch(() => {});
    }, GRANT_TTL_MS);
    activeGrants.set(tabId,{id,url,created:Date.now(),timer,rules:entries,privateContext});
    try {
      await chrome.declarativeNetRequest.updateSessionRules({addRules:entries});
      const actual = await chrome.declarativeNetRequest.getSessionRules();
      const expectedRules=[...activeGrants.values()].flatMap(g=>g.rules);
      if (actual.length !== expectedRules.length || actual.some(r => !expectedRules.some(g => g.id===r.id && JSON.stringify(stable(g))===JSON.stringify(stable(r))))) {
        record('error','allow-rule-mismatch',url,'before-navigation',privateContext);
        throw new Error('临时放行规则校验失败');
      }
      if (sourceCheck) await sourceCheck();
      if (expected !== null) await assertCurrentTab(tabId, expected);
      // Mark before dispatch, since the next confirmation may load immediately.
      if(privateContext)recentVisits.delete(tabId);
      else rememberVisit(tabId,url);
      if(automatic){
        autoRecovery.delete(tabId);autoRecovery.set(tabId,recoveryKey);
        while(autoRecovery.size>VISIT_LIMIT)autoRecovery.delete(autoRecovery.keys().next().value);
      }
      if(inherited&&!(await currentTrust(tabId,url,rows,documentId)).allowed)throw new Error('关联已变化，请刷新');
      if(redirectListening){
        const resumed=await chainResume(tabId,url,expected,inherited,rows,documentId);
        if(inherited&&resumed!==true)throw new Error('关联已变化，请刷新');
        if(sourceCheck)await sourceCheck();
        if(expected!==null)await assertCurrentTab(tabId,expected);
      }
      if(inherited&&!redirectListening)throw new Error('关联已变化，请刷新');
      await chrome.tabs.update(tabId,{url});
      record('approved',inherited?'redirect-trust-auto':automatic?'whitelist-auto':'confirmed-by-user',url,'before-navigation',privateContext);
    } catch (error) {
      recentVisits.delete(tabId);
      await chainClear(tabId);
      autoRecovery.delete(tabId);
      await clearGrant(tabId);
      await cleanupExpired();
      throw error;
    }
  });
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (!message || typeof message !== 'object' || Array.isArray(message)) return false;
  // Identify the executing worker, not just the manifest (which can be updated on disk).
  const reply=respond;
  respond=result=>reply({...result,build:BUILD});
  const manager = sender?.id===chrome.runtime.id && typeof sender.url==='string' && sender.url.split('#')[0]===chrome.runtime.getURL('lists.html') && sender.frameId===0 && activeSender(sender);
  const confirmPage = isConfirm(sender);
  const protocolRequired=['list-status','list-edit','list-all','confirm-visit','confirm-incognito','get-status','diagnostics','list-prefill'].includes(message.type);
  if ((isPopup(sender)||manager||confirmPage) && (protocolRequired||message.build!==undefined) && message.build!==BUILD) {
    respond({ok:false,code:'LEG-01',reason:'插件版本不一致，请重新加载扩展'});return false;
  }
  if(message.type==='list-prefill'){
    if(!manager||!Number.isInteger(sender.tab?.id)||!/^#[a-f0-9-]{36}$/.test(new URL(sender.url).hash)||new URL(sender.url).hash.slice(1)!==message.token)return false;
    const task=prefillQueue.catch(()=>{}).then(async()=>{
      const data=(await chrome.storage.session.get(PREFILL_KEY))[PREFILL_KEY]||[];
      const live=Array.isArray(data)?data.filter(r=>r?.expires>Date.now()&&Number.isInteger(r.tabId)&&!GuardPolicy.navigationError(r.url)):[];
      // Only the actual editor tab opened by the native menu may consume its token.
      const found=live.find(r=>r.token===message.token&&r.tabId===sender.tab.id&&r.incognito===(sender.tab.incognito===true));
      await chrome.storage.session.set({[PREFILL_KEY]:found?live.filter(r=>r!==found):live});
      if(!found)throw new Error('快捷链接已过期');
      return {ok:true,url:found.url};
    });prefillQueue=task.catch(()=>{});task.then(respond).catch(()=>respond({ok:false,reason:'快捷链接已过期，请重新右键'}));return true;
  }
  if (['list-status','list-edit','list-all'].includes(message.type)) {
    if (!(isPopup(sender) || manager || confirmPage)) return false;
    const target = confirmPage ? sender.url.slice(CONFIRM_PREFIX.length) : message.url;
    if (message.type === 'list-all' && !manager) return false;
    (async()=>{
      if (initialization) await initialization;
      if (confirmPage) await assertCurrentTab(sender.tab.id,sender.url,sender.documentId);
      if (message.type==='list-status' && GuardPolicy.navigationError(target)) throw new Error('网址无效');
      if (message.type==='list-edit') {
        if (['batch','restore'].includes(message.op) && !manager) throw new Error('无效操作');
        if (!manager && GuardPolicy.navigationError(target)) throw new Error('网址无效');
        const continuing=message.continueVisit===true;
        if(continuing&&(!confirmPage||message.op!=='save'||message.rule?.kind!=='white'||message.url!==target))throw new Error('无效操作');
        if(continuing&&openingTabs.has(sender.tab.id))throw new Error('正在打开，请稍候');
        if(continuing)openingTabs.add(sender.tab.id);
        try {
          const rows=await changeList(message,manager?null:target,manager?null:target,confirmPage?()=>assertCurrentTab(sender.tab.id,sender.url,sender.documentId):null,confirmPage&&!sender.tab.incognito?sender.tab.id:null,sender.documentId);
          if(manager){const saved=(await chrome.storage.local.get(BACKUP_KEY).catch(()=>({})))[BACKUP_KEY];return {ok:true,rows,backupAt:Number.isFinite(saved?.at)?saved.at:null,recentChain:sender.tab?.incognito?null:await readChainSummary()};}
          const result={ok:true,...listStatus(rows,target),...(confirmPage?{chain:await chainInfo(sender.tab.id,target,rows,sender.documentId)}:{})};
          if(!continuing)return result;
          if(result.kind!=='white')return {...result,continuation:'blocked',continuationReason:'白名单已保存，但黑名单优先阻止，未继续访问'};
          // One trusted user action saves and dispatches. No second UI message
          // is required. Recheck both source tab and effective policy under
          // the rule lock; an explicit click may retry an earlier failed auto-open.
          try {
            await assertCurrentTab(sender.tab.id,sender.url,sender.documentId);
            if(!(await checkGlobalRule()))throw new Error('全局拦截规则异常，已拒绝放行');
            await allowOnce(sender.tab.id,target,true,sender.url,()=>assertCurrentTab(sender.tab.id,sender.url,sender.documentId),true);
            return {...result,continuation:'dispatched'};
          }catch(e){
            const reasons=['黑名单已阻止，请先移除规则','白名单已变化，请手动确认','确认页已失效','名单读取异常','名单规则异常','全局拦截规则异常，已拒绝放行','该网址暂不支持精确单次放行','临时放行规则校验失败','临时放行清理失败'];
            return {...result,continuation:'failed',continuationReason:reasons.includes(e?.message)?e.message:'打开请求失败，请重新点击白名单按钮或检测网络规则'};
          }
        }finally{if(continuing)openingTabs.delete(sender.tab.id);}
      }
      const rows=await runRules(async()=>{
        if(confirmPage)await assertCurrentTab(sender.tab.id,sender.url,sender.documentId);
        const current=await verifiedList();
        if(confirmPage)await assertCurrentTab(sender.tab.id,sender.url,sender.documentId);
        return current;
      });
      refreshBadge(globalReady && !grantCleanupFault && !listFault);
      if(message.type==='list-all'){const saved=(await chrome.storage.local.get(BACKUP_KEY))[BACKUP_KEY];return {ok:true,rows,backupAt:Number.isFinite(saved?.at)?saved.at:null,recentChain:sender.tab?.incognito?null:await readChainSummary()};}
      return {ok:true,...listStatus(rows,target),...(confirmPage?{recentVisit:sender.tab.incognito?'':recentVisitHint(sender.tab.id,target),chain:await chainInfo(sender.tab.id,target,rows,sender.documentId)}:{})};
    })().then(respond).catch(e=>respond({ok:false,code:listError||'LEG-15',reason:['名单最多300条','名单已变化，请刷新','只能修改当前网址','仅支持无凭据的 HTTP/HTTPS 网址','网址规则过长或不支持','确认页已失效','名单读取异常','名单规则异常','名单保存失败，请重试','名单格式无效','网址无效','路径规则须为非根目录且以 / 结尾，不含查询参数','名单数据重复','暂无备份','无效操作','关联已变化，请刷新','正在打开，请稍候'].includes(e.message)?e.message:'名单操作失败，请重试'}));
    return true;
  }
  if (message.type === 'teams-link-blocked') {
    if (!isTeamsContent(sender)) return false;
    if (!GuardPolicy.navigationError(message.url)) record('teams','teams-click',message.url,'click',sender.tab.incognito===true);
    respond({ok:true}); return false;
  }
  if (message.type === 'confirm-seen') {
    if (!isConfirm(sender) || !safeUrl(message.url) ||
        sender.url.slice(CONFIRM_PREFIX.length) !== message.url) return false;
    if(GuardPolicy.navigationError(message.url))return false;
    const hint=recentVisitHint(sender.tab.id,message.url);
    record('prompt',hint==='same-origin'?'after-recent-same-origin':hint==='cross-origin'?'after-recent-cross-origin':'network-or-manual-confirm',message.url,'before-navigation',sender.tab.incognito===true);
    respond({ok:true});
    return false;
  }
  if (message.type === 'get-ui') {
    if (!(isPopup(sender) || manager || isConfirm(sender) || isPageContent(sender) || isTeamsContent(sender))) return false;
    readUi().then(ui => respond({ok:true,ui})).catch(() => respond({ok:false}));
    return true;
  }
  if (message.type === 'save-ui') {
    const popup = isPopup(sender);
    const page = isPageContent(sender) || (isTeamsContent(sender) && sender.frameId===0) || isConfirm(sender);
    if (!(popup || page) || !message.changes || typeof message.changes !== 'object' ||
        Array.isArray(message.changes) ||
        Object.keys(message.changes).some(key => !['name','show','position'].includes(key)) ||
        (!popup && Object.hasOwn(message.changes,'show'))) return false;
    saveUi(message.changes).then(ui => respond({ok:true,ui})).catch(() => respond({ok:false}));
    return true;
  }
  if (message.type === 'confirm-incognito') {
    if (!isConfirm(sender) || !safeUrl(message.url) ||
        sender.url.slice(CONFIRM_PREFIX.length) !== message.url) return false;
    const validation=GuardPolicy.navigationError(message.url);if(validation){respond({ok:false,reason:validation});return false;}
    if(openingTabs.has(sender.tab.id)){respond({ok:false,code:'LEG-21',reason:'正在打开，请稍候'});return false;}
    openingTabs.add(sender.tab.id);
    (async () => {
      const source = await assertCurrentTab(sender.tab.id, sender.url, sender.documentId);
      if (listStatus(await runRules(verifiedList),message.url).kind==='black') throw new Error('黑名单已阻止，请先移除规则');
      const hasIncognitoAccess = await chrome.extension.isAllowedIncognitoAccess();
      if (initialization) await initialization;
      if (!(await checkGlobalRule())) throw new Error('保护规则异常，无法打开');
      if (!hasIncognitoAccess) {
        // Chrome lets an extension OPEN an incognito window without being
        // allowed to READ or control its tabs. The API deliberately returns
        // undefined in that case; it does not indicate an opening failure.
        // The extension does not run in that private profile, so pass the
        // explicitly user-approved destination directly to windows.create.
        // Chrome policy may still disable incognito; the API then rejects.
        try {
          await runRules(async()=>{
            if (listStatus(await verifiedList(),message.url).kind==='black') throw new Error('黑名单已阻止，请先移除规则');
            await assertCurrentTab(source.id, sender.url,sender.documentId);
            await chrome.windows.create({incognito:true, focused:true, url:message.url});
          });
        } catch(e) {
          if(['黑名单已阻止，请先移除规则','确认页已失效','名单读取异常','名单规则异常'].includes(e.message)) throw e;
          throw new Error('Chrome 当前不允许创建无痕窗口');
        }
        record('approved','opened-incognito',message.url,'user-confirmed',source.incognito===true);
        respond({ok:true});
        await finishIncognitoSource(source.id,sender.url,sender.documentId);
        return;
      }
      // With incognito access granted, the protection rule also applies to
      // private tabs. Create a blank tab and install a tab-scoped grant first.
      // Create a blank incognito tab first. Never pass the target URL to
      // windows.create, because that would skip installation of its tab grant.
      await assertCurrentTab(source.id, sender.url,sender.documentId);
      const created = await chrome.windows.create({incognito:true,focused:true,url:'about:blank'});
      // Some Chromium builds return a newly created Window without its tabs
      // populated. Query that window rather than incorrectly reporting a
      // failure (or navigating an unverified tab).
      let destination = created?.tabs?.[0];
      if (!Number.isInteger(destination?.id) && created?.incognito &&
          Number.isInteger(created?.id)) {
        try {
          const candidates = await chrome.tabs.query({windowId:created.id});
          destination = candidates.find(t => t.incognito === true);
        } catch { /* Chrome API unavailable; close blank window below. */ }
      }
      if (!created?.incognito || !Number.isInteger(created.id) || !Number.isInteger(destination?.id) || destination.incognito !== true ||
          (Number.isInteger(destination.windowId) && destination.windowId !== created.id)) {
        if (Number.isInteger(created?.id)) await chrome.windows.remove(created.id).catch(()=>{});
        throw new Error('创建无痕窗口失败');
      }
      try {
        await allowOnce(destination.id,message.url,false,'about:blank',()=>assertCurrentTab(source.id,sender.url,sender.documentId));
      } catch (error) {
        await chrome.windows.remove(created.id).catch(()=>{});
        throw error;
      }
      record('approved','opened-incognito',message.url,'before-navigation',source.incognito===true);
      // The source is a confirmation page. Never open the requested URL in it.
      respond({ok:true});
      await finishIncognitoSource(source.id,sender.url,sender.documentId);
    })().catch(error => {
      const reason = String(error?.message||'');
      const known = ['关联已变化，请刷新','黑名单已阻止，请先移除规则','确认页已失效',
        '保护规则异常，无法打开','创建无痕窗口失败','名单读取异常','名单规则异常',
        'Chrome 当前不允许创建无痕窗口',
        '网址过长，无法创建安全的单次放行规则','该网址暂不支持精确单次放行','临时放行规则校验失败'];
      respond({ok:false,reason:known.includes(reason)?reason:'无痕打开失败，请重试'});
    }).finally(()=>openingTabs.delete(sender.tab.id));
    return true;
  }
  if (message.type === 'confirm-visit') {
    if (!isConfirm(sender) || !safeUrl(message.url) ||
        sender.url.slice(CONFIRM_PREFIX.length) !== message.url) return false;
    const validation=GuardPolicy.navigationError(message.url);if(validation){respond({ok:false,reason:validation});return false;}
    if(openingTabs.has(sender.tab.id)){respond({ok:false,code:'LEG-21',reason:'正在打开，请稍候'});return false;}
    openingTabs.add(sender.tab.id);
    (async () => {
      await assertCurrentTab(sender.tab.id,sender.url,sender.documentId);
      if (initialization) await initialization;
      if (!(await checkGlobalRule())) throw new Error('全局拦截规则异常，已拒绝放行');
      await allowOnce(sender.tab.id,message.url,message.automatic===true,sender.url,()=>assertCurrentTab(sender.tab.id,sender.url,sender.documentId),false,sender.documentId);
      respond({ok:true});
    })().catch(error => { console.warn('[LEG] confirmation rejected');
      const message = String(error.message || '');
      const safeReasons = [
        '关联已变化，请刷新','黑名单已阻止，请先移除规则','白名单已变化，请手动确认','白名单放行后仍返回确认页，请点击下方“检测网络规则”','名单读取异常','名单规则异常','确认页已失效', '全局拦截规则异常，已拒绝放行',
        '网址过长，无法创建安全的单次放行规则',
        '该网址暂不支持精确单次放行','临时放行规则校验失败'
      ];
      respond({ok:false,reason:safeReasons.includes(message) ? message : '无法完成本次放行，请重试。'}); }).finally(()=>openingTabs.delete(sender.tab.id));
    return true;
  }
  if (!isPopup(sender)) return false;
  if (message.type === 'diagnostics') {
    checkGlobalRule().then(ready=>respond({ok:true,diagnostics:{version:chrome.runtime.getManifest?.().version||'1.0.3',build:BUILD,ready,globalReady,listReady:!listFault,grantCleanupReady:!grantCleanupFault,storageReady:logStorageSafe,activeGrants:activeGrants.size,code:listError||(!ready?'LEG-04':'')}})).catch(()=>respond({ok:false,code:'LEG-04',reason:'诊断失败'}));
    return true;
  }
  if (message.type === 'get-status') {
    Promise.all([checkGlobalRule(),ensureStorageAccess().then(()=>logStorageSafe?chrome.storage.local.get(EVENT_KEY):{})]).then(([ready,state]) => {
      respond({ok:true, ready, listReady:!listFault, code:listError, events:Array.isArray(state[EVENT_KEY])?state[EVENT_KEY]:[], guards:[true,ready], error:lastError});
    }).catch(() => respond({ok:false,ready:false,events:[]}));
    return true;
  }
  if (message.type === 'clear-events') {
    const job = logQueue.catch(() => {}).then(() => chrome.storage.local.remove(EVENT_KEY));
    logQueue = job.catch(() => {});
    job.then(() => respond({ok:true})).catch(() => respond({ok:false}));
    return true;
  }
  return false;
});
chrome.tabs.onRemoved.addListener(tabId => {
  if(chrome.storage.session){const job=prefillQueue.catch(()=>{}).then(async()=>{const data=(await chrome.storage.session.get(PREFILL_KEY))[PREFILL_KEY];if(Array.isArray(data))await chrome.storage.session.set({[PREFILL_KEY]:data.filter(r=>r?.tabId!==tabId&&r?.expires>Date.now())});});prefillQueue=job.catch(()=>{});}
  chainClear(tabId);
  recentVisits.delete(tabId);
  autoRecovery.delete(tabId);
  runRules(() => clearGrant(tabId)).catch(() => {});
});
chrome.webNavigation.onCommitted.addListener(details => {
  if (details.frameId !== 0) return;
  chainCommit(details);
  const recovery=autoRecovery.get(details.tabId);
  // A successful web commit or a different confirmation ends the recovery.
  // Re-entering the SAME confirmation without a web commit is not a normal
  // white-list visit; avoid repeatedly replaying this already interrupted request.
  if(recovery){
    const sameConfirmation=details.url.startsWith(CONFIRM_PREFIX)&&safeUrl(details.url.slice(CONFIRM_PREFIX.length))&&exactRegex(details.url.slice(CONFIRM_PREFIX.length))===recovery;
    if(!sameConfirmation)autoRecovery.delete(details.tabId);
  }
  const grant = activeGrants.get(details.tabId);
  if (!grant) return;
  // Do not revoke the allowance before the approved request has committed.
  if (safeUrl(details.url) || details.url.startsWith(chrome.runtime.getURL('confirm.html'))) {
    runRules(() => activeGrants.get(details.tabId)===grant ? clearGrant(details.tabId) : undefined).catch(() => {});
  }
});
// Error events are advisory and can repeat for redirected navigations. Only
// revoke the matching grant, never a newer one queued for the same tab.
chrome.webNavigation.onReferenceFragmentUpdated?.addListener(details=>{
  if(details.frameId===0&&details.url.startsWith(CONFIRM_PREFIX))chainCommit(details,true);
});
chrome.webNavigation.onErrorOccurred?.addListener(details=>{
  if(details.frameId!==0)return;
  const grant=activeGrants.get(details.tabId);
  if(!grant||!safeUrl(details.url)||exactRegex(details.url)!==exactRegex(grant.url))return;
  runRules(()=>activeGrants.get(details.tabId)===grant?clearGrant(details.tabId):undefined).catch(()=>{});
});
// SPA URL changes do not necessarily hit the network stack. Check only black
// entries, never interrupt ordinary internal chat navigation. Best effort,
// after history changes, not a pre-request guarantee.
chrome.webNavigation.onHistoryStateUpdated?.addListener(details=>{
  if(details.frameId!==0||!safeUrl(details.url))return;
  runRules(async()=>{
    if(listStatus(await readList(),details.url).kind!=='black')return;
    const tab=await chrome.tabs.get(details.tabId);
    if(tab.url!==details.url||(tab.pendingUrl&&tab.pendingUrl!==details.url))return;
    await chrome.tabs.update(details.tabId,{url:CONFIRM_PREFIX+details.url});
    record('prompt','blacklist-spa',details.url,'after-history-change',tab.incognito===true);
  }).catch(()=>{});
});
chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === 'leg-expire-grants') {
    chainJob(()=>null); // discard expired observational metadata
    if(chrome.storage.session){const expire=chainQueue.catch(()=>{}).then(async()=>{const d=(await chrome.storage.session.get(CHAIN_SUMMARY_KEY))[CHAIN_SUMMARY_KEY];if(d&&d.at<=Date.now()-CHAIN_TTL)await chrome.storage.session.remove(CHAIN_SUMMARY_KEY);});chainQueue=expire.catch(()=>{});}
    checkGlobalRule()
      .then(healthy => refreshBadge(healthy))
      .catch(() => refreshBadge(false));
    if(chrome.storage.session){const job=prefillQueue.catch(()=>{}).then(async()=>{const data=(await chrome.storage.session.get(PREFILL_KEY))[PREFILL_KEY];if(Array.isArray(data))await chrome.storage.session.set({[PREFILL_KEY]:data.filter(r=>r?.expires>Date.now())});});prefillQueue=job.catch(()=>{});}
  }
});
async function initialize() {
  await checkGlobalRule();
  chrome.alarms.create('leg-expire-grants',{periodInMinutes:1}).catch(()=>{});
  refreshBadge(globalReady && !grantCleanupFault && !listFault);
  try { updateActionTitle((await readUi()).name); }
  catch { updateActionTitle(DEFAULT_UI.name); }
}
// Listeners registered synchronously; DNR dynamic rules persist across restarts.
let inFlightInitialization = null;
function startInitialization() {
  if (!inFlightInitialization) {
    const pending = initialize().catch(error => {
      globalReady = false;
      console.error('[LEG] initialize failed');
    });
    const finished = pending.finally(() => {
      if (inFlightInitialization === finished) inFlightInitialization = null;
    });
    inFlightInitialization = finished;
  }
  return inFlightInitialization;
}
chrome.runtime.onInstalled.addListener(() => { startInitialization(); });
chrome.runtime.onStartup.addListener(() => { startInitialization(); });
refreshBadge(false);
const initialization = startInitialization();

// A browser-native user gesture opens the local rule editor, not the target.
if(chrome.contextMenus){
  chrome.runtime.onInstalled.addListener(()=>{
    chrome.contextMenus.removeAll(()=>{
      if(chrome.runtime.lastError)return;
      chrome.contextMenus.create({id:'leg-manage-link',title:'LinkEntryGuard · 管理当前浏览器名单',contexts:['link','page'],documentUrlPatterns:['http://*/*','https://*/*']},()=>{void chrome.runtime.lastError;});
    });
  });
  chrome.contextMenus.onClicked.addListener(info=>{
    if(info.menuItemId!=='leg-manage-link')return;
    const url=info.linkUrl||info.pageUrl;
    if(GuardPolicy.navigationError(url))return;
    // Only an opaque one-time token enters the extension page's URL/history.
    // Session storage is trusted-only by default and disappears at shutdown.
    const task=prefillQueue.catch(()=>{}).then(async()=>{
      const token=crypto.randomUUID();
      const data=(await chrome.storage.session.get(PREFILL_KEY))[PREFILL_KEY]||[];
      const live=Array.isArray(data)?data.filter(r=>r?.expires>Date.now()&&Number.isInteger(r.tabId)).slice(-19):[];
      // Hold the queue through creation and binding. The editor's request
      // queues behind this write; no unbound token is stored. Preserve the
      // browser's choice of window, including spanning incognito behavior.
      const tab=await chrome.tabs.create({url:chrome.runtime.getURL('lists.html')+'#'+token});
      if(!Number.isInteger(tab?.id))return;
      await chrome.storage.session.set({[PREFILL_KEY]:[...live,{token,url,tabId:tab.id,incognito:tab.incognito===true,expires:Date.now()+60000}]});
    });prefillQueue=task.catch(()=>{});
  });
}
