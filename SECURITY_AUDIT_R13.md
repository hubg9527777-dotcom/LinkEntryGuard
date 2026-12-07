# LinkEntryGuard 1.0.3 — 可信入口连续跳转优化、安全审核及功能防退化报告（R13）

审核日期：2026-12-06。输入：DefaultRedirect R12 原始源码 ZIP；输出：1.0.3-r20261206.13。产品版本仍为 1.0.3。开发者已批准可信入口的连续访问信任继承；本轮仅实施该策略及关联展示，不新增浏览器权限、不修改发布流程。

## 1. 项目概况与审核范围

原始 79 个文件（75 个文本文件及 4 个 PNG），原生 JavaScript 11 个生产脚本（修改后 2250 行）、HTML/CSS、Manifest V3、静态 DNR、17 个 Node 测试脚本、1 个 GitHub Actions 工作流、文档和图标。无 package.json、锁文件或其他包管理依赖清单；扩展第三方运行依赖 0（直接及间接）。构建直接 Action 依赖 1：actions/checkout。Node 标准库用于测试；Git/Bash/Node/zip/unzip/jq/gh 为构建工具。输入与输出文件逐字节对比；重点复核消息来源、跳转证据、授权边界、规则事务、名单格式、隐私、远端依赖与发布流程；运行全部现有测试。没有真实浏览器渗透或端到端验收。

## 2. 问题汇总（场景级严重度，非 CVSS）

| 编号 | 类别 | 严重级别 | 位置（R13） | 状态 |
|---|---|---|---|---|
| T01 | 代码/交互 | Medium（业务授权变更，非已确认漏洞） | background.js:177–294,816–887; list-quick.js:114 | 已按批准优化：可信入口同源 GET 连续跳转无需逐次确认 |
| T02 | 代码/授权 | Medium | policy.js:38–64,93–95; background.js:270–294,467–524 | 已实现：跨源关联需首次明确授权，后续受限复用 |
| T03 | 代码 | Medium | background.js:177–263,270–294,816–887 | 已加固：拒绝无证据、过期、重复及伪造链；在实际派发前复查 |
| T04 | 代码/隐私 | Medium | background.js:145–175,212–219,347–375,1154 | 已实现：最近跳转摘要仅会话保存，独立无痕分区 |
| T05 | 代码/输入 | Medium | policy.js:38–64,93–95; list-tools.js:40; lists.js:95–120 | 已加固：关联授权导入、撤销、编辑及单独取消 |
| T06 | 代码/交互 | Low | confirm.html:11; list-quick.js:26,55,114,158; lists.js:61–68 | 已优化：折叠匹配范围、保留重要信息、自动操作不新增按钮 |
| S01–S09 | 代码 | Medium/Low | 见历史 SECURITY_AUDIT_R12.md 及 R9/R10；本轮变动位置见第4节 | 历史加固保留，回归复验 |
| D01 | 依赖 | High（上游公告；项目可利用性待确认） | .github/workflows/release.yml:21,49 | 待开发者决定/等待官方更新：undici 6.27.0 |
| R01 | 代码 | Medium | background.js 无痕打开处理 | 待决定：未授予扩展无痕权限时无法保证后续保护 |
| R02 | 代码 | Medium | manifest.json; background.js:177–294 | 建议关注：全站权限及同源信任范围 |
| R03 | 代码 | Medium | policy.js:38–97; list-tools.js; background.js:467–558 | 待决定：完整 URL 及导出可能含敏感参数 |
| R04 | 代码 | Medium | background.js:739–887 | 建议关注：临时规则清理、API 失败及并发事件剩余窗口 |
| R05 | 代码 | Medium | background.js:145–175,212–219 | 建议关注：会话隔离 API 失败和浏览器自身历史 |
| R06 | 代码 | Low | floating-label.js | 建议关注：网页可模仿悬浮标记 |
| R07 | 代码 | Low | .github/workflows/release.yml | 建议关注：发布标签并发窗口 |
| R08 | 代码 | Medium | background.js:177–294,816–887 | 待真实 Chrome 验证：事件时序、请求重放及文档身份 |
| R09 | 依赖 | Medium | 本地/远端工具链 | 建议关注：本地 Node 22.16.0 非当前补丁安全基准；远端待确认 |
| R10 | 代码 | Low | popup.js | 建议关注：部分设置事件未显式校验 isTrusted，未确认网页可达 |
| R11 | 代码 | Medium | policy.js:38–64; background.js:270–294 | 建议关注：同源与不透明参数不能证明业务语义安全，已限制授权上下文 |
| K01 | 密钥 | Low（扫描结论，非确认漏洞） | 全源码及发布文件 | 建议关注：未发现确认真实密钥，历史提交待确认 |

本轮未确认新增本地 Critical/High 漏洞；T01–T06 为批准的授权模型变更、配套防御及体验优化，不应误报为六个已确认漏洞。此前未决问题不因新版本而自动关闭。

## 3. 依赖漏洞及供应链

本地无第三方运行依赖。唯一直接外部构建 Action：actions/checkout v7.0.1，固定提交 `3d3c42e5aac5ba805825da76410c181273ba90b1`，本轮在线重新核对官方 release 和该 SHA 锁文件，确认 undici 6.27.0。以下其他关键间接版本来自同一不可变提交的 R12 核查，不冒充本轮逐个全量新扫描。当前仍未确认包含相关补丁的正式 checkout 版本。

| 依赖 | 实际版本 | 核查情况 |
|---|---|---|
| @actions/core | 3.0.1 | 上游运行直接依赖；检索未取得该版本独立的已确认 High/Critical 公告 |
| @actions/exec | 3.0.0 | 同上；命令执行能力需按使用参数核查 |
| @actions/github | 9.1.1 | 同上；关注 HTTP 客户端间接依赖 |
| @actions/io | 3.0.2 | 同上 |
| @actions/tool-cache | 4.0.0 | 同上 |
| @actions/http-client | 4.0.1、嵌套 3.0.2 | 上游间接网络依赖 |
| undici | 6.27.0 | 有受影响版本公告，见 D01 |
| @octokit/request | 10.0.10 | 关键 REST 依赖 |
| @octokit/request-error | 7.1.0 | 关键 REST 依赖 |
| @octokit/plugin-paginate-rest | 14.0.0 | 关键 REST 依赖 |
| @octokit/plugin-rest-endpoint-methods | 17.0.0 | 关键 REST 依赖 |
| @octokit/graphql | 9.0.3 | 关键 API 依赖 |
| @octokit/types | 16.0.0 | 关键类型依赖 |
| @octokit/core | 7.0.6 | API 客户端核心 |
| @octokit/auth-token | 6.0.0 | token 认证 |
| @octokit/endpoint | 11.0.3 | 请求地址组装 |
| @octokit/openapi-types | 27.0.0 | 类型定义 |
| before-after-hook | 4.0.0 | hook |
| universal-user-agent | 7.0.3 | user agent |
| content-type | 2.0.0 | 内容类型处理 |
| json-with-bigint | 3.5.8 | JSON 处理 |
| semver | 7.8.4 | tool-cache 嵌套版本 |
| tunnel | 0.0.6 | 长期无新版本；未核实正式 EOL 声明 |

本轮重点重核 checkout 固定版本、undici 及其 TLS/DoS 公告；其他包独立公告、维护/EOL 状态及所有开发依赖 OSV/NVD 机器化逐项扫描待确认。tunnel 长期无新版本，正式 EOL 待确认。无本地第三方仿冒包；上游来源通过官方固定 SHA 核对。实际执行 npm audit --offline --ignore-scripts --json 返回 ENOLOCK（无锁文件），并非通过；未安装 OSV Scanner/Gitleaks。

### 3.1 D01 历史已核实公告及本轮重点复核


| 官方公告 | 利用条件/影响摘要 | 6.x 修复版本 |
|---|---|---|
| GHSA-2m5v-pch6-74hx | 特定 TLS 配置下验证绕过 | 6.29.1 |
| GHSA-xjj6-f33q-929c | 攻击者控制响应的异常 content-encoding，导致进程异常 | 6.29.1 |
| GHSA-qrxm-fqhp-jwvm | TLS 1.2 特制证书重新协商，导致进程终止 | 6.29.1 |
| GHSA-fgj4-8x8v-fqhm | 特定跨源跳转 TLS 名称复用 | 6.29.2 |
| GHSA-h5rf-4xrf-76mc | 特制 HTTP/1.1 响应触发解析异常 | 6.29.2 |
| GHSA-5p8q-mfqp-v63m | 特定代理配置丢失目标 TLS 设置 | 6.29.2 |
| GHSA-4qv8-2p9j-2685 | EventSource 解析无界内存（Medium） | 6.29.1 |

上游工作流使用 Git checkout，存在 REST 回退和 API 辅助路径；没有显式自定义 TLS 回调、代理地址或关闭证书检查。是否命中受影响调用、具体代理配置、发布 runner 可利用性均待确认。风险限于 CI，不进入扩展安装包。官方 checkout 发布页本轮核对显示 v7.0.1，尚未核实包含补丁的正式版本；不应在本项目创建 overrides 试图修改上游 bundle。建议暂缓公开 CI 发布，核实官方修复后再固定新 SHA；如必须立即发布，待开发者同意后审计替代 checkout 流程。可使用本地独立安装包测试。

来源（2026-12-06，部分链接为同日 R12 历史核查；本轮未完成全部公告及 NVD/OSV 的逐条重新核查）：
- [固定提交 package.json](https://github.com/actions/checkout/blob/3d3c42e5aac5ba805825da76410c181273ba90b1/package.json)、[锁文件原文](https://raw.githubusercontent.com/actions/checkout/3d3c42e5aac5ba805825da76410c181273ba90b1/package-lock.json)、[官方发布记录](https://github.com/actions/checkout/releases)、[官方安全页](https://github.com/actions/toolkit/security)。
- [Undici 公告](https://github.com/nodejs/undici/security/advisories)、[发布记录](https://github.com/nodejs/undici/releases)、[OSV GHSA-xjj6-f33q-929c](https://osv.dev/vulnerability/GHSA-xjj6-f33q-929c)（对应 CVE-2026-109869）；[NVD](https://nvd.nist.gov/vuln/detail/CVE-2026-109869) 本轮未取得可读正文，交叉核查未完成。
- [GHSA-2m5v-pch6-74hx](https://github.com/nodejs/undici/security/advisories/GHSA-2m5v-pch6-74hx)
- [GHSA-xjj6-f33q-929c](https://github.com/nodejs/undici/security/advisories/GHSA-xjj6-f33q-929c)
- [GHSA-qrxm-fqhp-jwvm](https://github.com/nodejs/undici/security/advisories/GHSA-qrxm-fqhp-jwvm)
- [GHSA-fgj4-8x8v-fqhm](https://github.com/nodejs/undici/security/advisories/GHSA-fgj4-8x8v-fqhm)
- [GHSA-h5rf-4xrf-76mc](https://github.com/nodejs/undici/security/advisories/GHSA-h5rf-4xrf-76mc)
- [GHSA-5p8q-mfqp-v63m](https://github.com/nodejs/undici/security/advisories/GHSA-5p8q-mfqp-v63m)
- [GHSA-4qv8-2p9j-2685](https://github.com/nodejs/undici/security/advisories/GHSA-4qv8-2p9j-2685)

## 4. 逐文件审核、具体改动及利用条件

| 文件 | 本轮审查及变更 |
|---|---|
| manifest.json | 逐字节不变，MV3、Chrome 116+，不新增权限/站点范围、远程代码或 external messaging。webRequest 仅观察主页面跳转。 |
| background.js | 真实 HTTP 重定向证据、标签页与活动文档绑定、GET、HTTPS 同源、短时与次数限制；黑名单逐跳复查；跨源同意验证、精准会话 DNR 规则；会话摘要。详见下文。 |
| policy.js | 新增关联授权 schema、SHA-256 入口规则键绑定、受限动态查询参数比较。原有名单范围与精确匹配保持；不把关联授权作为全局 DNR 白名单。 |
| list-tools.js | 新增关联授权冲突比较；保留 JSON 大小、数量、格式及 URL 校验；不执行导入内容。 |
| list-quick.js / confirm.html / confirm.css | 可信链尝试自动继续（每文档一次，后台再检查）；范围折叠、跨源授权解释、保留源/层级/分组/原按钮。textContent 等既有安全渲染。 |
| confirm.js | 逐字节不变；真实点击、当前页与 hash、嵌入限制、取消/无痕/诊断。 |
| lists.js / lists.html / lists.css | 会话最近链、受限关联标记、取消关联放行、导入时明确确认；撤销/编辑/分组保留。分组解散与授权独立。 |
| popup.js / popup.html / popup.css | 不变；配置、诊断入口保留。 |
| floating-label.js | 不变；备注和拖动保留，仍使用文本 DOM。 |
| teams-guard.js / page-click-guard.js | 不变；Teams 防护及旧普通网页兼容占位不受影响。 |
| ui-transport.js | 仅内部构建编号同步；写入不自动重试。 |
| rules/failsafe.json | 不变；静态兜底保留。 |
| .github/workflows/release.yml | 不变；固定 SHA、verify/release 权限分离、persist-credentials:false、tag 复核及允许归档清单；无 pull_request_target。D01 保留。 |
| .gitignore / tests / 文档 / 图标 | 原始文件均保留；6 个测试文件扩展或同步新构建号；README 更新授权语义；无图标变更。 |

通用类别：无 SQL/NoSQL/服务端模板、数据库、后端 CORS/CSRF/SSRF 接口、桌面 IPC/移动 WebView、运行时文件解压执行，不适用。生产脚本静态检查未发现 eval/new Function、危险 innerHTML 赋值、远程脚本、fetch/XHR/WebSocket 上传、系统命令、关闭 TLS 验证、自制加密密钥或 IV。公开确认页不得替代授权；正常 HTTP(S) 用户导航本身不等同开放重定向漏洞。仍需实际渗透与浏览器验收。

### 4.1 T01 / T03：可信入口与自动放行边界

原 R12 虽能识别连续跳转但每个变化的 URL 独立授权，导致正常流程反复确认。R13 只对有实际主页面 HTTP 301/302/303/307/308 证据、GET、同标签页、当前活动确认文档的链继承信任。识别 server_redirect 或真实拦截进确认页的短期证据；仅真实拦截引起的 fragment reload 可转移一次证明，普通刷新不能继承。链中必须有当前仍命中白名单的 HTTPS 入口；未知边中断信任，直到新独立授权入口。所有已知链网址按当前规则检查，黑名单优先。相同 HTTPS origin（协议、域名、端口一致）可继承，非整个注册域名/子域名；未证实 JS/meta/POST/跨标签跳转退回确认。独立访问仍按旧白名单规则。

利用条件：若仅按标签页、域名、时间或 URL 参数推断，网页可伪造关系、通过开放跳转或陈旧事件扩大授权。本轮拒绝此类推断，验证当前文档及实际链，调用链在派发前复查并消费证明。继承使用精确当前 URL、当前 tab、main_frame、GET 的会话 DNR allow（priority 100，低于黑名单 200），不生成通配域白名单、不使用 allowAllRequests。保持旧临时规则的校验、清理及故障处理。继承最长 120 秒、最多 16 次自动继续；重复网址停止继承，元数据最大 64 节点。达到限额退回人工确认，不禁止继续访问。正常已有白名单原生放行不受该限额改变。

剩余风险：浏览器异步 API、DNR、事件时序不能视为原子；页面跳转通过 tabs.update 重发，可能改变 Referer 或其他导航上下文。非阻断 webRequest 不是任意 HTTP 同步授权机制，实际确认页可能短暂出现。真实 Chrome 行为需验证。

### 4.2 T02 / R11：跨源与动态参数

陌生跨源页面首次出现仍需确认。明确点击加入白名单并继续时，且当前是精确网址、正常窗口、实际链证明及 token 校验通过，记录受限关联授权：入口白名单规则键 SHA-256、上一跳 HTTPS origin+pathname（最长1024）、已批准的目标精确 URL。既有白名单不自动转换为此类跨源授权。后续必须是同一入口规则和来源路径，并且目标 HTTPS origin、pathname 一致。查询串完全相同可匹配；否则仅相同顺序、唯一、未编码的查询键及固定值相同，已确认的长不透明参数可变化（64字符起，仅 A–Z/a–z/0–9/_/-），常见目标控制及凭据参数名不得被忽略。新增/重复/换名参数、固定值变动、不同路径/端口/域、降级 HTTP、非不透明值均不因此放行。每一后续外部目标独立判断。

利用条件：不透明值可能被服务器解释为跳转目标或认证控制；同源也可能托管恶意内容，参数名启发式不等于语义验证。此风险是便利性策略的剩余边界，而非已证明安全的参数名单。上下文限权、黑名单优先及新外部目标再次确认降低风险；不允许自动学习所有外部站点。用户可在名单中取消关联放行，入口删除后清理孤立关系，转黑清除关联授权。独立打开变化后的目标不会因关联关系永久放行。保存完整 URL 的旧行为仍然存在；SHA-256 是绑定标识，不是 URL 加密。

### 4.3 T04 / T05 / T06：数据、名单与用户操作

最近一次实际识别的普通窗口跳转可在名单管理按需展开，包含层级/路径/自动继续标志；仅 storage.session，逻辑有效期 5 分钟，清理受浏览器调度/API 状态约束；摘要不含 query/fragment，但路径仍可能敏感。无痕数据在独立临时链中，不写普通摘要或持久诊断，不自动新增跨源关联；用户主动保存名单保持原语义。没有新增 Cookie/请求头/正文读取，也没有外传代码。用户显式名单及备份仍可能有完整 URL，建议不导出敏感验证链接。

导入关联 metadata 必须合法格式，新增关联规则有明确确认；孤立入口关系不保留；冲突不静默覆盖。编辑备注保持授权，修改网址不沿用不相干授权；单独取消关联放行保留当前网址白名单；分组解除不暗中撤销/新增授权。界面保留层级、入口、来源、分组信息、单按钮保存继续、黑名单及无痕操作。匹配范围默认收纳，原手动范围仍可调整。未将原信息隐藏等同体验优化。

参考官方 API：[webRequest](https://developer.chrome.com/docs/extensions/reference/api/webRequest)、[webNavigation](https://developer.chrome.com/docs/extensions/reference/api/webNavigation)、[declarativeNetRequest](https://developer.chrome.com/docs/extensions/reference/api/declarativeNetRequest)、[storage](https://developer.chrome.com/docs/extensions/reference/api/storage)、[runtime](https://developer.chrome.com/docs/extensions/reference/api/runtime)。

## 5. 密钥、凭据、隐私及历史

文本模式扫描 75 个文件，检查常见 API Key、GitHub PAT、AWS/Google/OpenAI key、JWT、私钥、Webhook、URL 用户密码及常见密钥赋值；4 处 URL 内凭据均为虚构测试（tests/confirm-integration.js:281；tests/list-tools.js:8,25,60）。未发现可确认的真实硬编码密钥。用户提供的真实动态 URL 未写入新增测试或报告，使用合成 .test 网址。无 .env 或应用密钥需求，未生成无必要的 .env.example。.gitignore 已覆盖 .env、私钥、凭据文件及名单导出。无 .git 历史，未验证历史提交与远端 Secret 设置。模式扫描并不覆盖所有高熵或未知格式密钥。若已泄露需在原平台撤销并轮换，而非仅删除文本。

## 6. 待开发者决定及后续风险

| 事项 | 建议与可选方案 |
|---|---|
| D01 | 保留固定官方 checkout，等待官方修复或另行批准原生 Git 替代方案；本地打包不涉及该依赖。发布 runner 实际可利用性待确认。 |
| R01 | 保留现有无痕打开；未授权无痕扩展时后续无法保证保护。若要求强制保护，需要批准改变打开行为。 |
| R03 | 保留完整网址精确匹配及提醒；后续可选敏感参数警告或禁止持久保存，需业务取舍。 |
| R08 | 真 Chrome 中验证实际 Facebook/Muse/Google、会话重启、客户端跳转、重定向/请求头行为；未确认之前不放宽证据要求。 |
| R11 | 保留经批准的受限同源/跨源策略；如需所有子域或未知外站直接放行，将明显扩大授权，需另行批准，不建议。 |
| R02/R04/R05/R06/R07/R09/R10 | 同 R12：关注全站权限、临时规则清理、会话隔离、可仿造网页标签、发布标签竞争、工具补丁、扩展页面真实事件校验。 |

历史九项修复继续保留：文档身份、无痕隔离、确认按钮真实事件、输入隐私、无效诊断 URL、异常导入、Teams 点击、悬浮输入隐私、无痕域名缓存。未决风险仍按 R12 报告跟踪；未擅自修改其他策略。

## 7. 构建、测试及功能防退化

本地 Node v22.16.0、Git 2.47.3。最终修改后 17/17 测试脚本退出码 0，28/28 JS 语法检查通过。含本地真实 HTTP 重定向服务器与单独模拟的 Chrome API/DNR，不等于真实浏览器端到端。专项覆盖：同源长 URL（约 2.8/3.3k）、跨站首次同意与重复变化、8 类负例、POST/无证据、不同文档、重复/过期/次数限制、黑名单、撤销入口、无痕隐私、摘要脱敏、真实拦截 fragment reload、普通刷新、分组解散授权独立。此前测试曾出现旧文案与实现断言不一致，改回明确的原有提示；没有跳过测试。最终原始输出另附。

文件对照：原始 79 个文件全部保留；实际变动 17 个（README.md、background.js、confirm.css、confirm.html、list-quick.js、list-tools.js、lists.css、lists.html、lists.js、policy.js、ui-transport.js 及 tests/confirm-integration.js、confirm-page.js、list-quick-events.js、lists-manager-events.js、ui-composed.js、ui-transport.js）。manifest/权限、原核心确认脚本、弹窗、Teams、悬浮备注、兜底规则、发布工作流均未修改。新增本报告及本轮测试输出两个文件。安装包沿用原 25 文件清单，逐字节与源码一致；归档路径和 CRC 验证见交付校验。保留以前报告，不将历史结果冒充本轮实测。

**限制：** Chromium 管理策略禁止安装扩展与无痕，且 URL 受策略限制；未绕过，不声称真实 Facebook/Muse 登录跳转已验证。上游完整依赖机器化扫描、Git 历史/远端 CI、真实 Chrome 人工视觉/性能和攻击验收仍待确认。该报告反映本轮可执行审核范围，不是绝对安全认证。
