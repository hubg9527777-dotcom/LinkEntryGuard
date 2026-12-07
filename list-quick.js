'use strict';
// Loaded only in trusted extension UI. No list contents sent to web scripts.
const L = id => document.getElementById(id);
const inConfirm = location.pathname.endsWith('/confirm.html');
let quickUrl = '', quickDialog = false, quickBusy = false, quickMatches=[], quickSequence=0, quickReading=false, autoTried=false, noteDirty=false;
const retryList=L('retryList');
const redirectControls=inConfirm?L('redirectControls'):null;
let redirectOffer=null, redirectChain=null;
function renderRedirect(chain){
  if(!redirectControls)return;
  const verified=Number.isSafeInteger(chain?.level)&&chain.level>0&&!chain.uncertain;
  redirectOffer=verified&&!chain.privateContext?chain.offer||null:null;
  redirectControls.hidden=!chain;
  const history=L('redirectHistory'),steps=L('redirectSteps');
  if(history&&steps){
    history.hidden=!verified||!Array.isArray(chain.hops)||chain.hops.length!==chain.level+1;
    steps.replaceChildren();
    if(!history.hidden)for(const [i,url] of chain.hops.entries()){
      const step=document.createElement('li');step.textContent=`${i===0?'起始网址':`第 ${i} 层跳转`}${i===chain.level?'（当前）':''}：${url}`;steps.append(step);
    }
  }
  let text='';
  if(verified){
    text=`第 ${chain.level} 层跳转\n起始网址：${chain.entry||'暂时无法识别'}\n来源网址：${chain.source||'暂时无法识别'}`;
    if(chain.trusted)text+='\n来自已信任的入口，可自动继续。';
    else if(chain.crossOffer&&L('listScope').value==='url')text+='\n这是首次确认的外部页面。加入白名单后，同一入口经此来源跳转到此页面时，重复变化的长参数也可自动打开。';
    if(chain.privateContext)text+='\n无痕访问：仅在本次访问中显示，不自动整理到永久名单。';
    else if(redirectOffer){
      text+=`\n将加入分组：${redirectOffer.name}（分组第 ${redirectOffer.level} 层）`;
      if(L('listScope').value==='url')text+='\n加入白名单时，将自动归入此分组'+(redirectOffer.existing?`，同时整理 ${redirectOffer.existing} 条已有白名单`:'')+'。';
      else text+='\n仅保存单个网址时才会自动分组。';
    }else if(chain.group)text+=`\n所属分组：${chain.group.name}（${chain.group.level===0?'起始网址':`分组第 ${chain.group.level} 层`}）`;
    else if(chain.independentReason==='detached')text+='\n此网址已设为独立名单，不会自动分组。';
    else if(chain.independentReason==='blocked')text+='\n黑名单优先阻止，不会自动分组。';
    else text+='\n分组或名单存在冲突，暂不自动分组。可在名单管理中整理。';
  }else if(chain?.unavailable)text='暂时无法读取跳转信息，黑白名单仍按原规则检查。';
  else if(chain?.uncertain)text='检测到跳转，但暂时无法识别来源，按独立网址处理。';
  else if(chain?.enabled===false)text='暂时无法识别跳转。请在浏览器扩展管理中检查权限，黑白名单仍按原规则检查。';
  else if(chain)text='未识别到连续跳转，按独立网址处理。';
  L('redirectHint').textContent=text;
}
const listNames = {none:'此网址需要确认',white:'此网址已允许自动打开',black:'此网址已被禁止访问'};
function safeQuickUrl(raw) {
  return GuardPolicy.navigationError(raw)?'':raw;
}
async function getQuickUrl() {
  if(inConfirm) return safeQuickUrl(location.hash.slice(1));
  const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
  let url=tab?.url||'';
  const prefix=chrome.runtime.getURL('confirm.html')+'#';
  if(url.startsWith(prefix)) url=url.slice(prefix.length);
  return safeQuickUrl(url);
}
function fillScope() {
  const scopeSummary=L('scopeSummary');if(scopeSummary)scopeSummary.textContent=L('listScope').value==='site'?'允许范围：整个网站（范围较大）':'允许范围：当前网址（可调整）';
  noteDirty=false;
  const rule=quickMatches.find(r=>r.scope===L('listScope').value);
  L('listNote').value=rule?.note||'';
  L('addWhite').textContent=inConfirm?'加入白名单并继续':rule?.kind==='white'?'更新白名单':'加入白名单';
  if(inConfirm)renderRedirect(redirectChain);
  L('addBlack').textContent=rule?.kind==='black'?'保存黑名单':rule?'转为黑名单':'加入黑名单';
  L('addWhite').title='允许在当前浏览器自动打开';L('addBlack').title='禁止在当前浏览器访问，黑名单优先';
}
L('listScope').addEventListener('change',fillScope);
L('listNote').addEventListener('input',()=>{noteDirty=true;});
function renderQuick(result) {
  const hint=inConfirm?L('navigationHint'):null;
  if(hint){const text=result.kind==='white'||(result.chain?.level&&!result.chain.uncertain)?'':result.recentVisit==='same-origin'?'虽是同一网站，但未确认是同一次跳转，请确认这个网址。':result.recentVisit==='cross-origin'?'这是另一个网站，请确认后打开。':'';hint.textContent=text;hint.hidden=!text;}
  quickMatches=result.matches||[];
  redirectChain=result.chain;
  renderRedirect(redirectChain);
  const draft=noteDirty?L('listNote').value:null;
  fillScope();
  if(draft!==null){L('listNote').value=draft;noteDirty=true;}
  const state=L('listState');state.textContent=result.kind==='none'&&result.chain?.trusted?'已识别可信跳转':listNames[result.kind]||'名单异常';state.dataset.kind=result.kind;
  const box=L('listMatches');box.replaceChildren();
  for(const rule of result.matches||[]) {
    const row=document.createElement('div');row.className='matchRow';
    const name=document.createElement('span');name.textContent=(rule.kind==='black'?'黑名单':'白名单')+' · '+(({site:'整个网站',path:'指定目录',url:'当前网址'})[rule.scope])+(rule.note?' · '+rule.note:'')+(rule.group?' · '+rule.group.name+' / '+(rule.group.level===0?'入口':'第 '+rule.group.level+' 层'):'');
    const remove=document.createElement('button');remove.type='button';remove.className='textButton';remove.textContent='移除';remove.title='移除当前浏览器的此条规则；其他匹配规则仍然有效';
    remove.addEventListener('click',event=>{if(event.isTrusted)editQuick({op:'delete',key:rule.scope+'|'+rule.url});});
    row.append(name,remove);box.append(row);
  }
  L('listControls').hidden=false;
  if(retryList)retryList.hidden=true;
  if(inConfirm){const block=result.kind==='black'||!quickUrl;L('approve').disabled=block;L('incognito').disabled=block;L('cancel').disabled=false;}
}
function quickFailure(e,label='名单读取失败'){
  redirectOffer=null;redirectChain=null;if(redirectControls)redirectControls.hidden=true;
  const hint=inConfirm?L('navigationHint'):null;if(hint){hint.hidden=true;hint.textContent='';}
  L('listState').textContent=label;L('listState').dataset.kind='error';
  L('listFeedback').textContent=(e?.message||'请重试')+(e?.code?' · '+e.code:'');
  L('listControls').hidden=true;L('listMatches').replaceChildren();
  if(retryList)retryList.hidden=false;
  if(inConfirm){L('approve').disabled=true;L('incognito').disabled=true;L('cancel').disabled=false;}
  else {const badge=L('guardState');if(badge){badge.textContent='异常';badge.classList.add('unavailable');}}
}
async function refreshQuick(auto,force=false) {
  if(quickDialog||quickBusy||quickReading||(inConfirm&&typeof linkBusy!=='undefined'&&linkBusy))return;
  const seq=++quickSequence;quickReading=true;
  if(retryList)retryList.disabled=true;
  L('addWhite').disabled=true;L('addBlack').disabled=true;
  if(inConfirm){L('approve').disabled=true;L('incognito').disabled=true;}
  try {
    const nextUrl=await getQuickUrl();
    if(nextUrl!==quickUrl)noteDirty=false;
    quickUrl=nextUrl;
    if(!quickUrl){quickMatches=[];redirectChain=null;renderRedirect(null);L('listFeedback').textContent='';L('listState').dataset.kind='none';L('listState').textContent=inConfirm?'当前网址无法处理':'此页面不能加入名单';L('listControls').hidden=true;L('listMatches').replaceChildren();if(retryList)retryList.hidden=true;return;}
    const result=await LegUI.request({type:'list-status',url:quickUrl},{read:true});
    if(seq!==quickSequence)return;
    if(!['none','black','white'].includes(result.kind)||!Array.isArray(result.matches))throw new Error('名单响应异常');
    if(inConfirm&&L('buildInfo'))L('buildInfo').textContent='构建：'+LegUI.BUILD+'（后台已核对）';
    L('listFeedback').textContent='';renderQuick(result);
    if(inConfirm&&auto&&!autoTried&&(result.kind==='white'||(result.kind==='none'&&result.chain?.trusted===true))){
      autoTried=true;quickReading=false;await openLink('confirm-visit',true);
    }
  }catch(e){if(seq===quickSequence)quickFailure(e);}
  finally{if(seq===quickSequence){quickReading=false;const opening=inConfirm&&typeof linkBusy!=='undefined'&&linkBusy;L('addWhite').disabled=opening;L('addBlack').disabled=opening;if(retryList)retryList.disabled=false;}}
  if(!inConfirm&&typeof render==='function'){await render();if(force&&typeof loadUi==='function'&&typeof loaded!=='undefined'&&!loaded)await loadUi();}
}
if(retryList)retryList.addEventListener('click',e=>{if(e.isTrusted)refreshQuick(false,true);});
async function editQuick(message) {
  if((inConfirm&&window.top!==window.self)||quickBusy||quickReading||!quickUrl||(inConfirm&&typeof linkBusy!=='undefined'&&linkBusy))return;
  quickBusy=true;L('addWhite').disabled=true;L('addBlack').disabled=true;
  if(inConfirm){L('approve').disabled=true;L('incognito').disabled=true;}
  try {
    const continuing=inConfirm&&message.op==='save'&&message.rule?.kind==='white';
    if(continuing){autoTried=true;L('listFeedback').textContent='正在保存白名单并继续访问…';L('cancel').disabled=true;if(L('status'))L('status').textContent='';}
    const r=await LegUI.request({type:'list-edit',url:quickUrl,expectedMatches:quickMatches,...message,...(continuing?{continueVisit:true}:{})});
    if(!r?.ok)throw new Error(r?.reason||'保存失败');
    if(inConfirm&&location.hash.slice(1)!==quickUrl)return;
    noteDirty=false;renderQuick(r);L('listFeedback').textContent='名单已保存';
    fillScope();
    if(continuing){
      if(r.continuation==='dispatched'){
        L('listFeedback').textContent='白名单已保存，正在继续访问…';
        if(typeof waitForNavigation==='function')waitForNavigation();
      }else if(r.continuation==='blocked'||r.continuation==='failed'){
        const reason=r.continuationReason||'未继续访问，请重试';
        L('listFeedback').textContent=reason.startsWith('白名单已保存')?reason:'白名单已保存；'+reason;
        if(L('networkDetails')&&r.continuation==='failed')L('networkDetails').open=true;
      }else{
        L('listFeedback').textContent='白名单已保存，后台未确认继续访问；请重新加载扩展后重试。';
      }
    }
  }catch(e){quickFailure(e,'名单修改未确认');}
  finally{quickBusy=false;const opening=inConfirm&&typeof linkBusy!=='undefined'&&linkBusy;L('addWhite').disabled=opening;L('addBlack').disabled=opening;}
}
for(const [id,kind] of [['addWhite','white'],['addBlack','black']])L(id).addEventListener('click',e=>{
  if(!e.isTrusted||quickBusy||quickReading||!quickUrl||(inConfirm&&typeof linkBusy!=='undefined'&&linkBusy))return;
  const scope=L('listScope').value;
  // Native dialogs can synchronously fire focus. Don't let that refresh
  // disable the operation before the user has answered.
  quickDialog=true;
  try {
    if(kind==='white'&&scope==='site'&&!quickMatches.some(r=>r.scope===scope&&r.kind==='white')&&!window.confirm('允许这个网站的所有页面自动打开？\n仅限相同协议（http 或 https）、域名和端口。黑名单仍优先阻止。'))return;
    const related=redirectOffer&&kind==='white'&&scope==='url';
    return editQuick({op:'save',...(related?{chainToken:redirectOffer.token}:{}),...(inConfirm&&kind==='white'&&scope==='url'&&redirectChain?.crossOffer?{trustToken:redirectChain.crossOffer.token}:{}),rule:{kind,scope,url:quickUrl,note:L('listNote').value}});
  } finally {quickDialog=false;}
});
L('manageLists').addEventListener('click',e=>{if(e.isTrusted&&(!inConfirm||window.top===window.self))chrome.tabs.create({url:chrome.runtime.getURL('lists.html')}).catch(()=>{L('listFeedback').textContent='无法打开名单管理';});});
if(!inConfirm||window.top===window.self)refreshQuick(true);
if(inConfirm)window.addEventListener('focus',()=>{if(!quickDialog&&!quickBusy&&!quickReading&&!L('cancel').disabled&&document.activeElement!==L('listNote')&&document.activeElement!==L('listScope'))refreshQuick(false);});
