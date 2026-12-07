'use strict';
const $ = id => document.getElementById(id);
const buttons = [$('approve'),$('incognito'),$('cancel')];
const updateButtons = disabled => { for (const button of buttons) button.disabled = disabled; };
let target = '', linkBusy=false;
if (window.top !== window.self) {
  updateButtons(true);
  $('status').textContent = '无法在嵌入页面中确认。';
} else {
  const raw = location.hash.slice(1);
  const buildInfo=$('buildInfo');if(buildInfo)buildInfo.textContent='构建：'+LegUI.BUILD+'（界面）';
  try {
    const invalid=GuardPolicy.navigationError(raw);if(invalid)throw new Error(invalid);
    const parsed = new URL(raw);
    target = raw;
    $('domain').textContent = parsed.hostname;
    $('address').textContent = parsed.href;
    // List state is checked before enabling navigation.
    if (!document.getElementById('listQuick')) { $('approve').disabled=false; $('incognito').disabled=false; }
    chrome.runtime.sendMessage({type:'confirm-seen',url:target}).catch(()=>{});
  } catch (error) { $('domain').textContent='无法识别当前网址';$('address').textContent=raw.slice(0,MAX_URL_LENGTH);$('status').textContent=(raw?(GuardPolicy.navigationError(raw)||'网址无效'):'未收到目标网址')+' · LEG-URL · '+raw.length+' 字符。请核对构建编号，重新打开原链接。'; }
  LegUI.watchProfile(name=>{
    const el=$('profileName');
    el.textContent='当前浏览器：'+(name||'名称读取失败');el.title=el.textContent;el.hidden=false;
  });
}
$('cancel').addEventListener('click',async event=>{
  if(window.top!==window.self||!event?.isTrusted||linkBusy)return;
  updateButtons(true);
  try { await chrome.tabs.remove((await chrome.tabs.getCurrent()).id); }
  catch { location.replace('about:blank'); }
});
async function openLink(type, automatic=false) {
  if (window.top!==window.self||!target||location.hash.slice(1)!==target||linkBusy||(!automatic&&typeof quickReading!=='undefined'&&quickReading)||(!automatic&&typeof quickBusy!=='undefined'&&quickBusy)) return;
  linkBusy=true;updateButtons(true);
  $('status').textContent = type==='confirm-incognito'?'正在打开无痕窗口…':'正在打开…';
  try {
    const response = await LegUI.request({type,url:target,automatic:automatic===true});
    if (response?.ok !== true) throw new Error(response?.reason || '无法打开');
    $('status').textContent = '';
    // tabs.update/windows.create accepts a request, not proof of a loaded page.
    // If the confirmation document survives, restore an actionable UI.
    waitForNavigation();
  } catch (error) {
    const reason = String(error?.message || '打开失败');
    $('status').textContent = reason.slice(0,100);
    if($('networkDetails')&&type==='confirm-visit')$('networkDetails').open=true;
    linkBusy=false;
    if (typeof refreshQuick === 'function') { $('cancel').disabled=false; await refreshQuick(false); }
    else updateButtons(false);
  }
}
// A dispatched request is not proof of a completed web navigation.
function waitForNavigation(){
  linkBusy=true;updateButtons(true);
  window.setTimeout?.(async()=>{
    if(!linkBusy)return;
    linkBusy=false;$('status').textContent='已发送打开请求，但仍停留在确认页。请检测网络规则或重新打开。';
    $('cancel').disabled=false;
    if($('networkDetails'))$('networkDetails').open=true;
    if(typeof refreshQuick==='function')await refreshQuick(false);
    else updateButtons(false);
  },4000);
}
$('approve').addEventListener('click',e=>{if(e?.isTrusted===true&&!$('approve').disabled)return openLink('confirm-visit');});
$('incognito').addEventListener('click',e=>{if(e?.isTrusted===true&&!$('incognito').disabled)return openLink('confirm-incognito');});


// A different fragment can reuse the same extension document. Never display
// or approve a previous target after an address change.
window.addEventListener?.('hashchange',()=>{if(window.top===window.self){updateButtons(true);location.reload();}});

// Ask Chrome's own rule engine to evaluate hypothetical main-frame requests.
// This is read-only, user-triggered, and limited to the current confirmation.
// It is not a live network trace, and cannot inspect other extensions' rules.
const networkCheck=$('networkCheck'), networkResult=$('networkResult');
if(networkCheck&&networkResult&&window.top===window.self&&target){
  networkCheck.hidden=false;
  if($('networkDetails'))$('networkDetails').hidden=false;
  networkCheck.addEventListener('click',async e=>{
    if(!e.isTrusted||networkCheck.disabled||window.top!==window.self||location.hash.slice(1)!==target)return;
    networkCheck.disabled=true;networkResult.hidden=false;networkResult.textContent='正在检测本扩展实际安装的网络规则…';
    try {
      const dnr=chrome.declarativeNetRequest;
      if(typeof dnr?.testMatchOutcome!=='function')throw new Error('unavailable');
      const tab=await chrome.tabs.getCurrent();
      if(!Number.isInteger(tab?.id))throw new Error('no tab');
      const dynamic=await dnr.getDynamicRules(),session=await dnr.getSessionRules();
      const actionName={allow:'放行',redirect:'重定向（确认页）',block:'阻止',allowAllRequests:'整帧放行',upgradeScheme:'升级协议',modifyHeaders:'修改请求头'};
      const describe=async(url)=>{
        const r=await dnr.testMatchOutcome({url,type:'main_frame',method:'get',tabId:tab.id});
        if(!Array.isArray(r?.matchedRules))throw new Error('invalid response');
        if(!r.matchedRules.length)return '无匹配规则';
        return r.matchedRules.map(m=>{
          const isDynamic=m.rulesetId===(dnr.DYNAMIC_RULESET_ID||'_dynamic');
          const isSession=m.rulesetId===(dnr.SESSION_RULESET_ID||'_session');
          const rule=(isDynamic?dynamic:isSession?session:[]).find(x=>x.id===m.ruleId);
          const action=rule?.action?.type||(m.rulesetId==='failsafe'?'block':'');
          return (isDynamic?'动态':isSession?'临时':'静态')+' #'+m.ruleId+' '+(actionName[action]||'未知动作');
        }).join('；');
      };
      const without=new URL(target);without.hash='';
      const full=await describe(target),plain=await describe(without.href);
      if(location.hash.slice(1)!==target)return;
      networkResult.textContent='构建：'+LegUI.BUILD+'\n完整网址：'+full+'\n去掉 # 片段：'+plain+'\n仅检测本扩展的假设 GET 请求，不访问网站，不代表真实跳转结果。';
    }catch{
      if(location.hash.slice(1)===target)networkResult.textContent='此浏览器暂无法执行原生规则检测（仅支持解压安装的开发扩展）。请检查扩展是否已重新加载。';
    }finally{networkCheck.disabled=false;}
  });
}
