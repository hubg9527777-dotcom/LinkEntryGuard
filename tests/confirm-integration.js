'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const event = () => { const listeners=[];const registrations=[];return {registrations,addListener:(fn,...args)=>{listeners.push(fn);registrations.push(args);},removeListener:fn=>{const i=listeners.indexOf(fn);if(i>=0)listeners.splice(i,1);},hasListener:fn=>listeners.includes(fn),emit:(...args)=>listeners.slice().forEach(fn=>fn(...args))}; };
const installed = new Map(), session = new Map(), local = new Map(), tabs=new Map();
const actions=[], permissions=[], titles=[], uiBroadcasts=[];
const enabledRulesets = new Set(['failsafe']), disabledStaticIds = new Set();
let failSessionRuleRemoval = false, failNextTabUpdate=false;
let rejectLongRegex=false;
let afterGrantInstall = null;
let slowUiWrites = false;
let incognitoAllowed = true;
let incognitoPolicyDisabled = false;
let createReturnsTabs = true;
let failIncognitoTabQuery = false;
const privateSession=new Map();
const storage = {session:{get:async k=>({[k]:structuredClone(privateSession.get(k))}),set:async obj=>{for(const [k,v] of Object.entries(obj))privateSession.set(k,structuredClone(v));},remove:async k=>privateSession.delete(k)},local: {
  setAccessLevel:async obj=>{permissions.push(obj.accessLevel);},
  get:async k=>{if(k==='leg_lists_v1'&&failListRead)throw new Error('injected read failure');return {[k]:local.get(k)};},
  set:async obj=>{if(Object.hasOwn(obj,'leg_lists_v1')){if(installed.get(3)?.action.type==='block')observedPolicyWrites++;else{const bare=rs=>JSON.stringify(rs?.map(({group,groupDetached,...r})=>r));assert.equal(bare(obj.leg_lists_v1),bare(local.get('leg_lists_v1')),'unguarded writes may change display metadata only');metadataWrites++;}}if(failListWrite && Object.hasOwn(obj,'leg_lists_v1'))throw new Error('injected list write failure');if(slowUiWrites && Object.hasOwn(obj,'leg_ui'))await new Promise(done=>setTimeout(done,5));for(const [k,v] of Object.entries(obj))local.set(k,v);if(uncertainListWrite&&Object.hasOwn(obj,'leg_lists_v1'))throw new Error('injected post-commit failure');},
  remove:async k=>{local.delete(k);}
}};
const rtMessage=event(), committed=event(), fragmentUpdated=event(), removed=event(), historyChanged=event(),navigationError=event(),menuClick=event(),alarmEvent=event();
let failListWrite=false, failListRead=false, uncertainListWrite=false, failListSync=false;
let observedPolicyWrites=0, metadataWrites=0;
const requestStarted=event(), redirected=event(), permissionAdded=event(), permissionRemoved=event();
const chrome = {
  webRequest:{onBeforeRequest:requestStarted,onBeforeRedirect:redirected},
  permissions:{onAdded:permissionAdded,onRemoved:permissionRemoved},
  storage, extension:{isAllowedIncognitoAccess:async()=>incognitoAllowed},
  windows:{create:async options=>{if(incognitoPolicyDisabled)throw new Error('Incognito mode is disabled');const id=900;const tab={id:909,windowId:900,url:options.url,incognito:true};tabs.set(909,tab);actions.push({type:'create-incognito',options});return !incognitoAllowed ? undefined : (createReturnsTabs ? {id,incognito:true,tabs:[tab]} : {id,incognito:true});},remove:async id=>{actions.push({type:'remove-window',id});}},
  runtime: {id:'test-extension',getURL:p=>'chrome-extension://test-extension/'+p,
    getContexts:async({tabIds})=>{const t=tabs.get(tabIds[0]);return t?.documentId&&(!t.documentLifecycle||t.documentLifecycle==='active')?[{contextType:'TAB',tabId:t.id,frameId:0,documentId:t.documentId,documentUrl:t.url}]:[];},
    sendMessage:async message=>{uiBroadcasts.push(message);return {ok:true};},
    onMessage:rtMessage,onInstalled:event(),onStartup:event()},
  declarativeNetRequest:{
    async getEnabledRulesets(){return Array.from(enabledRulesets);},
    async updateEnabledRulesets({enableRulesetIds=[]}){for(const id of enableRulesetIds)enabledRulesets.add(id);},
    async getDisabledRuleIds(){return Array.from(disabledStaticIds);},
    async updateStaticRules({enableRuleIds=[]}){for(const id of enableRuleIds)disabledStaticIds.delete(id);},
    async getDynamicRules(){return Array.from(installed.values());},
    async updateDynamicRules({removeRuleIds=[],addRules=[]}) {if([...removeRuleIds,...addRules.map(r=>r.id)].some(id=>id>=1000&&id<1600)){assert.equal(installed.get(3)?.action.type,'block','network policy changes must be guarded');if(failListSync)throw new Error('injected rule sync failure');}for(const id of removeRuleIds)installed.delete(id);for(const r of addRules)installed.set(r.id,r);},
    async getSessionRules(){return Array.from(session.values());},
    async updateSessionRules({removeRuleIds=[],addRules=[]}) {if(failSessionRuleRemoval && removeRuleIds.length)throw new Error('injected deletion failure');for(const id of removeRuleIds)session.delete(id);for(const r of addRules)session.set(r.id,r);if(addRules.length&&afterGrantInstall){const fn=afterGrantInstall;afterGrantInstall=null;fn();}},
    async isRegexSupported({regex}) {if(rejectLongRegex&&regex.length>=1000)return {isSupported:false,reason:'memoryLimitExceeded'};try{new RegExp(regex);return {isSupported:true};}catch{return {isSupported:false};}}
  },
  tabs:{onRemoved:removed,
    async query(options={}){if(options.windowId!==undefined && failIncognitoTabQuery)throw new Error('injected tab lookup failure');return Array.from(tabs.values()).filter(t=>options.windowId===undefined || t.windowId===options.windowId);},
    async sendMessage(){return {ok:true};},
    async remove(id){tabs.delete(id);actions.push({type:'remove-tab',id});},
    async get(id){if(!tabs.has(id))throw new Error('missing tab');return tabs.get(id);},
    async update(id,{url}){if(failNextTabUpdate){failNextTabUpdate=false;throw new Error('injected navigation failure');}if(!tabs.has(id))throw new Error('missing tab');const t=tabs.get(id);t.url=url;actions.push({type:'update',id,url});return t;},
    async create({url}) {const id=tabs.size+100;const tab={id,url};tabs.set(id,tab);actions.push({type:'create',id,url});return tab;}
  },
  webNavigation:{getFrame:async()=>null,onCommitted:committed,onReferenceFragmentUpdated:fragmentUpdated,onHistoryStateUpdated:historyChanged,onErrorOccurred:navigationError},
  contextMenus:{onClicked:menuClick,removeAll:fn=>fn(),create:(_o,fn)=>fn()},
  alarms:{onAlarm:alarmEvent,create:async()=>{}},
  action:{setBadgeText:async()=>{},setBadgeBackgroundColor:async()=>{},setTitle:async arg=>{titles.push(arg.title);}}
};
const ctx=vm.createContext({chrome,console,URL,Date,Promise,crypto:require('node:crypto').webcrypto,setTimeout,clearTimeout,importScripts:()=>{}});
vm.runInContext(fs.readFileSync(path.join(root,'policy.js'),'utf8'),ctx);
vm.runInContext(fs.readFileSync(path.join(root,'background.js'),'utf8'),ctx);
const pause=async()=>new Promise(r=>setTimeout(r,15));
const send=(request,sender)=>new Promise(resolve=>{
  let settled=false;
  const keep=rtMessage.emit({build:"1.0.3-r20261206.15",...request},sender,result=>{settled=true;resolve({handled:true,result});});
  setTimeout(()=>{if(!settled) resolve({handled:false});},25);
});
(async()=>{
  await pause();
  assert.equal(permissions[0],'TRUSTED_CONTEXTS','logs must be private');
  const global = installed.get(1);
  assert.equal(global.action.type,'redirect');
  assert.equal(global.priority,10);
  assert.equal(global.condition.resourceTypes[0],'main_frame');
  assert.ok(global.action.redirect.regexSubstitution.endsWith('\\0'));
  const parsedManifest=JSON.parse(fs.readFileSync(path.join(root,'manifest.json'),'utf8'));
  assert.equal(parsedManifest.version,'1.0.3');
  assert.ok(parsedManifest.permissions.includes('declarativeNetRequest'));
  assert.ok(parsedManifest.web_accessible_resources[0].resources.includes('confirm.html'));
  const fallback=JSON.parse(fs.readFileSync(path.join(root,'rules','failsafe.json'),'utf8'))[0];
  assert.equal(fallback.action.type,'block');
  assert.ok(global.priority>fallback.priority,'redirect must override failsafe block');

  const target='https://www.google.com/search?q=teams%20url#section';
  const confirm='chrome-extension://test-extension/confirm.html#'+target;
  tabs.set(1,{id:1,url:confirm});
  const sender={id:'test-extension',tab:{id:1},url:confirm,frameId:0};
  assert.equal((await send({type:'confirm-visit',url:'https://evil.example/'},sender)).handled,false);
  assert.equal(session.size,0,'sender must not whitelist arbitrary URL');
  assert.equal((await send({type:'confirm-visit',url:target},{...sender,id:'foreign'})).handled,false);
  assert.equal((await send({type:'confirm-visit',url:target},{...sender,frameId:1})).handled,false);
  const approved=await send({type:'confirm-visit',url:target},sender);
  assert.equal(approved.result.ok,true,'genuine confirmation must open requested URL');
  assert.equal(actions.at(-1).url,target);
  const [grant]=Array.from(session.values());
  assert.equal(grant.action.type,'allow');
  assert.ok(grant.priority>global.priority);
  assert.equal(grant.condition.tabIds[0],1);
  assert.equal(grant.condition.isUrlFilterCaseSensitive,true,'grant must not authorize case-altered paths or tokens');
  assert.ok(new RegExp(grant.condition.regexFilter).test('https://www.google.com/search?q=teams%20url'),
    'URL fragments must not prevent one-time allow');
  assert.ok(new RegExp(grant.condition.regexFilter).test(target),'raw fragment must also match one-time allow');
  assert.ok(new RegExp(grant.condition.regexFilter).test(target.split('#')[0]+'#'),'empty fragment must match');
  assert.ok(!new RegExp(grant.condition.regexFilter).test(target.split('#')[0]+'&extra=1#section'));
  assert.ok(!new RegExp(grant.condition.regexFilter).test('https://www.google.com/phish'));
  assert.ok(!new RegExp(grant.condition.regexFilter).test('https://wwwXgoogle.com/search?q=teams%20url'));
  failSessionRuleRemoval = true;
  committed.emit({tabId:1,frameId:0,url:target});
  await pause();
  assert.equal(session.size,1,'failed grant removal must not be reported as successful');
  assert.equal(installed.get(2).action.type,'block','emergency barrier must cover stale grant');
  assert.ok(installed.get(2).priority>[...session.values()][0].priority);
  const popupSender={id:'test-extension',url:'chrome-extension://test-extension/popup.html'};
  const brokenStatus=await send({type:'get-status'},popupSender);
  assert.equal(brokenStatus.result.ready,false,'active failed removal must be reported as unhealthy');
  assert.ok(brokenStatus.result.error,'reason must be visible');
  failSessionRuleRemoval = false;
  chrome.alarms.onAlarm.emit({name:'leg-expire-grants'});
  await pause();
  assert.equal(session.size,0,'allow rule must be revoked after top-level commit');
  assert.ok(installed.has(1),'global protection must remain in place');
  assert.equal(installed.has(2),false,'emergency barrier clears only after successful cleanup');

  // Stale confirmation pages must not render or edit policy after a new navigation starts.
  tabs.set(401,{id:401,url:confirm,pendingUrl:'https://elsewhere.test/'});
  const staleListSender={...sender,tab:{id:401}};
  assert.equal((await send({type:'list-status',url:target},staleListSender)).result.ok,false);
  assert.equal((await send({type:'list-edit',op:'save',rule:{kind:'white',scope:'url',url:target,note:''},expectedMatches:[]},staleListSender)).result.ok,false);
  // Both opening paths enforce the same URL length even without incognito access.
  const tooLong='https://long.test/'+ 'a'.repeat(4097), longConfirm='chrome-extension://test-extension/confirm.html#'+tooLong;
  tabs.set(402,{id:402,url:longConfirm});
  const longSender={...sender,tab:{id:402},url:longConfirm};
  const beforeLong=actions.length;incognitoAllowed=false;
  assert.equal((await send({type:'confirm-incognito',url:tooLong},longSender)).result.ok,false);
  assert.equal((await send({type:'confirm-visit',url:tooLong},longSender)).result.ok,false);
  assert.equal(actions.length,beforeLong);incognitoAllowed=true;
  // Health checks are serialized with policy writes, not interleaved.
  const order=[];let releaseHealth;
  const waitHealth=new Promise(resolve=>{releaseHealth=resolve;});
  const originalGet=chrome.declarativeNetRequest.getDynamicRules;
  let held=false;
  chrome.declarativeNetRequest.getDynamicRules=async()=>{if(!held){held=true;order.push('health-start');await waitHealth;order.push('health-resume');}return originalGet();};
  const health=vm.runInContext('checkGlobalRule()',ctx);
  const queued=vm.runInContext('runRules',ctx)(()=>{order.push('queued');});
  await pause();assert.deepEqual(order,['health-start']);releaseHealth();await Promise.all([health,queued]);
  assert.deepEqual(order,['health-start','health-resume','queued']);
  chrome.declarativeNetRequest.getDynamicRules=originalGet;
  const ui=await send({type:'get-ui'},popupSender);
  assert.equal(ui.result.ui.show,true);
  assert.equal(ui.result.ui.name,'未命名浏览器');
  assert.equal(ui.result.ui.position.top,0);
  assert.equal(ui.result.ui.position.right,110);
  assert.equal((await send({type:'save-ui',changes:{show:true,name:'测试 Profile'}},popupSender)).result.ok,true);
  assert.ok(titles.some(x=>x.includes('测试 Profile')), 'native toolbar tooltip should contain current Profile note');
  assert.ok(uiBroadcasts.some(x=>x.type==='leg-ui-changed' && x.ui.name==='测试 Profile'), 'extension-owned confirmation page must receive settings broadcast');
  assert.equal((await send({type:'get-ui'},popupSender)).result.ui.name,'测试 Profile');
  const identityManager={id:'test-extension',url:'chrome-extension://test-extension/lists.html',frameId:0};
  assert.equal((await send({type:'get-ui'},identityManager)).result.ui.name,'测试 Profile');
  assert.equal((await send({type:'get-ui'},{...identityManager,id:'foreign'})).handled,false);
  assert.equal((await send({type:'get-ui'},{...identityManager,frameId:1})).handled,false);
  assert.equal((await send({type:'save-ui',changes:{name:'不允许'}},identityManager)).handled,false);
  // Concurrent popup toggle + floating-note edit must not lose either field.
  await send({type:'save-ui',changes:{show:false,name:'并发前'}},popupSender);
  slowUiWrites = true;
  const simultaneous = await Promise.all([
    send({type:'save-ui',changes:{show:true}},popupSender),
    send({type:'save-ui',changes:{name:'隔离账户'}},popupSender)
  ]);
  slowUiWrites = false;
  assert.ok(simultaneous.every(x=>x.result?.ok));
  const afterSimultaneous=(await send({type:'get-ui'},popupSender)).result.ui;
  assert.equal(afterSimultaneous.show,true,'concurrent name edit must not revert visibility');
  assert.equal(afterSimultaneous.name,'隔离账户','concurrent toggle must not overwrite note');
  assert.equal((await send({type:'save-ui',changes:{show:false}},{id:'test-extension',tab:{id:2},url:'https://example.com/dashboard',frameId:0})).handled,false,'page cannot toggle badge');
  tabs.set(50,{id:50,url:confirm});
  const incognitoSender={...sender,tab:{id:50}};
  const privateResult=await send({type:'confirm-incognito',url:target},incognitoSender);
  assert.equal(privateResult.result.ok,true,'incognito must be explicitly approved');
  assert.ok(actions.some(a=>a.type==='create-incognito'&&a.options.url==='about:blank'), 'target must not load in windows.create before grant');
  assert.ok(actions.some(a=>a.type==='update'&&a.id===909&&a.url===target), 'navigate only after incognito grant');
  assert.ok(session.size>=1, 'incognito one-time grant must be present');
  await pause();
  assert.equal(tabs.get(50).url,'about:blank', 'existing source tab must not be destroyed');
  committed.emit({tabId:909,frameId:0,url:target});
  await pause();
  assert.equal(session.size,0,'incognito approval must also be revoked after commit');
  // Some Chromium builds return a Window object without populated tabs.
  // The extension must recover the new tab by windowId.
  createReturnsTabs = false;
  tabs.set(52,{id:52,url:confirm});
  const recovered = await send({type:'confirm-incognito',url:target},{...sender,tab:{id:52}});
  assert.equal(recovered.result.ok,true,'incognito tab fallback must succeed');
  assert.ok(actions.some(a=>a.type==='update'&&a.id===909&&a.url===target));
  committed.emit({tabId:909,frameId:0,url:target});
  await pause();
  // An unavailable window tab list must fail closed and clean up the blank window.
  failIncognitoTabQuery = true;
  tabs.set(53,{id:53,url:confirm});
  const failedRecovery = await send({type:'confirm-incognito',url:target},{...sender,tab:{id:53}});
  assert.equal(failedRecovery.result.ok,false);
  assert.ok(actions.some(a=>a.type==='remove-window'&&a.id===900));
  failIncognitoTabQuery = false;
  createReturnsTabs = true;

  tabs.set(51,{id:51,url:confirm});
  incognitoAllowed=false;
  const countBefore=actions.filter(a=>a.type==='create-incognito').length;
  const grantedBefore=session.size;
  const openedWithoutAccess=await send({type:'confirm-incognito',url:target},{...sender,tab:{id:51}});
  assert.equal(openedWithoutAccess.result.ok,true,'incognito launch must work without extension access');
  assert.equal(actions.filter(a=>a.type==='create-incognito').length,countBefore+1);
  const latestLaunch=actions.filter(a=>a.type==='create-incognito').at(-1);
  assert.equal(latestLaunch.options.url,target,'without incognito access Chrome opens approved URL directly');
  assert.equal(session.size,grantedBefore,'must not invent an inaccessible incognito tab grant');
  await pause();
  assert.equal(tabs.get(51).url,'about:blank','source confirm tab stays protected');
  incognitoAllowed=false;
  incognitoPolicyDisabled=true;
  tabs.set(54,{id:54,url:confirm});
  const blockedByPolicy=await send({type:'confirm-incognito',url:target},{...sender,tab:{id:54}});
  assert.equal(blockedByPolicy.result.ok,false,'Chrome policy denial must be reported');
  assert.match(blockedByPolicy.result.reason,/不允许创建无痕窗口/);
  assert.equal(tabs.get(54).url,confirm,'policy denial must keep original confirmation page');
  incognitoPolicyDisabled=false;
  incognitoAllowed=true;
  assert.equal((await send({type:'confirm-incognito',url:target},{...sender,tab:{id:51},id:'foreign'})).handled,false,'foreign sender must be rejected');
  const uiAfter=await send({type:'save-ui',changes:{name:'<img src=x onerror=alert(1)>'}},popupSender);
  assert.equal(uiAfter.result.ui.name.length<=24,true,'profile note length must be limited');
  assert.equal((await send({type:'save-ui',changes:{role:'admin'}},popupSender)).handled,false);
  const tabSender={id:'test-extension',tab:{id:2},url:'https://example.com/dashboard',frameId:0};
  const moved=await send({type:'save-ui',changes:{position:{top:2,right:145}}},tabSender);
  assert.equal(moved.result.ok,true,'dragged position must save');
  assert.equal((await send({type:'get-ui'},popupSender)).result.ui.position.right,145);
  assert.equal((await send({type:'save-ui',changes:{position:{top:-1,right:20}}},tabSender)).result.ok,false,'negative position must be rejected');
  assert.equal((await send({type:'save-ui',changes:{position:{top:0,right:20000}}},tabSender)).result.ok,false,'oversized position must be rejected');

  tabs.set(2,{id:2,url:'https://example.com/dashboard'});
  const pageSender={id:'test-extension',tab:{id:2},url:tabs.get(2).url,frameId:0};
  const beforeRetiredClick=actions.length;
  assert.equal((await send({type:'click-guard',url:'https://example.com/path',newTab:true},pageSender)).handled,false,'retired DOM bridge must not create a second navigation');
  assert.equal(actions.length,beforeRetiredClick);
  assert.equal(tabs.get(2).url,'https://example.com/dashboard');
  assert.equal((await send({type:'click-guard',url:'javascript:alert(1)',newTab:true},pageSender)).handled,false);
  for (const url of ['https://drive.google.com/?authuser=0','https://drive.google.com/drive/u/0/my-drive','https://about.google/intl/zh-CN/products/?tab=oh']) {
    assert.ok(new RegExp(global.condition.regexFilter).test(url),'actual main-frame navigation remains guarded');
  }

  const oldGrantId=10008;
  session.set(oldGrantId,{id:oldGrantId,action:{type:'allow'},condition:{tabIds:[99]}});
  chrome.alarms.onAlarm.emit({name:'leg-expire-grants'});
  await pause();
  assert.equal(session.has(oldGrantId),false,'orphan grants must be removed');

  // A disabled static failsafe must be restored before ON is claimed.
  enabledRulesets.delete('failsafe'); disabledStaticIds.add(1);
  const status=await send({type:'get-status'},popupSender);
  assert.equal(status.result.ready,true);
  assert.ok(enabledRulesets.has('failsafe'));
  assert.equal(disabledStaticIds.has(1),false);
  assert.equal(status.result.guards[0],true);
  assert.equal(status.result.guards[1],true);
  installed.set(1,{id:1, priority:10,action:{type:'allow'},condition:{}});
  const repaired=await send({type:'get-status'},popupSender);
  assert.equal(repaired.result.ready,true);
  assert.equal(installed.get(1).action.type,'redirect','altered dynamic rule must be repaired');

  const ruleUrl='https://list.example/Account?mode=1#fragment';
  const ruleConfirm='chrome-extension://test-extension/confirm.html#'+ruleUrl;
  const listSender={id:'test-extension',tab:{id:77},url:ruleConfirm,frameId:0};
  const mgr={id:'test-extension',tab:{id:78},url:'chrome-extension://test-extension/lists.html',frameId:0};
  tabs.set(77,{id:77,url:ruleConfirm});
  const white={kind:'white',scope:'url',url:ruleUrl,note:'工作'};
  const black={kind:'black',scope:'site',url:ruleUrl,note:'禁止'};
  assert.equal((await send({type:'list-edit',op:'save',rule:white},pageSender)).handled,false,'web page may not edit lists');
  assert.equal((await send({type:'list-all'},listSender)).handled,false,'confirmation may not enumerate lists');
  assert.equal((await send({type:'list-edit',op:'save',rule:{...white,url:'https://evil.example/'}},listSender)).result.ok,false);
  assert.equal((await send({type:'list-edit',op:'save',rule:{...white,url:'https://u:p@list.example/'}},mgr)).result.ok,false);
  assert.equal((await send({type:'confirm-visit',url:ruleUrl,automatic:true},listSender)).result.ok,false,'unlisted link cannot auto approve');
  assert.equal((await send({type:'list-edit',op:'save',url:ruleUrl,rule:white,expectedMatches:[]},listSender)).result.kind,'white');
  assert.equal((await send({type:'list-status',url:'https://list.example/account?mode=1'},popupSender)).result.kind,'none','exact URL case sensitive');
  assert.equal((await send({type:'confirm-visit',url:ruleUrl,automatic:true},listSender)).result.ok,true);
  assert.ok(session.size>0,'white approval still uses existing temporary grant');
  tabs.set(77,{id:77,url:ruleConfirm});
  const changed=await send({type:'list-edit',op:'save',rule:black},mgr);
  assert.equal(changed.result.ok,true);
  assert.equal(session.size,0,'policy edit revokes old grants');
  const blackRule=Array.from(installed.values()).find(x=>x.id>=1000 && x.action.type==='redirect');
  assert.ok(blackRule.priority>100);
  assert.equal(blackRule.action.redirect.regexSubstitution,'chrome-extension://test-extension/confirm.html#\\0');
  assert.equal(new RegExp(blackRule.condition.regexFilter).exec('https://list.example/Account?mode=1')[0],'https://list.example/Account?mode=1','redirect preserves entire URL');
  assert.ok(!new RegExp(blackRule.condition.regexFilter).test('https://list.example.evil.test/a'));
  assert.equal((await send({type:'list-status',url:ruleUrl},popupSender)).result.kind,'black');
  assert.equal((await send({type:'confirm-visit',url:ruleUrl},listSender)).result.ok,false);
  incognitoAllowed=false;
  assert.equal((await send({type:'confirm-incognito',url:ruleUrl},listSender)).result.ok,false);
  incognitoAllowed=true;
  tabs.set(79,{id:79,url:'https://list.example/new'});
  historyChanged.emit({tabId:79,frameId:0,url:'https://list.example/new'});await pause();
  assert.equal(tabs.get(79).url,'chrome-extension://test-extension/confirm.html#https://list.example/new','SPA blacklist best effort');
  tabs.set(179,{id:179,url:'https://list.example/new',pendingUrl:'https://other.test/next'});
  historyChanged.emit({tabId:179,frameId:0,url:'https://list.example/new'});await pause();
  assert.equal(tabs.get(179).url,'https://list.example/new','stale SPA check may not replace pending navigation');
  failListWrite=true;
  assert.equal((await send({type:'list-edit',op:'delete',key:'site|https://list.example'},mgr)).result.ok,false);
  assert.ok(Array.from(installed.values()).some(x=>x.id>=1000),'failed storage write restores black rule');
  failListWrite=false;
  const matchSnapshot=(await send({type:'list-status',url:ruleUrl},listSender)).result.matches;
  assert.equal((await send({type:'list-edit',op:'save',url:ruleUrl,rule:white,expectedMatches:[]},popupSender)).result.ok,false,'stale popup write must not override new black rule');
  assert.equal((await send({type:'list-edit',op:'save',url:ruleUrl,rule:{...white,url:'https://unrelated.test/'},expectedMatches:matchSnapshot},popupSender)).result.ok,false,'popup cannot change unrelated rule through quick UI');
  assert.equal((await send({type:'list-edit',op:'save',url:ruleUrl,rule:white,expectedMatches:[]},listSender)).result.ok,false,'stale quick write must not overwrite newer list');
  assert.equal((await send({type:'list-edit',op:'delete',key:'site|https://list.example',expectedMatches:[]},listSender)).result.ok,false,'stale quick removal cannot remove new rule');
  assert.equal((await send({type:'list-edit',op:'delete',key:'site|https://list.example',expectedMatches:matchSnapshot},listSender)).result.kind,'white');
  assert.ok(!Array.from(installed.values()).some(x=>x.id>=1000 && x.action.type==='redirect'));
  assert.ok(Array.from(installed.values()).some(x=>x.id>=1000 && x.action.type==='allow'));
  assert.equal((await send({type:'list-edit',op:'delete',key:'url|https://list.example/Account?mode=1'},mgr)).result.rows.length,0);
  assert.equal((await send({type:'list-status',url:ruleUrl},popupSender)).result.kind,'none');
  // 1.0.2: stale frontend, unreadable/corrupt lists and recovery without deleting data.
  const build='1.0.3-r20261206.15';
  const stale=await send({type:'list-status',url:ruleUrl,build:'older'},popupSender);
  assert.equal(stale.result.code,'LEG-01');assert.equal(stale.result.build,build);
  local.set('leg_lists_v1',[{kind:'black',scope:'url',url:'https://list.example/Account?mode=1',note:'保留'}]);
  failListRead=true;
  const failedRead=await send({type:'list-status',url:ruleUrl,build},popupSender);
  assert.equal(failedRead.result.ok,false);assert.equal(failedRead.result.code,'LEG-13');
  assert.equal((await send({type:'get-status',build},popupSender)).result.ready,false);
  assert.equal(installed.get(3).action.type,'block','unreadable policy must quarantine native allows');
  failListRead=false;
  const listRecovered=await send({type:'list-status',url:ruleUrl,build},popupSender);
  assert.equal(listRecovered.result.kind,'black');assert.equal(listRecovered.result.build,build);
  assert.equal(installed.has(3),false,'verified recovery removes policy barrier');
  assert.equal((await send({type:'get-status',build},popupSender)).result.ready,true);
  local.set('leg_lists_v1',null);
  assert.equal((await send({type:'list-status',url:ruleUrl,build},popupSender)).result.code,'LEG-12');
  assert.equal(local.get('leg_lists_v1'),null,'corrupt lists must not be silently erased');
  local.set('leg_lists_v1',[]);
  assert.equal((await send({type:'list-status',url:ruleUrl,build},popupSender)).result.kind,'none');
  // Batch: atomic snapshot guard, scoped authorization, local backup and restore.
  const pathRule={kind:'black',scope:'path',url:'https://bulk.test/work/',note:'工作目录'};
  const newWhite={kind:'white',scope:'site',url:'https://bulk.test',note:'工作'};
  assert.equal((await send({type:'list-edit',op:'batch',expected:[],rows:[pathRule]},popupSender)).result.ok,false);
  assert.equal((await send({type:'list-edit',op:'batch',expected:[],rows:[pathRule]},listSender)).result.ok,false);
  assert.equal((await send({type:'list-edit',op:'batch',expected:[],rows:[pathRule]},pageSender)).handled,false);
  assert.equal((await send({type:'list-edit',op:'batch',expected:[],rows:[pathRule,newWhite]},mgr)).result.ok,true);
  assert.equal((await send({type:'list-status',url:'https://bulk.test/work/item'},mgr)).result.kind,'black');
  assert.equal((await send({type:'list-status',url:'https://bulk.test/work-other/'},mgr)).result.kind,'white');
  assert.equal((await send({type:'list-edit',op:'batch',expected:[],rows:[]},mgr)).result.ok,false,'stale writer cannot overwrite');
  const snapshot=(await send({type:'list-all'},mgr)).result;
  assert.equal(snapshot.rows.length,2);assert.ok(snapshot.backupAt);
  failListWrite=true;
  assert.equal((await send({type:'list-edit',op:'batch',expected:snapshot.rows,rows:[]},mgr)).result.ok,false);
  assert.equal((await send({type:'list-status',url:'https://bulk.test/work/x'},mgr)).result.kind,'black');
  failListWrite=false;
  assert.equal((await send({type:'list-edit',op:'restore',expected:snapshot.rows},mgr)).result.rows.length,0);
  assert.equal((await send({type:'list-edit',op:'restore',expected:[]},mgr)).result.rows.length,2);
  assert.equal((await send({type:'list-edit',op:'batch',expected:snapshot.rows,rows:[pathRule,pathRule]},mgr)).result.ok,false);
  const diag=(await send({type:'diagnostics'},popupSender)).result.diagnostics;
  assert.equal(diag.ready,true);assert.ok(!JSON.stringify(diag).includes('bulk.test'));assert.equal((await send({type:'diagnostics'},pageSender)).handled,false);
  menuClick.emit({menuItemId:'leg-manage-link',linkUrl:'https://bulk.test/work/x?token=TEST'});await pause();
  const menuAction=actions.findLast(x=>x.type==='create'&&x.url.startsWith('chrome-extension://test-extension/lists.html#'));const menuUrl=menuAction.url;
  assert.ok(!menuUrl.includes('bulk.test'));const token=menuUrl.split('#')[1];
  assert.equal((await send({type:'list-prefill',token},pageSender)).handled,false);
  const menuSender={...mgr,tab:{id:menuAction.id},url:menuUrl};
  assert.equal((await send({type:'list-prefill',token},{...menuSender,tab:{id:menuAction.id+1}})).result.ok,false,'another editor cannot consume the token');
  assert.equal((await send({type:'list-prefill',token},{...menuSender,tab:{id:menuAction.id,incognito:true}})).result.ok,false,'wrong window privacy context cannot consume');
  assert.equal((await send({type:'list-prefill',token},menuSender)).result.url,'https://bulk.test/work/x?token=TEST');
  assert.equal((await send({type:'list-prefill',token},menuSender)).result.ok,false,'prefill token is single-use');
  menuClick.emit({menuItemId:'leg-manage-link',pageUrl:'https://close.test/'});await pause();
  const closed=actions.findLast(x=>x.type==='create');removed.emit(closed.id);await pause();
  assert.equal((await send({type:'list-prefill',token:closed.url.split('#')[1]},{...mgr,tab:{id:closed.id},url:closed.url})).result.ok,false,'closing editor discards prefill');
  const count=actions.length;menuClick.emit({menuItemId:'leg-manage-link',linkUrl:'javascript:alert(1)'});await pause();assert.equal(actions.length,count);
  installed.delete(1);alarmEvent.emit({name:'leg-expire-grants'});await pause();assert.equal(installed.get(1).action.type,'redirect','alarm repairs global rule');
  const errorUrl='https://other.test/test',errorConfirm='chrome-extension://test-extension/confirm.html#'+errorUrl;
  tabs.set(83,{id:83,url:errorConfirm});const errorSender={id:'test-extension',tab:{id:83},url:errorConfirm,frameId:0};
  assert.equal((await send({type:'confirm-visit',url:errorUrl},errorSender)).result.ok,true);
  navigationError.emit({frameId:0,tabId:83,url:errorUrl});await pause();assert.equal(session.size,0,'matching navigation error revokes grant');
  // Audit: stale confirmation after asynchronous rule installation must not
  // overwrite a newer URL. Revoke its just-created grant.
  tabs.set(84,{id:84,url:errorConfirm});const staleSender={...errorSender,tab:{id:84}};
  afterGrantInstall=()=>{tabs.get(84).pendingUrl='https://other.test/new';};
  const staleOpen=await send({type:'confirm-visit',url:errorUrl},staleSender);
  assert.equal(staleOpen.result.ok,false);assert.equal(staleOpen.result.reason,'确认页已失效');
  assert.equal(tabs.get(84).url,errorConfirm);assert.equal(session.size,0);
  // A successful API return is not a substitute for verifying the installed grant.
  tabs.set(184,{id:184,url:errorConfirm});
  afterGrantInstall=()=>{const [r]=session.values();session.set(r.id,{...r,condition:{...r.condition,tabIds:[184,185]}});};
  const badGrant=await send({type:'confirm-visit',url:errorUrl},{...errorSender,tab:{id:184}});
  assert.equal(badGrant.result.ok,false);assert.equal(badGrant.result.reason,'临时放行规则校验失败');
  assert.equal(tabs.get(184).url,errorConfirm);assert.equal(session.size,0);
  tabs.set(185,{id:185,url:errorConfirm});afterGrantInstall=()=>session.clear();
  const missingGrant=await send({type:'confirm-visit',url:errorUrl},{...errorSender,tab:{id:185}});
  assert.equal(missingGrant.result.ok,false);assert.equal(tabs.get(185).url,errorConfirm);assert.equal(session.size,0);
  tabs.set(186,{id:186,url:errorConfirm});afterGrantInstall=()=>{throw new Error('injected uncertain install');};
  const uncertainGrant=await send({type:'confirm-visit',url:errorUrl},{...errorSender,tab:{id:186}});
  assert.equal(uncertainGrant.result.ok,false);assert.equal(tabs.get(186).url,errorConfirm);assert.equal(session.size,0,'uncertain install must still be cleaned');
  assert.equal((await send({type:'save-ui',changes:{name:'iframe'}},{id:'test-extension',tab:{id:2},frameId:1,url:'https://teams.microsoft.com/v2/'})).handled,false);
  // Reject inactive confirmations and recover unexpected extension-owned rules.
  installed.set(42,{id:42,priority:1000,action:{type:'allow'},condition:{resourceTypes:['main_frame']}});
  session.set(43,{id:43,priority:1000,action:{type:'allow'},condition:{resourceTypes:['main_frame']}});
  assert.equal((await send({type:'get-status'},popupSender)).result.ready,true);
  assert.equal(installed.has(42),false);assert.equal(session.has(43),false);
  tabs.set(85,{id:85,url:errorConfirm});const alteredSender={...errorSender,tab:{id:85}};
  assert.equal((await send({type:'confirm-visit',url:errorUrl},alteredSender)).result.ok,true);
  const altered=[...session.values()][0];session.set(altered.id,{...altered,priority:1000});
  assert.equal((await send({type:'get-status'},popupSender)).result.ready,true);
  assert.equal(session.size,0,'altered grant must be revoked');
  // Continuity is observational only, never an origin-wide grant.
  const chainOrigin='https://chain.test', first=chainOrigin+'/entry?secret=PRIVATE_CHAIN_TOKEN';
  const makeConfirm=(id,url)=>{const address='chrome-extension://test-extension/confirm.html#'+url;tabs.set(id,{id,url:address});return {id:'test-extension',tab:{id},url:address,frameId:0};};
  let chainSender=makeConfirm(180,first);
  assert.equal((await send({type:'confirm-visit',url:first},chainSender)).result.ok,true);
  const chainGrant=[...session.values()][0];
  assert.ok(!new RegExp(chainGrant.condition.regexFilter).test(chainOrigin+'/next'),'same-origin hint cannot expand permission');
  assert.deepEqual(Array.from(chainGrant.condition.tabIds),[180]);
  committed.emit({tabId:180,frameId:0,url:first});await pause();
  const next=chainOrigin+'/next';chainSender=makeConfirm(180,next);
  assert.equal((await send({type:'list-status',url:next},chainSender)).result.recentVisit,'same-origin');
  assert.equal((await send({type:'list-status',url:next},makeConfirm(181,next))).result.recentVisit,'');
  assert.equal((await send({type:'confirm-visit',url:next,automatic:true},chainSender)).result.ok,false,'same-origin continuation must not bypass the whitelist check');
  const other='https://chain.test:8443/next';
  assert.equal((await send({type:'list-status',url:other},makeConfirm(180,other))).result.recentVisit,'cross-origin');
  await send({type:'confirm-seen',url:other},makeConfirm(180,other));
  removed.emit(180);await pause();
  assert.equal((await send({type:'list-status',url:next},makeConfirm(180,next))).result.recentVisit,'');
  // Whitelist matches remain automatic beyond both old limits, even on the same tab.
  const chainRows=(await send({type:'list-all'},mgr)).result.rows;
  const chainWhite={kind:'white',scope:'site',url:chainOrigin,note:''};
  const chainBlack={kind:'black',scope:'url',url:chainOrigin+'/blocked',note:''};
  assert.equal((await send({type:'list-edit',op:'batch',expected:chainRows,rows:[...chainRows,chainWhite,chainBlack]},mgr)).result.ok,true);
  const start=Date.now();
  for(const dest of [...Array(25).fill(chainOrigin+'/checkpoint?next=home'),...Array.from({length:25},(_,i)=>chainOrigin+'/step'+i)]){
    const sender=makeConfirm(182,dest);
    assert.equal((await send({type:'confirm-visit',url:dest,automatic:true},sender)).result.ok,true,'whitelist access must not be stopped by a counter');
    assert.equal(session.size,1,'only one active grant');
    const grant=[...session.values()][0];
    assert.deepEqual(Array.from(grant.condition.tabIds),[182]);
    assert.ok(new RegExp(grant.condition.regexFilter).test(dest));
    assert.ok(!new RegExp(grant.condition.regexFilter).test(chainOrigin+'/blocked'));
    assert.ok(!new RegExp(grant.condition.regexFilter).test(chainOrigin+'/unrelated'));
    committed.emit({tabId:182,frameId:0,url:dest});await pause();
    assert.equal(session.size,0,'every committed grant must be revoked');
  }
  assert.ok(Date.now()-start<30000,'exercise both old thresholds within their former window');
  const blocked=chainOrigin+'/blocked';
  assert.equal((await send({type:'confirm-visit',url:blocked,automatic:true},makeConfirm(182,blocked))).result.reason,'黑名单已阻止，请先移除规则');await pause();
  assert.equal((await send({type:'confirm-visit',url:blocked},makeConfirm(182,blocked))).result.ok,false);await pause();
  const unrelated='https://unlisted-chain.test/next';
  assert.equal((await send({type:'confirm-visit',url:unrelated,automatic:true},makeConfirm(182,unrelated))).result.ok,false,'cross-origin unlisted destination must still require confirmation');await pause();
  const loopDest=chainOrigin+'/step4';
  assert.equal((await send({type:'confirm-visit',url:loopDest},makeConfirm(182,loopDest))).result.ok,true,'manual approval remains available');
  committed.emit({tabId:182,frameId:0,url:loopDest});await pause();
  assert.equal((await send({type:'confirm-visit',url:loopDest,automatic:true},makeConfirm(183,loopDest))).result.ok,true,'other tab is independent');
  committed.emit({tabId:183,frameId:0,url:loopDest});await pause();
  assert.equal(session.size,0);
  assert.equal((await send({type:'list-edit',op:'batch',expected:[...chainRows,chainWhite,chainBlack],rows:chainRows},mgr)).result.ok,true);
  // Synthetic checkpoint fixture by default; a local operator may supply a
  // real URL via environment, never committed to the public repository.
  const fb=process.env.LEG_CHECKPOINT_TEST_URL||'https://www.facebook.com/checkpoint/1234567890123456/?next=https%3A%2F%2Fwww.facebook.com%2F#';
  const fbExact={kind:'white',scope:'url',url:fb,note:'checkpoint test'};
  const fbSite={kind:'white',scope:'site',url:'https://www.facebook.com',note:'site test'};
  const fbBlack={kind:'black',scope:'url',url:'https://www.facebook.com/blocked',note:''};
  // Model Chrome's documented main-frame rule priority; not a browser or live login test.
  function matchesNetwork(r,url){const c=r.condition;if(c.regexFilter)return new RegExp(c.regexFilter,c.isUrlFilterCaseSensitive?'':'i').test(url);const pattern=c.urlFilter;assert.ok(pattern.startsWith('|'));return pattern.endsWith('|')?url===pattern.slice(1,-1):url.startsWith(pattern.slice(1));}
  function nativeDecision(raw,type='main_frame'){
    const u=new URL(raw);
    const rules=[fallback,...installed.values()].filter(r=>r.condition.resourceTypes?.includes(type)&&matchesNetwork(r,u.href));
    return rules.sort((a,b)=>b.priority-a.priority)[0]?.action.type||'none';
  }
  const originalRows=(await send({type:'list-all'},mgr)).result.rows;
  let result=await send({type:'list-edit',op:'batch',expected:originalRows,rows:[fbExact]},mgr);assert.equal(result.result.ok,true);
  assert.equal(nativeDecision(fb),'allow');assert.equal(nativeDecision(fb.split('#')[0]),'allow');
  assert.equal(nativeDecision(fb.split('#')[0]+'#another#fragment'),'allow');
  assert.equal(nativeDecision(fb.split('#')[0]+'&extra=1#'),'redirect');
  assert.equal(nativeDecision('https://www.facebook.com/'),'redirect');
  assert.equal(nativeDecision(fb.replace(/checkpoint\/\d+\//,'checkpoint/0000000000000000/')),'redirect');
  assert.equal(nativeDecision(fb.replace('%3A','%3a')),'redirect','exact query remains case-sensitive');
  assert.equal(nativeDecision(fb,'sub_frame'),'none');
  result=await send({type:'list-edit',op:'batch',expected:result.result.rows,rows:[fbSite,fbBlack]},mgr);assert.equal(result.result.ok,true);
  const fbRows=result.result.rows;
  // Fallback only for a confirmation already created before a native rule was installed.
  const fallbackSender=makeConfirm(190,fb);
  assert.equal((await send({type:'confirm-visit',url:fb,automatic:true},fallbackSender)).result.ok,true);
  const returned=makeConfirm(190,fb);committed.emit({tabId:190,frameId:0,url:returned.url});await pause();
  assert.equal((await send({type:'confirm-visit',url:fb,automatic:true},returned)).result.reason,'白名单放行后仍返回确认页，请点击下方“检测网络规则”');await pause();
  assert.equal((await send({type:'confirm-visit',url:fb},returned)).result.ok,true);
  committed.emit({tabId:190,frameId:0,url:fb});await pause();
  assert.equal((await send({type:'confirm-visit',url:fb,automatic:true},makeConfirm(190,fb))).result.ok,true,'real web commit clears recovery; normal repeat visits not limited');
  committed.emit({tabId:190,frameId:0,url:fb});await pause();
  const updateCount=actions.length;
  for(const dest of Array.from({length:60},(_,i)=>i%3===0?fb:i%3===1?'https://www.facebook.com/':'https://www.facebook.com/checkpoint/?step='+i)){
    assert.equal(nativeDecision(dest),'allow');
  }
  assert.equal(actions.length,updateCount,'native rule simulation does not invoke tabs.update or confirmation');
  assert.equal(session.size,0);
  assert.equal(nativeDecision(fbBlack.url),'redirect');assert.equal(nativeDecision(fbBlack.url+'#'),'redirect');assert.equal(nativeDecision(fbBlack.url+'#fragment'),'redirect');
  for(const u of ['https://facebook.com/','https://www.facebook.com.evil.test/','http://www.facebook.com/','https://www.facebook.com:8443/','https://other.test/'])assert.equal(nativeDecision(u),'redirect');
  // Unsuccessful persistence: old policy remains. Uncertain committed write:
  // authoritative stored policy wins, never restore obsolete native allows.
  failListWrite=true;
  assert.equal((await send({type:'list-edit',op:'batch',expected:fbRows,rows:[]},mgr)).result.ok,false);
  assert.equal(nativeDecision(fb),'allow');assert.equal(installed.has(3),false);
  failListWrite=false;uncertainListWrite=true;
  assert.equal((await send({type:'list-edit',op:'batch',expected:fbRows,rows:[]},mgr)).result.ok,false);
  uncertainListWrite=false;
  assert.equal(nativeDecision(fb),'redirect');assert.equal(installed.has(3),false);
  // Simulate crash window: new dynamic allow persisted but storage still empty.
  const staleRule=vm.runInContext('networkListRules([{kind:"white",scope:"site",url:"https://www.facebook.com",note:""}])[0]',ctx);
  installed.set(1000,staleRule);installed.set(3,vm.runInContext('({...emergencyRule(),id:POLICY_BARRIER_ID,priority:1100})',ctx));
  assert.equal(nativeDecision(fb),'block');
  failListSync=true;
  assert.equal((await send({type:'get-status'},popupSender)).result.ready,false);
  assert.equal(nativeDecision(fb),'block','failed recovery must not release stale allow');
  failListSync=false;
  assert.equal((await send({type:'get-status'},popupSender)).result.ready,true);
  assert.equal(nativeDecision(fb),'redirect');assert.equal(installed.has(3),false);
  assert.ok(observedPolicyWrites>0);
  result=await send({type:'list-edit',op:'batch',expected:[],rows:originalRows},mgr);assert.equal(result.result.ok,true);
  console.log('PASS: exact Facebook checkpoint fixture, 60 native whitelist match simulations, blocked and unlisted redirects, guarded policy writes, uncertain storage commit and crash recovery.');
  // Real local HTTP responses, with the generated DNR decision evaluated by
  // the test harness. This is not a browser extension / Facebook session test.
  const http=require('node:http');const received=[];
  const server=http.createServer((req,res)=>{let body='';req.on('data',d=>body+=d);req.on('end',()=>{
    received.push({path:req.url,method:req.method,body});
    const code=Number(req.url.slice(1));
    if([301,302,303,307,308].includes(code)){res.writeHead(code,{Location:'/end'});res.end();}
    else if(req.url==='/to-blocked'){res.writeHead(302,{Location:'/blocked'});res.end();}
    else {res.writeHead(200);res.end('ok');}
  });});
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  try{
    const origin='http://127.0.0.1:'+server.address().port;
    const httpRules=[{kind:'white',scope:'site',url:origin,note:''},{kind:'black',scope:'url',url:origin+'/blocked',note:''}];
    result=await send({type:'list-edit',op:'batch',expected:originalRows,rows:httpRules},mgr);assert.equal(result.result.ok,true);
    for(const code of [301,302,303,307,308]){
      const start=origin+'/'+code;assert.equal(nativeDecision(start),'allow');
      // Preflight the only known fixture redirect target, then let Node's
      // fetch implementation follow the real HTTP redirect with its own semantics.
      assert.equal(nativeDecision(origin+'/end'),'allow');
      const response=await fetch(start,{method:'POST',body:'fixture=1'});assert.equal(response.status,200);await response.text();
      assert.equal(received.at(-1).path,'/end');assert.equal(received.at(-1).method,[307,308].includes(code)?'POST':'GET');
      assert.equal(received.at(-1).body,[307,308].includes(code)?'fixture=1':'');
    }
    assert.equal(nativeDecision(origin+'/to-blocked'),'allow');
    const denied=await fetch(origin+'/to-blocked',{redirect:'manual'});await denied.text();
    assert.equal(nativeDecision(new URL(denied.headers.get('location'),origin).href),'redirect');
    assert.ok(!received.some(r=>r.path==='/blocked'),'model does not dispatch denied target');
    result=await send({type:'list-edit',op:'batch',expected:httpRules,rows:originalRows},mgr);assert.equal(result.result.ok,true);
    console.log('PASS: local HTTP 301/302/303/307/308 with Node fetch; DNR decision modeled separately; POST body retained on 307/308; black redirect not sent.');
  }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}

  const log=JSON.stringify(local.get('leg_events'));
  assert.ok(!log.includes('teams%20url'),'logs must not persist URL paths');
  assert.ok(!log.includes('PRIVATE_CHAIN_TOKEN'),'continuity diagnostics never persist query parameters');
  assert.ok(!log.includes('automatic-loop-paused'));
  console.log('PASS: 50 automatic whitelist navigations in one tab, including 25 repeated URLs; no broader grants, blacklist and unlisted targets still enforced.');
  assert.ok(!log.includes('#section'),'logs must not persist URL fragments');
  assert.equal((await send({type:'get-status'},pageSender)).handled,false);
  assert.equal((await send({type:'clear-events'},pageSender)).handled,false);
  assert.equal((await send({type:'clear-events'},popupSender)).result.ok,true);
  await pause(); assert.equal(local.has('leg_events'),false);
  console.log('PASS: persisted intercept rule, fail-safe, one-time confirmation, exact URL, cleanup, source authorization, log privacy.');
  { // Explicit save-and-continue: one message, exact target, no hidden replay.
    const one='https://one-click.test/?v='+ 'A%2526b'.repeat(180), tab=671;
    let sender=makeConfirm(tab,one);
    const save=(sender,url,extra={})=>send({type:'list-edit',op:'save',url,continueVisit:true,expectedMatches:[],rule:{kind:'white',scope:'url',url,note:''},...extra},sender);
    const saved=(await save(sender,one)).result;
    assert.equal(saved.ok,true);assert.equal(saved.continuation,'dispatched');assert.equal(tabs.get(tab).url,one);
    assert.equal((await send({type:'list-status',url:one},makeConfirm(tab,one))).result.kind,'white');
    const matches=(await send({type:'list-status',url:one},makeConfirm(tab,one))).result.matches;
    const retry=(await save(makeConfirm(tab,one),one,{expectedMatches:matches})).result;
    assert.equal(retry.continuation,'dispatched','explicit retry is not blocked by auto-loop guard');
    committed.emit({tabId:tab,frameId:0,url:one});await pause();
    const second='https://one-click.test/next?different=1';sender=makeConfirm(tab,second);
    assert.equal((await send({type:'list-status',url:second},sender)).result.kind,'none','next URL requires authorization');
    failNextTabUpdate=true;
    const failed=(await save(sender,second)).result;
    assert.equal(failed.ok,true);assert.equal(failed.continuation,'failed');assert.equal(tabs.get(tab).url,sender.url);
    const after=(await send({type:'list-status',url:second},sender)).result;
    assert.equal(after.kind,'white','failed dispatch still reports saved list');
    assert.equal((await save(sender,second,{expectedMatches:after.matches})).result.continuation,'dispatched');
    committed.emit({tabId:tab,frameId:0,url:second});await pause();
    const third='https://one-click.test/never';sender=makeConfirm(tab,third);
    failListWrite=true;const failedSave=(await save(sender,third)).result;failListWrite=false;
    assert.equal(failedSave.ok,false);assert.equal(tabs.get(tab).url,sender.url);
    assert.equal((await save(sender,third,{url:second})).result.ok,false,'mismatched target cannot dispatch');
    const before=(await send({type:'list-all'},mgr)).result.rows;
    const black={kind:'black',scope:'site',url:'https://one-click.test',note:''};
    assert.equal((await send({type:'list-edit',op:'batch',expected:before,rows:[...before,black]},mgr)).result.ok,true);
    const denied=(await send({type:'list-status',url:third},sender)).result;
    const blocked=(await save(sender,third,{expectedMatches:denied.matches})).result;
    assert.equal(blocked.continuation,'blocked');assert.equal(tabs.get(tab).url,sender.url);
    const current=(await send({type:'list-all'},mgr)).result.rows;
    assert.equal((await send({type:'list-edit',op:'batch',expected:current,rows:current.filter(r=>!r.url.startsWith('https://one-click.test'))},mgr)).result.ok,true);
    console.log('PASS: one-message whitelist save/dispatch, same-target explicit retry, next destination unlisted, failure separation, stale/foreign URL rejection and black priority.');
  }
  { // Long URL regressions; synthetic Google-style fixture, no live ad click.
    const initial=(await send({type:'list-all'},mgr)).result.rows;
    const url=process.env.LEG_LONG_TEST_URL||'https://www.google.com/aclk?sa=L&adurl=https%3A%2F%2Fexample.test%2F&opaque='+'Ab9%2526'.repeat(260);
    assert.ok(url.length>1000&&url.length<=4096);
    rejectLongRegex=true; // mimic Chrome RE2 compiled memory limit
    const tabId=672, senderLong=makeConfirm(tabId,url);
    const check=(await send({type:'list-status',url},senderLong)).result;
    assert.equal(check.kind,'none');
    assert.equal((await send({type:'confirm-visit',url},senderLong)).result.ok,true);
    const longGrants=[...session.values()].filter(r=>r.condition.tabIds.includes(tabId));
    assert.equal(longGrants.length,2);
    for(const r of longGrants){assert.equal(r.condition.isUrlFilterCaseSensitive,true);assert.deepEqual([...r.condition.tabIds],[tabId]);}
    for(const suffix of ['', '#', '#another'])assert.ok(longGrants.some(r=>matchesNetwork(r,url+suffix)));
    for(const bad of [url+'&extra=1',url.replace('https:','http:'),url.replace('sa=L','sa=l'),url.replace('www.google.com','www.google.com.evil.test')])assert.ok(!longGrants.some(r=>matchesNetwork(r,bad)));
    committed.emit({tabId,frameId:0,url});await pause();assert.equal([...session.values()].filter(r=>r.condition.tabIds.includes(tabId)).length,0);
    const rule={kind:'white',scope:'url',url,note:''};
    const prompt=makeConfirm(tabId,url);
    const saved=(await send({type:'list-edit',op:'save',expectedMatches:[],rule},prompt)).result;assert.equal(saved.ok,true);assert.equal(saved.kind,'white');
    assert.equal((await send({type:'confirm-visit',url,automatic:true},prompt)).result.ok,true);
    committed.emit({tabId,frameId:0,url});await pause();
    assert.equal(nativeDecision(url),'allow');assert.equal(nativeDecision(url+'#x'),'allow');assert.equal(nativeDecision(url+'&extra=1'),'redirect');
    // Black exact URL must still take precedence over a broad site whitelist.
    const rows=(await send({type:'list-all'},mgr)).result.rows;
    const site={kind:'white',scope:'site',url:new URL(url).origin,note:''};
    const blocked={...rule,kind:'black'};
    assert.equal((await send({type:'list-edit',op:'batch',expected:rows,rows:[site,blocked]},mgr)).result.ok,true);
    for(const suffix of ['', '#', '#x'])assert.equal(nativeDecision(url+suffix),'redirect');
    assert.equal(nativeDecision(url+'&extra=1'),'allow');
    const blackPrompt=makeConfirm(tabId,url);
    assert.equal((await send({type:'confirm-visit',url,automatic:true},blackPrompt)).result.ok,false);
    assert.equal((await send({type:'confirm-visit',url},blackPrompt)).result.ok,false);
    assert.equal((await send({type:'confirm-incognito',url},blackPrompt)).result.ok,false);
    // Literal wildcard syntax must not widen an exact rule, even on unsupported RE2.
    const wildcard='https://special.test/?q='+'x'.repeat(1700)+'*^|';
    const wildPrompt=makeConfirm(673,wildcard);
    assert.equal((await send({type:'confirm-visit',url:wildcard},wildPrompt)).result.ok,false);
    assert.equal((await send({type:'list-edit',op:'save',expectedMatches:[],rule:{...rule,url:wildcard}},wildPrompt)).result.ok,false);
    assert.equal(nativeDecision(wildcard),'redirect');
    // Restore exactly the previous stored policy before redirect tests.
    const current=(await send({type:'list-all'},mgr)).result.rows;
    assert.equal((await send({type:'list-edit',op:'batch',expected:current,rows:initial},mgr)).result.ok,true);
    rejectLongRegex=false;
    console.log('PASS: long exact URL (RE2 memory failure simulated), both fragment forms, temporary cleanup, automatic continuation, query/host/case boundaries, black priority, unsafe literal rejection.');
  }
  { // Required permission: observers already registered at startup.
  assert.ok(requestStarted.hasListener(vm.runInContext('chainRequest',ctx)));
  for(const e of [requestStarted,redirected]) {assert.equal(e.registrations.length,1);assert.equal(JSON.stringify(e.registrations[0]),JSON.stringify([{urls:['http://*/*','https://*/*'],types:['main_frame']}]),'observe main-frame URLs only, without headers or body options');}
  permissionAdded.emit({permissions:['webRequest']});
  assert.equal(requestStarted.registrations.length,1,'permission events cannot duplicate observers');
  assert.ok(redirected.hasListener(vm.runInContext('chainRedirect',ctx)));
  assert.equal(vm.runInContext('redirectListening',ctx),true);
  const A='https://www.facebook.com/checkpoint/1501092823525282/?next=https%3A%2F%2Fwww.facebook.com%2F';
  const B='https://www.facebook.com/login.php?next=%2F';
  const C='https://accounts.example.test/complete?opaque=PRIVATE_CHAIN_TOKEN&more='+'a'.repeat(2400);
  const D='https://independent.example.test/';
  const prefix='chrome-extension://test-extension/confirm.html#';
  const tab=777;
  const makeRule=url=>({kind:'white',scope:'url',url,note:''});
  const all=()=>send({type:'list-all'},mgr).then(x=>x.result.rows);
  const replace=async rows=>{const r=await send({type:'list-edit',op:'batch',expected:await all(),rows},mgr);assert.equal(r.result.ok,true);};
  const drain=async()=>{await vm.runInContext('chainQueue',ctx);await pause();await vm.runInContext('ruleQueue',ctx);};
  const eventReq=(url,requestId,id=tab)=>requestStarted.emit({url,requestId,tabId:id,frameId:0});
  const edge=(url,redirectUrl,requestId,id=tab)=>redirected.emit({url,redirectUrl,requestId,tabId:id,frameId:0,statusCode:302});
  const promptAt=async(url,doc)=>{tabs.set(tab,{id:tab,url:prefix+url,documentId:doc});committed.emit({tabId:tab,frameId:0,url:prefix+url,documentId:doc});await drain();return {id:'test-extension',tab:{id:tab},url:prefix+url,frameId:0,documentId:doc};};
  const status=async(sender,url)=>(await send({type:'list-status',url},sender)).result;
  await replace([makeRule(A)]);
  tabs.set(tab,{id:tab,url:A});
  eventReq(A,'r1');edge(A,B,'r1');eventReq(B,'r1');
  let bs=await promptAt(B,'b-doc');let info=await status(bs,B);
  assert.equal(info.chain.level,1);assert.equal(info.chain.hops.length,2);assert.match(info.chain.entry,/checkpoint/);assert.equal(info.chain.offer.existing,1);const token=info.chain.offer.token;
  assert.equal((await status({...bs,documentId:'wrong-doc'},B)).ok,false,'stale document must not read confirmation state');
  assert.equal((await send({type:'confirm-visit',url:B},{...bs,documentId:'wrong-doc'})).result.ok,false,'stale document cannot approve same URL');
  assert.equal((await send({type:'confirm-visit',url:B},{...bs,documentLifecycle:'cached'})).handled,false,'cached document cannot approve');
  tabs.get(tab).documentLifecycle='cached';assert.equal((await status(bs,B)).ok,false,'missing active context fails closed');delete tabs.get(tab).documentLifecycle;
  tabs.get(tab).documentId='b-reloaded';assert.equal((await status(bs,B)).ok,false,'reload at the same URL invalidates old authorization');tabs.get(tab).documentId='b-doc';
  assert.equal((await send({type:'list-edit',op:'save',rule:makeRule(B),expectedMatches:info.matches,chainToken:'wrong'},bs)).result.ok,false);
  let saved=(await send({type:'list-edit',op:'save',rule:makeRule(B),expectedMatches:info.matches,chainToken:token,url:B,continueVisit:true},bs)).result;
  assert.equal(saved.ok,true);let rs=await all();assert.equal(rs.length,2);assert.equal(rs.find(r=>r.url===A).group.level,0);assert.equal(rs.find(r=>r.url===B).group.level,1);assert.equal(rs[0].group.id,rs[1].group.id);
  assert.equal(saved.continuation,'dispatched');assert.equal(tabs.get(tab).url,B);
  eventReq(B,'r2');edge(B,C,'r2');eventReq(C,'r2');
  let cs=await promptAt(C,'c-doc');info=await status(cs,C);assert.equal(info.chain.level,2);assert.equal(info.chain.hops.length,3);assert.ok(!JSON.stringify(info.chain.hops).includes('PRIVATE_CHAIN_TOKEN'));assert.equal(info.chain.offer.token,token);assert.equal(info.chain.offer.level,2);committed.emit({tabId:tab,frameId:0,url:prefix+C,documentId:'c-doc'});await drain();assert.equal((await status(cs,C)).chain.level,2,'duplicate commit of current document must not erase verified chain');
  assert.ok(!JSON.stringify(await all()).includes('PRIVATE_CHAIN_TOKEN'),'unapproved URL never stored in lists');
  assert.ok(!JSON.stringify(local.get('leg_events')).includes('PRIVATE_CHAIN_TOKEN'),'sensitive query never logged');
  // A fresh navigation in the same tab, even to the same domain, cannot inherit the chain.
  eventReq(D,'r3');let ds=await promptAt(D,'d-doc');assert.equal((await status(ds,D)).chain.offer,undefined);
  eventReq(B,'r4');bs=await promptAt(B,'b-doc2');assert.equal((await status(bs,B)).chain.offer,undefined);
  // Previously saved independent rules auto-group only after an observed HTTP redirect; no DNR update.
  await replace([makeRule(A),makeRule(B),makeRule(D)]);const networkBefore=JSON.stringify([...installed.values()]);const grantsBefore=JSON.stringify([...session.values()]);
  eventReq(A,'r5');edge(A,B,'r5');eventReq(B,'r5');tabs.set(tab,{id:tab,url:B});committed.emit({tabId:tab,frameId:0,url:B,documentId:'end-doc'});await drain();
  rs=await all();assert.equal(rs[0].group.id,rs[1].group.id);assert.equal(rs[2].group,undefined);assert.equal(JSON.stringify([...installed.values()]),networkBefore);assert.equal(JSON.stringify([...session.values()]),grantsBefore);assert.ok(metadataWrites>0);
  // Detachment survives a repeat visit; blacklist remains stronger than the group.
  await replace([makeRule(A),{...makeRule(B),groupDetached:true},{...makeRule(D),kind:'black'}]);
  eventReq(A,'r6');edge(A,B,'r6');eventReq(B,'r6');bs=await promptAt(B,'detached-doc');info=await status(bs,B);assert.equal(info.chain.independentReason,'detached');assert.equal(info.chain.offer,undefined,'detached rule must not be offered for automatic regrouping');assert.equal((await send({type:'list-edit',op:'save',rule:makeRule(B),expectedMatches:info.matches,url:B,continueVisit:true},bs)).result.ok,true);assert.equal((await all()).find(r=>r.url===B).groupDetached,true);committed.emit({tabId:tab,frameId:0,url:B});await drain();assert.ok((await all()).every(r=>!r.group));
  eventReq(A,'r7');edge(A,D,'r7');eventReq(D,'r7');ds=await promptAt(D,'black-doc');info=await status(ds,D);assert.equal(info.kind,'black');assert.equal(info.chain.offer,undefined);assert.equal((await send({type:'confirm-visit',url:D},ds)).result.ok,false);
  // Simulate an ad-style chain using nested percent-encoded query values.
  // Optional local environment fixtures are not written to the source package.
  const ad=process.env.LEG_LONG_TEST_URL||'https://www.google.com/aclk?sa=L&adurl=http://muse.ai?campaign%3D123%26q%3D'+ 'x%2526'.repeat(250);
  const landing=process.env.LEG_LANDING_TEST_URL||'https://muse.ai/?campaign=123&extra_2=q%3Dtest%26x%3D&gclid=synthetic';
  await replace([]);
  let adSender=await promptAt(ad,'ad-entry');let adInfo=await status(adSender,ad);
  assert.equal(adInfo.kind,'none');
  let adSaved=(await send({type:'list-edit',op:'save',url:ad,rule:makeRule(ad),expectedMatches:adInfo.matches,continueVisit:true},adSender)).result;
  assert.equal(adSaved.continuation,'dispatched');assert.equal(tabs.get(tab).url,ad);
  eventReq(ad,'ad-r1');edge(ad,landing,'ad-r1');eventReq(landing,'ad-r1');
  let landingSender=await promptAt(landing,'ad-landing');let landingInfo=await status(landingSender,landing);
  assert.equal(landingInfo.kind,'none');assert.equal(landingInfo.chain.level,1);assert.ok(landingInfo.chain.offer);
  assert.equal((await all()).length,1,'landing is not auto-authorized');
  let landingSaved=(await send({type:'list-edit',op:'save',url:landing,rule:makeRule(landing),expectedMatches:landingInfo.matches,chainToken:landingInfo.chain.offer.token,continueVisit:true},landingSender)).result;
  assert.equal(landingSaved.continuation,'dispatched');assert.equal(tabs.get(tab).url,landing);
  const adRows=await all();assert.equal(adRows.length,2);assert.equal(adRows[0].group.id,adRows[1].group.id);
  assert.ok(!adRows.some(r=>r.url===landing+'&changed=1'));
  console.log('PASS: ad-style entry and landing, byte-preserved nested queries, separate one-click approval per observed hop, associated exact rules.');
  // Private navigation can show temporary redirect metadata, never normal or persistent host logs.
  const secretPrivate='https://private-audit-only.example.test/secret?token=PRIVATE_AUDIT';
  const privateId=778, privateUrl=prefix+secretPrivate;
  tabs.set(privateId,{id:privateId,url:privateUrl,incognito:true,documentId:'private-doc'});
  eventReq(A,'private-r',privateId);edge(A,secretPrivate,'private-r',privateId);eventReq(secretPrivate,'private-r',privateId);
  committed.emit({tabId:privateId,frameId:0,url:privateUrl,documentId:'private-doc'});await drain();
  assert.ok(!JSON.stringify(privateSession.get('leg_redirect_chains_v1')||[]).includes('PRIVATE_AUDIT'));
  const ps={id:'test-extension',tab:{id:privateId,incognito:true},url:privateUrl,frameId:0,documentId:'private-doc'};
  const privateInfo=await status(ps,secretPrivate);assert.equal(privateInfo.chain.level,1);assert.equal(privateInfo.chain.privateContext,true);assert.equal(privateInfo.chain.offer,undefined);assert.ok(!JSON.stringify(privateInfo.chain).includes('PRIVATE_AUDIT'));
  assert.ok(JSON.stringify(privateSession.get('leg_private_redirect_chains_v1')).includes('PRIVATE_AUDIT'));
  assert.equal((await status({...ps,documentId:'wrong-private-doc'},secretPrivate)).ok,false);
  const beforePrivate=JSON.stringify(await all());
  assert.equal((await send({type:'list-edit',op:'save',rule:makeRule(secretPrivate),expectedMatches:privateInfo.matches,chainToken:privateSession.get('leg_private_redirect_chains_v1')[0].id},ps)).result.ok,false);
  assert.equal(JSON.stringify(await all()),beforePrivate);
  await send({type:'confirm-seen',url:secretPrivate},ps);
  assert.equal((await send({type:'confirm-visit',url:secretPrivate},ps)).result.ok,true);
  await vm.runInContext('logQueue',ctx);
  assert.equal(vm.runInContext('recentVisits.has(778)',ctx),false,'private visits must not enter shared origin-hint cache');
  assert.ok(!JSON.stringify(local.get('leg_events')).includes('private-audit-only.example.test'));
  const privateNext='https://private-next.example.test/finish?token=SECOND_PRIVATE';eventReq(secretPrivate,'private-r2',privateId);edge(secretPrivate,privateNext,'private-r2',privateId);eventReq(privateNext,'private-r2',privateId);tabs.set(privateId,{id:privateId,url:prefix+privateNext,incognito:true,documentId:'private-next'});committed.emit({tabId:privateId,frameId:0,url:prefix+privateNext,documentId:'private-next'});await drain();
  const pn={...ps,url:prefix+privateNext,documentId:'private-next'};const nextInfo=await status(pn,privateNext);assert.equal(nextInfo.chain.level,2);assert.equal(nextInfo.chain.offer,undefined);assert.equal(JSON.stringify(await all()),beforePrivate);assert.ok(!JSON.stringify(local.get('leg_events')).includes('private-next.example.test'));
  tabs.delete(privateId);removed.emit(privateId);await drain();assert.equal(privateSession.has('leg_private_redirect_chains_v1'),false);
  assert.ok(!JSON.stringify(privateSession.get('leg_redirect_chains_v1')||[]).includes('SECOND_PRIVATE'));
  console.log('PASS: current document binding, cached sender rejection, private redirects and visits excluded from persistent host logs.');
  // New R13 behavior. Actual browser event fields are explicitly represented;
  // older display-only tests above deliberately omit GET/server_redirect proof.
  const trusted='https://muse.test/start?fixed=1';
  const same1='https://muse.test/next?rcs='+ 'A'.repeat(2800);
  const same2='https://muse.test/next?rcs='+ 'B'.repeat(3300);
  const external='https://facebook.test/aymh/redirect-cycle/?t=6&rcs='+ 'C'.repeat(2500);
  const external2='https://facebook.test/aymh/redirect-cycle/?t=6&rcs='+ 'D'.repeat(3300);
  const finish='https://facebook.test/finish?next=1';
  const req=(url,r,id=tab,method='GET')=>requestStarted.emit({url,requestId:r,tabId:id,frameId:0,method});
  const hop=(url,redirectUrl,r,id=tab,method='GET')=>redirected.emit({url,redirectUrl,requestId:r,tabId:id,frameId:0,statusCode:302,method});
  const verifiedPrompt=async(url,doc,id=tab,incognito=false,qualifiers=['server_redirect'])=>{
    tabs.set(id,{id,url:prefix+url,documentId:doc,incognito});committed.emit({tabId:id,frameId:0,url:prefix+url,documentId:doc,transitionQualifiers:qualifiers});await drain();
    return {id:'test-extension',tab:{id,incognito},url:prefix+url,frameId:0,documentId:doc};
  };
  const navigateChain=async(urls,r,doc,options={})=>{
    const id=options.id||tab;tabs.set(id,{id,url:urls[0],incognito:!!options.privateContext});req(urls[0],r,id,options.method);
    for(let i=1;i<urls.length;i++){hop(urls[i-1],urls[i],r,id,options.method);req(urls[i],r,id,options.method);}
    return verifiedPrompt(urls.at(-1),doc,id,!!options.privateContext,options.qualifiers);
  };
  const autoOpen=async(sender,url)=>(await send({type:'confirm-visit',url,automatic:true},sender)).result;
  await replace([makeRule(trusted)]);
  let ts=await navigateChain([trusted,same1],'trust-r1','trust-doc1');let ti=await status(ts,same1);
  assert.equal(ti.kind,'none');assert.equal(ti.chain.trusted,true);assert.equal(ti.chain.level,1);
  assert.equal((await autoOpen(ts,same1)).ok,true);assert.equal(tabs.get(tab).url,same1);assert.equal((await all()).length,1,'same-origin inherited hop never persists');
  for(const rule of session.values())if(rule.condition.tabIds?.includes(tab))assert.equal(JSON.stringify(rule.condition.requestMethods),'["get"]');
  // Resume after the confirmation page issued a distinct browser request ID.
  req(same1,'trust-r2');hop(same1,external,'trust-r2');req(external,'trust-r2');
  let es=await verifiedPrompt(external,'external-doc');let ei=await status(es,external);
  assert.equal(ei.chain.level,2);assert.equal(ei.chain.trusted,undefined);assert.ok(ei.chain.crossOffer,'first external site requires informed consent');
  assert.equal((await autoOpen(es,external)).ok,false);
  const crossMessage={type:'list-edit',op:'save',url:external,rule:makeRule(external),expectedMatches:ei.matches,chainToken:ei.chain.offer.token,trustToken:ei.chain.crossOffer.token,continueVisit:true};
  assert.equal((await send({...crossMessage,trustToken:'forged'},es)).result.ok,false);
  const crossSave=(await send(crossMessage,es)).result;assert.equal(crossSave.ok,true);assert.equal(crossSave.continuation,'dispatched');
  let crossRows=await all();assert.equal(crossRows.length,2);const crossRule=crossRows.find(r=>r.url===external);assert.match(crossRule.redirectTrust.entry,/^[a-f0-9]{64}$/);assert.equal(crossRule.redirectTrust.source,'https://muse.test/next');
  assert.ok(!JSON.stringify(crossRule.redirectTrust).includes('fixed=1'),'entry query not duplicated in contextual metadata');
  req(external,'trust-r3');hop(external,finish,'trust-r3');req(finish,'trust-r3');
  let fsender=await verifiedPrompt(finish,'finish-doc');assert.equal((await status(fsender,finish)).chain.trusted,true);assert.equal((await autoOpen(fsender,finish)).ok,true);
  req(finish,'trust-r4');tabs.set(tab,{id:tab,url:finish});committed.emit({tabId:tab,frameId:0,url:finish,documentId:'finish-web'});await drain();
  let summary=(await send({type:'list-all'},mgr)).result.recentChain;assert.equal(summary.complete,true);assert.equal(summary.hops.length,4);assert.equal(summary.hops[1].automatic,true);assert.equal(summary.hops[3].automatic,true);assert.ok(!JSON.stringify(summary).includes('rcs='));
  // Same observed crossing with changed dynamic values: no new rule or prompt.
  es=await navigateChain([trusted,same2,external2],'trust-r5','external-doc2');ei=await status(es,external2);assert.equal(ei.chain.trusted,true);assert.equal((await autoOpen(es,external2)).ok,true);assert.equal((await all()).length,2);
  // Direct visits, unfamiliar origins, paths, queries, sensitive values, ports, downgrade and POST do not inherit.
  req(external2,'direct-new');es=await verifiedPrompt(external2,'direct-doc',tab,false,[]);assert.equal((await status(es,external2)).chain.trusted,undefined);assert.equal((await autoOpen(es,external2)).ok,false);
  const rejected=[external2+'&new=1',external2.replace('t=6','t=7'),external2.replace('facebook.test','facebook.test.evil.test'),external2.replace('facebook.test/','facebook.test:444/'),external2.replace('/redirect-cycle/','/other/'),external2.replace('https:','http:'),external2.replace('rcs=','next='),external2.replace('rcs=','rcs=bad%2F')];
  for(const [i,url] of rejected.entries()){
    const x=await navigateChain([trusted,same2,url],'rejected-'+i,'reject-doc-'+i);assert.notEqual((await status(x,url)).chain.trusted,true);assert.equal((await autoOpen(x,url)).ok,false);
  }
  for(const [i,opt] of [{method:'POST'},{qualifiers:[]},{qualifiers:['client_redirect']}].entries()){
    const x=await navigateChain([trusted,same2],'method-'+i,'method-doc-'+i,opt);assert.notEqual((await status(x,same2)).chain.trusted,true);assert.equal((await autoOpen(x,same2)).ok,false);
  }
  let x=await navigateChain([trusted,same2],'stale-r','stale-doc');tabs.get(tab).documentId='reloaded-doc';committed.emit({tabId:tab,frameId:0,url:prefix+same2,documentId:'reloaded-doc',transitionType:'reload'});await drain();assert.equal((await autoOpen(x,same2)).ok,false);
  const fresh={...x,documentId:'reloaded-doc'};assert.notEqual((await status(fresh,same2)).chain.trusted,true);
  // Exact black overrides inherited and a later black on the source invalidates the whole chain.
  await replace([...crossRows,{...makeRule(same2),kind:'black'}]);x=await navigateChain([trusted,same2],'black-trust','black-trust-doc');assert.equal((await status(x,same2)).kind,'black');assert.equal((await autoOpen(x,same2)).ok,false);
  await replace(crossRows);x=await navigateChain([trusted,same2],'race-r','race-doc');assert.equal((await status(x,same2)).chain.trusted,true);await replace([...crossRows,{...makeRule(same2),kind:'black'}]);assert.equal((await autoOpen(x,same2)).ok,false);
  await replace(crossRows);x=await navigateChain([trusted,same2],'private-trust','private-trust-doc',{id:779,privateContext:true});assert.equal((await status(x,same2)).chain.trusted,true);const beforeSummary=JSON.stringify(privateSession.get('leg_recent_redirect_summary_v1'));assert.equal((await autoOpen(x,same2)).ok,true);assert.equal(JSON.stringify(privateSession.get('leg_recent_redirect_summary_v1')),beforeSummary);assert.equal((await all()).length,2);tabs.delete(779);removed.emit(779);await drain();
  // Display grouping remains independent from authorization, even after detachment.
  await replace(crossRows.map(r=>{const {group,...rest}=r;return {...rest,groupDetached:true};}));x=await navigateChain([trusted,same2,external2],'display-detach','display-detach-doc');assert.equal((await status(x,external2)).chain.trusted,true,'display-only detachment must preserve explicitly approved authorization');
  // Revoke crossing permission and remove/re-add the root. Revocation is not merely cosmetic.
  await replace(crossRows.map(r=>{const {redirectTrust,...rest}=r;return rest;}));x=await navigateChain([trusted,same2,external2],'revoked-r','revoked-doc');assert.notEqual((await status(x,external2)).chain.trusted,true);
  await replace(crossRows);await replace(crossRows.filter(r=>r.url!==trusted));assert.equal((await all())[0].redirectTrust,undefined);await replace([...(await all()),makeRule(trusted)]);x=await navigateChain([trusted,same2,external2],'root-restored','root-restored-doc');assert.notEqual((await status(x,external2)).chain.trusted,true);
  // Independent one-time entry, HTTP downgrade and repeated URL loops cannot confer trust.
  await replace([]);x=await navigateChain([trusted,same2],'untrusted','untrusted-doc');assert.notEqual((await status(x,same2)).chain.trusted,true);assert.equal((await autoOpen(x,same2)).ok,false);
  await replace([makeRule(trusted)]);x=await navigateChain([trusted,same2,trusted,same2],'loop-r','loop-doc');assert.notEqual((await status(x,same2)).chain.trusted,true);
  // A real DNR redirect into the exact confirm fragment can preserve proof
  // across its immediate script-triggered reload; a bare hash change cannot.
  await replace([makeRule(trusted)]);tabs.set(tab,{id:tab,url:trusted});req(trusted,'frag-r');hop(trusted,same2,'frag-r');req(same2,'frag-r');hop(same2,prefix+same2,'frag-r');
  tabs.set(tab,{id:tab,url:prefix+same2,documentId:'fragment-old'});fragmentUpdated.emit({tabId:tab,frameId:0,url:prefix+same2,documentId:'fragment-old'});await drain();
  tabs.get(tab).documentId='fragment-new';committed.emit({tabId:tab,frameId:0,url:prefix+same2,documentId:'fragment-new',transitionType:'reload'});await drain();
  x={id:'test-extension',tab:{id:tab},url:prefix+same2,frameId:0,documentId:'fragment-new'};assert.equal((await status(x,same2)).chain.trusted,true);assert.equal((await autoOpen(x,same2)).ok,true);
  tabs.set(tab,{id:tab,url:trusted});req(trusted,'bare-frag-r');hop(trusted,same2,'bare-frag-r');req(same2,'bare-frag-r');tabs.set(tab,{id:tab,url:prefix+same2,documentId:'bare-frag'});fragmentUpdated.emit({tabId:tab,frameId:0,url:prefix+same2,documentId:'bare-frag'});await drain();x={...x,documentId:'bare-frag'};assert.notEqual((await status(x,same2)).chain.trusted,true);
  // The absolute lifetime and automatic-hop budget are enforced without
  // relying on wall-clock sleeps or changing the existing display tests.
  const now=Date.now();const sample={phase:'waiting',autoEligible:true,autoDocument:'d',started:now-121000,urls:[trusted,same2]};ctx.sample=sample;ctx.sampleRows=[makeRule(trusted)];ctx.sampleTarget=same2;assert.equal((await vm.runInContext('chainTrustPlan(sample,sampleRows,sampleTarget,"d")',ctx)).allowed,false);
  ctx.sample={...sample,started:now,autoPassed:Array.from({length:16},(_,i)=>i)};assert.equal((await vm.runInContext('chainTrustPlan(sample,sampleRows,sampleTarget,"d")',ctx)).allowed,false);
  console.log('PASS: trusted HTTPS continuation, dynamic 2.8/3.3k URLs, contextual cross-site consent and replay, explicit GET-only tab grants, 8 negative URL variants, POST and uncertain events, stale documents, blacklist race, privacy, expiry, loops, revocation, sanitized summary.');
  // Defensive permission-loss simulation purges temporary metadata and stops observers.
  permissionRemoved.emit({permissions:['webRequest']});await drain();assert.equal(vm.runInContext('redirectListening',ctx),false);assert.equal(privateSession.has('leg_redirect_chains_v1'),false);assert.equal(privateSession.has('leg_private_redirect_chains_v1'),false);
  console.log('PASS: default redirect observer, Facebook fixture A→B→C across confirmation/reissued request IDs, document binding, wrong-token rejection, auto-group existing rules without DNR changes, independent visits, detach, blacklist and revocation.');
  }

})().catch(e=>{console.error(e);process.exitCode=1;});
