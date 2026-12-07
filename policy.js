'use strict';
// Shared, dependency-free validation. URL strings are never persisted to logs.
const MAX_URL_LENGTH = 4096;
const GuardPolicy = Object.freeze({
  navigationError(raw) {
    if(typeof raw!=='string'||!raw||/[\u0000-\u001f\u007f]/u.test(raw))return '网址无效';
    if(raw.length>MAX_URL_LENGTH)return '网址过长（'+raw.length+' 字符，最多 '+MAX_URL_LENGTH+'）';
    try {const u=new URL(raw);if(!['http:','https:'].includes(u.protocol)||!u.hostname||u.username||u.password)return '网址无效或含不支持的登录凭据';if(u.href.length>MAX_URL_LENGTH)return '网址编码后过长（最多 '+MAX_URL_LENGTH+' 字符）';}catch{return '网址无效';}
    return '';
  },
  isWebUrl(url) {
    if (typeof url !== 'string') return false;
    try {
      const parsed = new URL(url);
      return ['http:', 'https:'].includes(parsed.protocol) && Boolean(parsed.hostname);
    } catch { return false; }
  },
  isTeamsUrl(url) {
    try {
      const u = new URL(url);
      return u.protocol === 'https:' && (
        u.hostname === 'teams.microsoft.com' ||
        u.hostname.endsWith('.teams.microsoft.com') ||
        u.hostname === 'teams.cloud.microsoft' ||
        u.hostname.endsWith('.teams.cloud.microsoft') ||
        u.hostname === 'teams.live.com'
      );
    } catch { return false; }
  },
  domainOnly(url) {
    try { return new URL(url).hostname.slice(0, 160) || '未知域名'; }
    catch { return '未识别网址'; }
  }
});

// Contextual cross-site trust never participates in native whitelist matching.
// Only a verified chain may use it. No guessing from group names or timestamps.
const RedirectTrust = Object.freeze({
  page(raw){try{const u=new URL(raw);return u.protocol==='https:'&&!u.username&&!u.password?u.origin+u.pathname:'';}catch{return '';}},
  opaque(name,value){return !/(?:url|uri|next|return|redirect|target|dest|continue|callback|auth|token|code|state|session|password|secret|key|ticket|saml)/i.test(name)&&/^[A-Za-z0-9_-]{64,}$/.test(value);},
  comparable(saved,current){
    if(!this.page(saved)||this.page(saved)!==this.page(current))return false;
    const a=new URL(saved),b=new URL(current);
    if(a.search===b.search)return true;
    // Reject encoded keys, duplicates, empty fields and noncanonical query
    // spellings: backend parsers may interpret those differently.
    const fields=u=>u.search.slice(1).split('&').map(x=>{const i=x.indexOf('=');return i<1?null:[x.slice(0,i),x.slice(i+1)];});
    const x=fields(a),y=fields(b);
    if(x.length!==y.length||x.some(v=>!v)||y.some(v=>!v))return false;
    if(new Set(x.map(v=>v[0])).size!==x.length)return false;
    return x.every(([k,v],i)=>/^[A-Za-z0-9_-]+$/.test(k)&&k===y[i][0]&&(v===y[i][1]||(this.opaque(k,v)&&this.opaque(k,y[i][1]))));
  },
  async anchor(rule){
    // SHA-256 binds to the exact stored whitelist key without duplicating its
    // potentially sensitive query in other entries or exports.
    const key=ListPolicy.key(rule),bytes=new Uint8Array(key.length*2);
    for(let i=0;i<key.length;i++){const n=key.charCodeAt(i);bytes[2*i]=n&255;bytes[2*i+1]=n>>>8;}
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
  },
  normalize(raw){
    if(!raw||typeof raw!=='object'||typeof raw.entry!=='string'||!/^[a-f0-9]{64}$/.test(raw.entry)||typeof raw.source!=='string'||raw.source.length>1024||this.page(raw.source)!==raw.source)throw new Error('名单格式无效');
    return {entry:raw.entry,source:raw.source};
  }
});

// List policy ignores URL fragments; the DNR matcher may receive a full URL.
// Keep the scheme, host, path and query exact, but tolerate a literal # suffix.
const ListPolicy = Object.freeze({
  normalize(raw) {
    if (!raw || !['white','black'].includes(raw.kind) || !['url','site','path'].includes(raw.scope) ||
        typeof raw.url !== 'string' || raw.url.length > MAX_URL_LENGTH || typeof raw.note !== 'string') throw new Error('名单格式无效');
    const u = new URL(raw.url.trim());
    if (!GuardPolicy.isWebUrl(u.href) || u.username || u.password) throw new Error('仅支持无凭据的 HTTP/HTTPS 网址');
    u.hash = '';
    // A directory rule is deliberately restricted to an explicit trailing
    // slash; never infer a wider path from a pasted URL or ignore a query.
    if(raw.scope==='path'&&(u.pathname==='/'||!u.pathname.endsWith('/')||u.search))throw new Error('路径规则须为非根目录且以 / 结尾，不含查询参数');
    const url = raw.scope === 'site' ? u.origin : raw.scope==='path' ? u.origin+u.pathname : u.href;
    if (url.length > MAX_URL_LENGTH) throw new Error('网址过长');
    const note = raw.note.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,80);
    const rule = {kind:raw.kind,scope:raw.scope,url,note};
    // Association is display-only. It never participates in match/regex/key.
    if (raw.group !== undefined) {
      const g=raw.group;
      if (raw.scope!=='url'||!g||typeof g!=='object'||typeof g.id!=='string'||!/^([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/.test(g.id)||
          typeof g.name!=='string'||!g.name.trim()||g.name.length>80||
          !Number.isSafeInteger(g.level)||g.level<0||!['http','manual'].includes(g.method)) throw new Error('名单格式无效');
      const name=g.name.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,' ').trim();
      if(!name)throw new Error('名单格式无效');
      rule.group={id:g.id,name,level:g.level,method:g.method};
    }
    if(raw.groupDetached===true&&!rule.group&&raw.scope==='url')rule.groupDetached=true;
    if(raw.redirectTrust!==undefined&&rule.kind==='white'&&rule.scope==='url'){
      if(!RedirectTrust.page(rule.url))throw new Error('名单格式无效');
      rule.redirectTrust=RedirectTrust.normalize(raw.redirectTrust);
    }
    return rule;
  },
  key(rule) { return rule.scope + '|' + rule.url; },
  match(rules, raw) {
    if (!GuardPolicy.isWebUrl(raw)) return [];
    const u = new URL(raw); u.hash = '';
    return rules.filter(r => r.scope === 'site' ? r.url === u.origin : r.scope==='path' ? u.href.startsWith(r.url) : r.url === u.href)
      .sort((a,b) => (a.kind === b.kind ? 0 : a.kind === 'black' ? -1 : 1) || (({url:0,path:1,site:2})[a.scope]-({url:0,path:1,site:2})[b.scope]) || (b.url.length-a.url.length));
  },
  // Long literal URLs avoid RE2's compiled-size limit. Two anchored filters
  // cover both network URLs and engines which include a fragment. Never use
  // urlFilter metacharacters as literals: fall back to checked RE2 instead.
  conditions(rule) {
    if(rule.scope==='url'&&rule.url.length>=1000&&/^[\x21-\x7e]+$/.test(rule.url)&&!/[\*^|#]/.test(rule.url))return [{urlFilter:'|'+rule.url+'|'},{urlFilter:'|'+rule.url+'#'}];
    return [{regexFilter:this.regex(rule)}];
  },
  regex(rule) {
    const escaped = rule.url.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    return '^' + escaped + (rule.scope === 'site' ? '/.*$' : rule.scope==='path' ? '.*$' : '(?:#.*)?$');
  }
});
