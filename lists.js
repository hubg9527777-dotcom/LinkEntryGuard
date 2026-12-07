'use strict';
const $=id=>document.getElementById(id);
const key=r=>ListPolicy.key(r);
const scopeName=s=>({url:'仅此网址',path:'指定目录',site:'整个网站'})[s];
let editSnapshot=null, importSequence=0, testSequence=0, testing=false;
let recentChain=null;
let rows=[],filter='all',oldKey='',busy=false,reading=false,ready=false,backupAt=null,preview=null;
const selected=new Set(), expandedGroups=new Set(), searchCollapsedGroups=new Set();
// Expansion is view-only: new groups and newly opened pages start collapsed.
const searching=()=>$('search').value.trim().length>0;
const isExpanded=id=>searching()?!searchCollapsedGroups.has(id):expandedGroups.has(id);
const visibleGroupIds=()=>[...new Set(shownRows().filter(r=>r.group).map(r=>r.group.id))];
const groupViews=new Map();
function setExpanded(id,open){const set=searching()?searchCollapsedGroups:expandedGroups;if(open!==searching())set.add(id);else set.delete(id);}
function refreshGroupControls(){
  const ids=visibleGroupIds(), allOpen=ids.length>0&&ids.every(isExpanded), toggle=$('toggleGroups');
  toggle.hidden=!ids.length;toggle.disabled=!ready||busy||reading||!ids.length;
  toggle.textContent=allOpen?'全部折叠':'全部展开';
  $('groupSummary').textContent=ids.length?`${ids.length} 个分组`+(searching()?' · 搜索结果':''):'';
  for(const [id,view] of groupViews){const count=view.members.filter(r=>selected.has(key(r))).length;view.selection.textContent=count?` · 已选 ${count} 条`:'';}
}
$('toggleGroups').addEventListener('click',e=>{if(!e.isTrusted||!ready||busy||reading)return;const ids=visibleGroupIds();const open=!ids.every(isExpanded);for(const id of ids)setExpanded(id,open);render();$('toggleGroups').focus();});
function groupButton(label,fn){const b=document.createElement('button');b.type='button';b.textContent=label;b.addEventListener('click',e=>{if(e.isTrusted&&ready&&!busy&&!reading)fn();});return b;}
function detach(r){const {group,...rest}=r;return group?{...rest,groupDetached:true}:rest;}
function groupName(raw){return typeof raw==='string'?raw.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,80):'';}
function mergeSelected(){
  const ordered=[...selected].map(k=>rows.find(r=>key(r)===k)).filter(Boolean);
  if(ordered.length<2||ordered.some(r=>r.scope!=='url'))return;
  const name=groupName(window.prompt('分组名称（按勾选顺序编号，第一条为入口；仅人工关联，不改变访问权限）',ordered[0].group?.name||new URL(ordered[0].url).hostname));if(!name)return;
  if(!window.confirm('按以下顺序建立人工分组？\n'+ordered.map((r,i)=>`${i===0?'入口':'第 '+i+' 层'}：${r.url}`).join('\n')))return;
  const id=crypto.randomUUID(),levels=new Map(ordered.map((r,i)=>[key(r),i]));
  batch(rows.map(r=>levels.has(key(r))?{...r,groupDetached:undefined,group:{id,name,level:levels.get(key(r)),method:'manual'}}:r),rows,'已建立人工关联分组');
}
$('mergeGroups')?.addEventListener('click',e=>{if(e.isTrusted&&ready&&!busy&&!reading)mergeSelected();});
$('detachGroups')?.addEventListener('click',e=>{if(e.isTrusted&&ready&&!busy&&!reading&&selected.size)batch(rows.map(r=>selected.has(key(r))?detach(r):r),rows,'已解除所选网址的关联');});
const retry=$('retryList');
let currentProfileName='名称读取中…';
const refreshProfile=LegUI.watchProfile(name=>{
  const next=name||'名称读取失败';
  if(next!==currentProfileName){currentProfileName=next;invalidateTest();controls();}
  for(const id of ['profileIdentity','previewProfile']){const el=$(id);el.textContent=currentProfileName;el.title=currentProfileName;}
});
function actionStatus(text,error=false){const el=$('listActionStatus');el.textContent=text;el.hidden=!text;el.dataset.error=String(error);}
function broadWhite(rule){return rule.kind==='white'&&rule.scope!=='url';}
function confirmBroader(rule){return window.confirm('将此范围加入当前浏览器白名单，访问将自动放行（黑名单优先）：\n'+rule.url+'\n确认范围正确？');}
const message=e=>(e?.message||'操作失败')+(e?.code?' · '+e.code:'');
function shownRows(){const search=$('search').value.trim().toLocaleLowerCase();return rows.filter(r=>(filter==='all'||r.kind===filter)&&`${r.url} ${r.note} ${r.group?.name||''}`.toLocaleLowerCase().includes(search));}
function updateEditorCancel(){
  $('cancelEdit').hidden=!oldKey&&!$('url').value&&!$('note').value&&$('kind').value!=='black'&&!['path','site'].includes($('scope').value);
}
function controls(){const enabled=ready&&!busy&&!reading;
  updateEditorCancel();
  for(const el of $('editor').querySelectorAll('input,select,button[type=submit]'))el.disabled=!enabled;
  for(const id of ['exportList','importList','batchAdd','testRule','selectAll','cancelEdit'])$(id).disabled=!enabled;
  for(const el of $('rows').querySelectorAll('button,input[type=checkbox]'))el.disabled=!enabled;
  $('testRule').disabled=!enabled||testing;
  $('restoreList').disabled=!enabled||!backupAt;
  $('restoreList').hidden=!backupAt;
  for(const id of ['toWhite','toBlack','deleteSelected'])$(id).disabled=!enabled||!selected.size;
  if($('mergeGroups'))$('mergeGroups').disabled=!enabled||selected.size<2||rows.some(r=>selected.has(key(r))&&r.scope!=='url');
  if($('detachGroups'))$('detachGroups').disabled=!enabled||!rows.some(r=>selected.has(key(r))&&r.group);
  $('applyPreview').disabled=!enabled||!preview||!preview.added;
  const picked=rows.filter(r=>selected.has(key(r)));
  $('selection').textContent=`已选 ${selected.size} 条`;
  $('selection').hidden=!selected.size;
  $('toWhite').hidden=!picked.some(r=>r.kind==='black');
  $('toBlack').hidden=!picked.some(r=>r.kind==='white');
  $('deleteSelected').hidden=!picked.length;
  $('mergeGroups').hidden=picked.length<2||picked.some(r=>r.scope!=='url');
  $('detachGroups').hidden=!picked.some(r=>r.group);
  const shown=shownRows();$('selectAll').checked=shown.length>0&&shown.every(r=>selected.has(key(r)));$('selectAll').indeterminate=shown.some(r=>selected.has(key(r)))&&!$('selectAll').checked;
  $('selectAll').disabled=!enabled||!shown.length;
  refreshGroupControls();
  $('backupInfo').textContent=backupAt?'上次修改前的本地备份可恢复':'暂无修改备份';retry.hidden=false;retry.textContent=ready?'刷新':'重试';retry.disabled=busy||reading;
}
function renderRecentChain(){
  const panel=$('recentRedirect'),steps=$('recentRedirectSteps'),state=$('recentRedirectState');if(!panel||!steps||!state)return;
  steps.replaceChildren();panel.hidden=!recentChain||!Array.isArray(recentChain.hops)||recentChain.at<=Date.now()-5*60*1000;
  if(panel.hidden)return;state.textContent=recentChain.complete?'已到达网页':'最近一次识别的跳转（可能尚未完成）';
  recentChain.hops.forEach((hop,i)=>{const el=document.createElement('li');el.textContent=(i?'第 '+i+' 层跳转':'起始网址')+'：'+hop.url+(hop.automatic?'（关联自动放行）':'');steps.append(el);});
}
function render(){
  renderRecentChain();
  const keys=new Set(rows.map(key));for(const k of selected)if(!keys.has(k))selected.delete(k);
  $('total').textContent=`白名单 ${rows.filter(r=>r.kind==='white').length} · 黑名单 ${rows.filter(r=>r.kind==='black').length}`;
  $('rows').replaceChildren();groupViews.clear();const shown=shownRows();
  const liveGroups=new Set(rows.filter(r=>r.group).map(r=>r.group.id));for(const set of [expandedGroups,searchCollapsedGroups])for(const id of set)if(!liveGroups.has(id))set.delete(id);
  if(!shown.length){const p=document.createElement('p');p.className='muted';p.textContent='没有匹配的记录';$('rows').append(p);}
  const grouped=new Map();for(const r of shown)if(r.group){if(!grouped.has(r.group.id))grouped.set(r.group.id,[]);grouped.get(r.group.id).push(r);}
  const entries=[];const emitted=new Set();for(const r of shown){if(!r.group)entries.push(r);else if(!emitted.has(r.group.id)){emitted.add(r.group.id);entries.push(...grouped.get(r.group.id).sort((a,b)=>a.group.level-b.group.level));}}
  for(const r of entries){
    let target=$('rows');
    if(r.group){
      const g=r.group;
      if(!groupViews.has(g.id)){
        const all=rows.filter(x=>x.group?.id===g.id),members=grouped.get(g.id),open=isExpanded(g.id);
        const section=document.createElement('section');section.className='ruleGroup';
        const header=document.createElement('div');header.className='groupHeader';
        const heading=document.createElement('h3');heading.className='groupHeading';
        const title=groupButton('',()=>{setExpanded(g.id,!isExpanded(g.id));render();groupViews.get(g.id)?.title.focus();});title.className='groupTitle';
        const panelId='group-panel-'+groupViews.size;title.id=panelId+'-title';title.setAttribute('aria-expanded',String(open));title.setAttribute('aria-controls',panelId);
        const arrow=document.createElement('span');arrow.className='groupArrow';arrow.setAttribute('aria-hidden','true');
        const text=document.createElement('span');text.className='groupText';
        const name=document.createElement('span');name.className='groupName';name.textContent=g.name;name.title=g.name;
        const meta=document.createElement('span');meta.className='groupMeta';
        const total=document.createElement('span');total.textContent=`${all.length} 条网址`;
        const white=document.createElement('span');white.className='groupWhite';white.textContent=`白名单 ${all.filter(x=>x.kind==='white').length}`;
        const black=document.createElement('span');black.className='groupBlack';black.textContent=`黑名单 ${all.filter(x=>x.kind==='black').length}`;
        const selection=document.createElement('span');selection.className='groupSelection';
        meta.append(total,white,black);if(members.length!==all.length){const match=document.createElement('span');match.textContent=`当前显示 ${members.length} 条`;meta.append(match);}meta.append(selection);
        text.append(name,meta);title.append(arrow,text);heading.append(title);header.append(heading);
        const panel=document.createElement('div');panel.className='groupPanel';panel.id=panelId;panel.hidden=!open;
        const actions=document.createElement('div');actions.className='groupActions';
        const rename=groupButton('重命名',()=>{const name=groupName(window.prompt('新的分组名称',g.name));if(name)batch(rows.map(x=>x.group?.id===g.id?{...x,group:{...x.group,name}}:x),rows,'已重命名分组');});
        const ungroup=groupButton('解散分组',()=>{if(window.confirm('仅解除关联，保留全部黑白名单规则？'))batch(rows.map(x=>x.group?.id===g.id?detach(x):x),rows,'已解除整组关联');});
        const remove=groupButton('移除整组名单',()=>{if(window.confirm(`移除此组全部 ${all.length} 条名单规则？原访问权限将随规则移除。`))batch(rows.filter(x=>x.group?.id!==g.id),rows,'已移除整组规则');});
        actions.append(rename,ungroup,remove);panel.append(actions);section.append(header,panel);$('rows').append(section);
        groupViews.set(g.id,{panel,title,selection,members});
      }
      if(!isExpanded(g.id))continue;
      target=groupViews.get(g.id).panel;
    }
    const row=document.createElement('article');row.className='ruleRow';
    const info=document.createElement('div');info.className='ruleInfo';const tag=document.createElement('strong');tag.className='ruleTag';tag.dataset.kind=r.kind;tag.textContent=(r.kind==='white'?'白名单':'黑名单')+' · '+scopeName(r.scope)+(r.group?' · '+(r.group.level===0?'入口网址':'第 '+r.group.level+' 层跳转')+(r.group.method==='manual'?'（手动分组）':''):' · 独立网址');
    const urlWrap=document.createElement('div');urlWrap.className='ruleUrlWrap';
    const url=document.createElement('div');url.className='ruleUrl';url.textContent=r.url;url.tabIndex=0;
    const full=document.createElement('div');full.className='ruleUrlFull';full.textContent=r.url;full.setAttribute('aria-hidden','true');
    // Measure truncation at interaction time, after layout; never interpret URL as HTML.
    const checkOverflow=()=>{urlWrap.dataset.clipped=String(url.scrollWidth>url.clientWidth);};
    urlWrap.addEventListener('mouseenter',checkOverflow);url.addEventListener('focus',checkOverflow);
    urlWrap.append(url,full);const note=document.createElement('small');note.className='ruleNote';note.textContent=r.note||'无备注';note.title=r.note||'无备注';info.append(tag,urlWrap,note);if(r.redirectTrust){const trust=document.createElement('small');trust.className='ruleNote';trust.textContent='关联放行：仅从指定可信入口经 '+r.redirectTrust.source+' 跳转时生效';trust.title=trust.textContent;info.append(trust);}
    const check=document.createElement('input');check.type='checkbox';check.className='ruleCheck';check.setAttribute('aria-label','选择 '+r.url);check.checked=selected.has(key(r));check.disabled=!ready||busy||reading;check.addEventListener('change',e=>{if(!e.isTrusted||!ready||busy||reading)return;if(check.checked)selected.add(key(r));else selected.delete(key(r));controls();});
    const actions=document.createElement('div');actions.className='rowActions';
    for(const [text,fn] of [['编辑',()=>{oldKey=key(r);editSnapshot=JSON.stringify(r);$('url').value=r.url;$('kind').value=r.kind;$('scope').value=r.scope;$('note').value=r.note;$('editorTitle').textContent='编辑名单';$('cancelEdit').textContent='取消编辑';updateEditorCancel();$('url').focus();}],[r.kind==='white'?'转为黑名单':'转为白名单',()=>{const kind=r.kind==='white'?'black':'white';if(broadWhite({...r,kind})&&!confirmBroader(r))return;batch(ListTools.selected(rows,[key(r)],kind),rows,kind==='white'?'已转为白名单':'已转为黑名单');}],['移除',()=>{batch(ListTools.selected(rows,[key(r)],'delete'),rows,'已移除规则');}]]){const b=document.createElement('button');b.type='button';b.textContent=text;b.disabled=!ready||busy||reading;b.addEventListener('click',e=>{if(e.isTrusted&&ready&&!busy&&!reading)fn();});actions.append(b);}
    if(r.redirectTrust)actions.append(groupButton('取消关联放行',()=>{const {redirectTrust,...rest}=r;batch(rows.map(x=>key(x)===key(r)?rest:x),rows,'已取消关联放行，保留当前网址白名单');}));
    row.append(check,info,actions);target.append(row);
  }controls();
}
function reset(){oldKey='';editSnapshot=null;$('url').value='';$('kind').value='white';$('scope').value='url';$('note').value='';$('editorTitle').textContent='添加名单';$('cancelEdit').textContent='清空表单';$('feedback').textContent='';updateEditorCancel();}
function closePreview(){importSequence++;preview=null;$('preview').hidden=true;$('previewRows').replaceChildren();controls();}
function invalidateTest(){testSequence++;testing=false;$('testResult').textContent='';$('testResult').dataset.kind='';}
async function load(){if(busy||reading)return;invalidateTest();reading=true;ready=false;controls();try{const r=await LegUI.request({type:'list-all'},{read:true});rows=ListTools.validate(r.rows);backupAt=r.backupAt;recentChain=r.recentChain||null;ready=true;$('feedback').textContent='';actionStatus('');}catch(e){$('feedback').textContent=message(e);actionStatus(message(e),true);rows=[];recentChain=null;selected.clear();closePreview();}finally{reading=false;render();}}
async function mutate(msg,success='已保存规则',resetEditor=false){if(busy||reading||!ready)return false;invalidateTest();busy=true;controls();try{const r=await LegUI.request({type:'list-edit',...msg});rows=ListTools.validate(r.rows);backupAt=r.backupAt;recentChain=r.recentChain||null;selected.clear();closePreview();if(resetEditor){reset();$('feedback').textContent=success;}actionStatus(success);return true;}catch(e){$('feedback').textContent=message(e);actionStatus(message(e),true);ready=false;closePreview();return false;}finally{busy=false;render();}}
const batch=(next,expected=rows,success='已保存规则',resetEditor=false)=>mutate({op:'batch',rows:next,expected},success,resetEditor);
$('editor').addEventListener('submit',e=>{e.preventDefault();if(!e.isTrusted||busy||reading||!ready)return;try{if(oldKey&&JSON.stringify(rows.find(r=>key(r)===oldKey))!==editSnapshot)throw new Error('规则已变化，请重新选择编辑');const rule=ListPolicy.normalize({url:ListTools.userUrl($('url').value),kind:$('kind').value,scope:$('scope').value,note:$('note').value});const editing=rows.find(r=>key(r)===oldKey);if(editing?.group&&key(rule)===oldKey)rule.group=editing.group;$('url').value=rule.url;const previous=rows.find(r=>key(r)===key(rule));if(previous?.group)rule.group=previous.group;if(previous?.groupDetached)rule.groupDetached=true;if(previous?.redirectTrust&&rule.kind==='white'&&key(rule)===oldKey)rule.redirectTrust=previous.redirectTrust;const collision=previous&&key(previous)!==oldKey;if(collision&&!window.confirm('当前浏览器已存在同范围规则，确定覆盖？'))return;if(broadWhite(rule)&&previous?.kind!=='white'&&!confirmBroader(rule))return;let next=rows.filter(r=>key(r)!==oldKey&&key(r)!==key(rule));next.push(rule);batch(ListTools.validate(next),rows,oldKey?'已更新规则':'已添加规则',true);}catch(e){$('feedback').textContent=message(e);}});
for(const id of ['url','note','kind','scope'])for(const event of ['input','change'])$(id).addEventListener(event,updateEditorCancel);
$('cancelEdit').addEventListener('click',reset);$('search').addEventListener('input',()=>{selected.clear();searchCollapsedGroups.clear();render();});
for(const button of document.querySelectorAll('[data-filter]'))button.addEventListener('click',()=>{filter=button.dataset.filter;selected.clear();for(const b of document.querySelectorAll('[data-filter]'))b.setAttribute('aria-pressed',String(b===button));render();});
retry.addEventListener('click',e=>{if(e.isTrusted&&!busy&&!reading){closePreview();refreshProfile();load();}});
$('selectAll').addEventListener('change',e=>{if(!e.isTrusted||!ready||busy||reading)return;for(const r of shownRows())if(e.target.checked)selected.add(key(r));else selected.delete(key(r));render();});
for(const [id,op] of [['toWhite','white'],['toBlack','black'],['deleteSelected','delete']])$(id).addEventListener('click',e=>{if(!e.isTrusted||!ready||busy||reading||!selected.size)return;const affected=rows.filter(r=>selected.has(key(r)));const widened=op==='white'&&affected.some(r=>r.kind!=='white'&&r.scope!=='url');if((selected.size>1||widened)&&!window.confirm(`确认${op==='delete'?'移除':op==='white'?'转为白名单：':'转为黑名单：'}所选 ${selected.size} 条名单？${widened?' 包含整个网站或目录的放行范围。':''}`))return;batch(ListTools.selected(rows,[...selected],op),rows,`已处理 ${selected.size} 条规则`);});
function showPreview(incoming){const result=ListTools.merge(rows,incoming);preview={...result,expected:rows.slice()};$('previewText').textContent=`新增 ${result.added} 条 · 跳过 ${result.skipped} 条（冲突 ${result.conflicts} 条，保留原规则）`;$('previewRows').replaceChildren();for(const r of result.additions){const line=document.createElement('div');line.className='previewLine';line.textContent=`${r.kind==='black'?'黑名单':'白名单'} · ${scopeName(r.scope)} · ${r.url}${r.note?' · '+r.note:''}${r.redirectTrust?' · 含关联放行（仅指定入口与来源）':''}`;$('previewRows').append(line);}$('preview').hidden=false;$('batchFeedback').textContent='';controls();}
$('batchAdd').addEventListener('click',e=>{if(!e.isTrusted||!ready)return;try{importSequence++;showPreview(ListTools.fromLines($('batchUrls').value,$('batchKind').value,$('batchNote').value));}catch(err){closePreview();$('batchFeedback').textContent=message(err);}});
$('importList').addEventListener('click',e=>{if(e.isTrusted&&ready)$('importFile').click();});
$('importFile').addEventListener('change',async e=>{if(!e.isTrusted||!ready)return;const file=e.target.files?.[0];e.target.value='';if(!file)return;const seq=++importSequence;try{if(file.size>2000000)throw new Error('文件过大');const text=await file.text();if(seq!==importSequence||busy||reading||!ready)return;showPreview(ListTools.fromFile(text));}catch(err){if(seq!==importSequence)return;closePreview();$('batchFeedback').textContent=message(err);}});
$('applyPreview').addEventListener('click',async e=>{if(!e.isTrusted||!preview?.added||!ready)return;const next=preview;if(next.additions.some(r=>r.redirectTrust)&&!window.confirm('文件含关联放行规则。导入后，从指定可信入口跳转时，符合条件的长网址参数变化也将自动打开。确认导入？'))return;const ok=await batch(next.rows,next.expected);$('batchFeedback').textContent=ok?'已保存':'未确认保存，请重试读取名单';});
$('cancelPreview').addEventListener('click',closePreview);
$('exportList').addEventListener('click',e=>{if(!e.isTrusted||!ready)return;const blob=new Blob([JSON.stringify({format:'LinkEntryGuard-lists',schema:1,rows},null,2)],{type:'application/json'});const href=URL.createObjectURL(blob);const a=document.createElement('a');a.href=href;a.download='LinkEntryGuard-lists.json';a.click();setTimeout(()=>URL.revokeObjectURL(href),1000);});
$('restoreList').addEventListener('click',e=>{if(e.isTrusted&&ready&&backupAt)mutate({op:'restore',expected:rows},'已撤销上次修改');});
$('testUrl').addEventListener('input',()=>{invalidateTest();controls();});
$('testForm').addEventListener('submit',async e=>{
  e.preventDefault();if(!e.isTrusted||!ready||busy||reading||testing)return;
  const seq=++testSequence,result=$('testResult');testing=true;controls();
  result.dataset.kind='';result.textContent='正在检测…';
  try{
    const url=ListTools.userUrl($('testUrl').value);$('testUrl').value=url;
    const r=await LegUI.request({type:'list-status',url},{read:true});
    if(seq!==testSequence)return;
    const labels={black:'黑名单 · 当前浏览器阻止访问\n该网址命中当前浏览器黑名单，黑名单优先。',white:'白名单 · 当前浏览器自动打开\n该网址命中当前浏览器白名单，按名单规则无需手动确认。',none:'未加入名单 · 当前浏览器需要确认\n该网址未命中当前浏览器黑白名单，按默认规则需要访问确认。'};
    if(!Object.hasOwn(labels,r.kind)||!Array.isArray(r.matches))throw new Error('名单检测返回异常，请重试');
    result.dataset.kind=r.kind;
    result.textContent='当前浏览器：'+currentProfileName+'\n检测网址：'+url+'\n'+labels[r.kind]+(r.matches.length?'\n命中规则：\n'+r.matches.map(x=>`${x.kind==='black'?'黑名单':'白名单'} · ${scopeName(x.scope)}：${x.url}${x.note?' · '+x.note:''}`).join('\n'):'');
  }catch(err){if(seq===testSequence){result.dataset.kind='error';result.textContent=message(err);}}
  finally{if(seq===testSequence){testing=false;controls();}}
});
async function start(){
  const token=location.hash.slice(1);
  let prefillError='';
  if(/^[a-f0-9-]{36}$/.test(token)){
    try{const r=await LegUI.request({type:'list-prefill',token});if(!GuardPolicy.isWebUrl(r.url)||r.url.length>MAX_URL_LENGTH||new URL(r.url).username||new URL(r.url).password)throw new Error('链接无效');$('url').value=r.url;$('testUrl').value=r.url;}
    catch(e){prefillError=message(e);}
    try{history.replaceState(null,'',location.pathname);}catch{}
  }
  await load();if(prefillError)$('feedback').textContent=prefillError;
}
// Native confirm/file dialogs also fire focus; refreshing there can cancel
// the user's pending operation. Explicit refresh + backend snapshot check
// avoids silent overwrites without discarding a draft.
start();
