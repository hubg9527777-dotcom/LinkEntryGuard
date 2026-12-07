# LinkEntryGuard 1.0.3 第二轮完整安全复审报告

审核日期：2026-12-06；输入基准：LinkEntryGuard_1.0.3_SecurityAudit_Source.zip（内部构建 1.0.3-r20261206.9）；修复构建：1.0.3-r20261206.10。产品版本固定 1.0.3。本轮 S06–S09 行号以修复后源码为准；S01–S05 和剩余风险引用上一轮位置范围（background.js 在 768 行之后增加一行，相关旧位置顺延一行）。严重度是本项目场景的人工风险分级，非自行编造的 CVSS 分数。

## 1. 项目与范围

- Chrome Manifest V3，原生 JavaScript、HTML、CSS；11 个运行 JS（约 2,100 行）、3 个 HTML、3 个 CSS、manifest、DNR 静态兜底、5 个图标资源、17 个 Node 测试脚本、1 个 GitHub Actions 工作流、历史文档。本轮输入源码 ZIP 共 73 个文件。另检查上一版安装包结构、最终安装包内容和归档路径。
- 浏览器运行时直接第三方依赖为 0，间接第三方依赖为 0；无 package.json、lockfile、node_modules 或其他语言包管理清单。测试依赖 Node 标准库；构建依赖 Git、Node、Bash、zip/unzip、sha256sum、jq、GitHub CLI 与 GitHub 托管 runner。Chrome 最低版本 116 是 API 兼容下限，不是建议使用的安全版本。
- 本地 `npm audit --offline --ignore-scripts --json` 返回 ENOLOCK：没有 npm 项目锁文件，不适用，不能写成 0 个已知漏洞。OSV Scanner、Gitleaks 等专用工具未安装；本地容器不能直连上游下载锁文件。对 GitHub Action 的固定提交锁文件及公开安全公告进行了在线人工核对，未完成上游全部开发依赖的机器扫描或独立构建产物复现。
- 本地 Node v22.16.0、Git 2.47.3；浏览器 Chromium 144.0.7559.96 受管理员策略限制（禁止加载扩展、网址及无痕），因此未完成真实浏览器、实际线上 CI 及远端仓库历史/分支保护/标签保护的核查。未访问用户的广告链接或第三方帐号。

## 2. 问题汇总

| 编号 | 类别 | 严重级别 | 位置 | 状态 |
|---|---|---|---|---|
| S01 | 代码 | Medium | background.js:609–615,705–722,748–779,795–855,888–974 | 上轮修复，本轮复验：过期确认页的授权重放窗口 |
| S02 | 代码 | Medium | background.js:149–218,471–482,724–782,860–871,888–953,1049 | 上轮修复，本轮复验：无痕访问新增诊断和自动跳转记录 |
| S03 | 代码 | Low | confirm.js:27–31,65–66 | 上轮修复，本轮复验：显式校验按钮真实点击 |
| S04 | 代码 | Low | confirm.html:11, popup.html:4,8, lists.html:1 | 上轮加固，本轮复验：部分含用户输入的字段禁用自动填充建议和拼写检查 |
| S05 | 代码 | Low | background.js:860–871 | 上轮修复，本轮复验：无效/超长网址不得进入访问诊断 |
| S06 | 代码 | Medium | list-tools.js:44–57 | 本轮已修复：导入前拒绝歧义网址 |
| S07 | 代码 | Low | teams-guard.js:80–84 | 本轮已修复：合成事件不再冒充真实点击记录 |
| S08 | 代码 | Low | floating-label.js:87; lists.html:1 | 本轮已加固：补全动态备注、搜索及批量输入隐私属性 |
| S09 | 代码 | Low | background.js:766–768 | 本轮已修复：无痕访问不进入共享临时访问域名缓存 |
| D01 | 依赖 | High（上游包公告；项目可利用性待确认） | .github/workflows/release.yml:21,49 | 待开发者决定：checkout 的 undici 6.27.0 存在安全公告，未核实有已修复的官方 checkout 发布版 |
| R01 | 代码 | Medium | background.js:888–953, manifest.json | 待开发者决定：未允许无痕时无法保证无痕窗口后续跳转受保护；保持原有功能 |
| R02 | 代码 | Medium | manifest.json:20–68,86–88 | 建议关注：全网站权限与公开确认页是当前核心功能前提 |
| R03 | 代码 | Medium | policy.js:5–8,41–81; background.js:149–218,385–468; lists.js:119–125 | 待开发者决定：用户主动保存的完整 URL、备份、导出可能含敏感查询参数 |
| R04 | 代码 | Medium | background.js:18,642–704,724–782,1010–1079; rules/failsafe.json | 建议关注：临时规则撤销与真实请求之间不存在事务原子性；浏览器暂停、清理失败等情况仍有剩余风险 |
| R05 | 代码 | Medium | background.js:50–58,471–482 | 建议关注：存储隔离 API 失败时，既有数据不应被误认为一定已隔离 |
| R06 | 代码 | Low | floating-label.js:1–187 | 建议关注：网页可覆盖或模仿浮动备注，备注不能作为可信身份凭证 |
| R07 | 代码 | Low | .github/workflows/release.yml:70–94 | 建议关注：远端标签复核之后仍存在并发修改窗口；仓库规则待确认 |
| R08 | 代码 | Medium | background.js:189–209,1012–1055 | 建议关注：webNavigation 对扩展自身页面的事件可用性与真实多跳归组、SPA/无痕行为需要 Chrome 验收；不以归组结果授权 |
| R09 | 依赖 | Medium | 本地测试工具链（不进入扩展包） | 建议关注：Node v22.16.0 不是当前维护分支最新补丁；远端 runner 实际版本待确认 |
| K01 | 密钥 | — | 全源码、测试、示例、历史文档、图标资源及安装包文件 | 本次模式扫描未发现可确认的真实硬编码密钥；历史提交待确认 |

本轮新增修复/加固 4 项（1 Medium、3 Low），上轮 5 项复验通过。审核范围内没有确认本地项目 Critical/High 漏洞；上游 D01 为 High 公告且项目可达性待确认。不是安全无漏洞保证。

## 3. 依赖与供应链核查

### 3.1 直接依赖

项目本身不引入 npm、Python、Go、Rust 等库；唯一显式引用的第三方构建 Action 为 `actions/checkout` v7.0.1，完整固定提交 `3d3c42e5aac5ba805825da76410c181273ba90b1`，两处引用相同。它是 GitHub 官方 Action，不是疑似仿冒包。未使用未固定版本的 Action，也没有 pull_request_target 工作流。`persist-credentials: false`；校验任务只读，发布任务才有 contents:write。使用短期 GITHUB_TOKEN 而非固定密钥。保留原工作流，不擅自升级或替换。

上游官方固定提交的 package.json 与 package-lock.json 核对（不是本项目的锁文件）：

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

上述是人工核对的关键子依赖，不是上游全部 SBOM。除 undici 外未从本次检索确认当前列示版本独立的 Critical/High 漏洞，不等于所有间接依赖均通过。GitHub 公告、官方安全页与官方发布记录为主；未取得逐个上游包完整的 OSV/NVD 机器扫描结果，结论待补充。未发现本地运行时仿冒包（本地无第三方运行包）。本轮按上述名称逐项检索公开公告，关键网络包和直接依赖重点复核；未找到确切适用版本的公告时只标为待确认。已核对的历史公告如 core 的 GHSA-mfwh-5m23-j46w、paginate-rest 的 GHSA-h5c3-5r3r-rr8q、request-error 的 GHSA-xx4v-prfh-6cgc、endpoint 的 GHSA-x4c5-c7rf-jjgv、semver 的 GHSA-c2qf-rxjj-qqgw，其列出的受影响旧版本范围不包含表中对应版本；这不排除其他公告。tunnel 0.0.6 长期没有新发布，未确认正式停止维护。其余包是否已停止维护或有未公开漏洞，待确认。

### 3.2 D01 — 上游 HTTP 客户端安全公告

2026-12-06 查询时，固定 checkout 提交的锁文件含 undici 6.27.0。官方公告中 6.29.1 修复了部分问题，2026-12-04 发布的 6.29.2 修复进一步问题。部分已核对公告如下（以各公告的适用范围及调用条件为准，不把公告严重度直接等同项目风险）：

| 公告 | 风险与利用条件 | 6.x 修复版本 |
|---|---|---|
| GHSA-qrxm-fqhp-jwvm | TLS 1.2 重新协商时特制证书变化导致进程异常；需连接恶意或被控制的 HTTPS 服务器 | 6.29.1 |
| GHSA-2m5v-pch6-74hx | TLS 选项丢失可能造成证书验证绕过；需要特定自定义 TLS 回调配置 | 6.29.1 |
| GHSA-xjj6-f33q-929c | 特制响应编码导致未处理异常/拒绝服务；需要处理攻击者控制的响应 | 6.29.1 |
| GHSA-fgj4-8x8v-fqhm | 跨源重定向场景的 TLS 验证问题；需要相关配置和重定向条件 | 6.29.2 |
| GHSA-h5rf-4xrf-76mc | HTTP/1.1 响应解析异常；需要处理特制网络响应 | 6.29.2 |
| GHSA-5p8q-mfqp-v63m | 特定代理 TLS 配置存在验证风险 | 6.29.2 |

以上六项 High 公告均可查官方公告。另有 Medium 的 EventSource 解析状态无界问题 GHSA-4qv8-2p9j-2685（6.29.1 修复）；其它公告的完整适用范围、上游 devDependencies、最终 vendored JS 的可达性仍待确认。checkout 实际使用 Git 和 REST API 辅助/回退；不是所有 HTTP 路径都会经过 undici，工作流没有显式传入自定义 TLS 回调、任意 checkout URL 或关闭 TLS 验证。远端 endpoint、代理、runner 配置与最终 vendored bundle 的具体调用未复现，不能断言可利用，也不能以 Git 正常安装为由断言不可达。影响范围是构建/发布环境及其权限，不在浏览器安装包。发布 job 有 contents:write，应优先处理。

当前未核实到含所需补丁且正式发布的 checkout 版本。不能靠在本地添加 npm overrides 修改已经打包的 Action，也不能未经同意替换发布流程。建议：保持固定 SHA 的源码不变，暂缓公开 CI 发布，等待核实含安全修复的官方发布后再固定新提交；若必须立即发布，可在你批准后设计并审计原生 Git checkout 替代流程，或审计并构建受控 fork（维护成本较高）。本次仍可提供不依赖该 Action 的本地安装 ZIP。

### 3.3 公开核验入口

- checkout 固定提交：[package.json](https://github.com/actions/checkout/blob/3d3c42e5aac5ba805825da76410c181273ba90b1/package.json)、[package-lock.json](https://github.com/actions/checkout/blob/3d3c42e5aac5ba805825da76410c181273ba90b1/package-lock.json)、[发布记录](https://github.com/actions/checkout/releases)、[安全公告](https://github.com/actions/checkout/security/advisories)。
- [Undici 官方发布](https://github.com/nodejs/undici/releases)、[官方安全公告](https://github.com/nodejs/undici/security/advisories)、[GitHub Advisory Database](https://github.com/advisories)。
- 具体公告：[GHSA-2m5v-pch6-74hx](https://github.com/nodejs/undici/security/advisories/GHSA-2m5v-pch6-74hx)、[GHSA-xjj6-f33q-929c](https://github.com/nodejs/undici/security/advisories/GHSA-xjj6-f33q-929c)、[GHSA-fgj4-8x8v-fqhm](https://github.com/nodejs/undici/security/advisories/GHSA-fgj4-8x8v-fqhm)、[GHSA-h5rf-4xrf-76mc](https://github.com/nodejs/undici/security/advisories/GHSA-h5rf-4xrf-76mc)、[GHSA-5p8q-mfqp-v63m](https://github.com/nodejs/undici/security/advisories/GHSA-5p8q-mfqp-v63m)。
- [Undici 6.29.1](https://github.com/nodejs/undici/releases/tag/v6.29.1)、[6.29.2](https://github.com/nodejs/undici/releases/tag/v6.29.2)、[GHSA-qrxm-fqhp-jwvm](https://github.com/nodejs/undici/security/advisories/GHSA-qrxm-fqhp-jwvm)、[OSV 对照](https://osv.dev/vulnerability/GHSA-xjj6-f33q-929c)、[NVD 对照 CVE-2026-109383](https://nvd.nist.gov/vuln/detail/CVE-2026-109383)。本轮检索日期 2026-12-06；OSV/NVD 为个别公告交叉核实，不是全量机器扫描。
- [Actions toolkit 官方仓库](https://github.com/actions/toolkit)、[Node 官方发布记录](https://nodejs.org/en/blog/release)、[Chrome runtime.getContexts](https://developer.chrome.com/docs/extensions/reference/api/runtime#method-getContexts)、[Chromium frame URL 过滤代码](https://github.com/chromium/chromium/blob/main/chrome/browser/extensions/api/web_navigation/frame_navigation_state.cc)。

## 4. 已修复问题及利用条件

### 4.1 上轮修复复核（S01–S05，非本轮新增）

**S01（Medium）：旧确认页仍可能继续执行此前收到的操作。** 原实现校验扩展 ID、来源 URL、主框架、当前 tab URL，但相同 URL 刷新或重新加载之后，旧异步操作可能与新文档混淆。需要已经存在一个确认页操作，并在异步处理窗口内发生同 URL 重载；普通恶意网站不能因此直接伪造扩展消息。修复：对消息的 documentLifecycle 拒绝已缓存/非活动来源；带 documentId 时查询 `runtime.getContexts` 的当前标签页主框架，要求唯一上下文和文档 ID/URL 一致，并再核对 tab；保存名单、安装临时规则、继续访问、无痕打开关键节点复核。缺失文档 ID 的兼容路径仍保留原 URL 检查，实际覆盖待浏览器验证。明确不采用 webNavigation.getFrame 作为扩展自身页面身份来源（Chromium URL 过滤）。增加同 URL 重载、错误 ID、非活动/缺失上下文、正常继续访问测试。不是原子锁，仍有最后一次检查与浏览器导航请求之间的窗口。

**S02（Medium）：无痕访问痕迹可能进入普通 Profile 的扩展日志或会话跳转缓存。** 条件：启用无痕权限、由扩展看到相关导航事件；拥有该 Profile 的本地读权限者可能看到访问域名。修复：日志函数接受私密上下文标志，私密 tab 不新增域名事件；跳转观察先核验 tab 是否为普通窗口，未知则不记录；清理私密 tab 的已有链缓存；私密单次放行不恢复关联链；权限撤销后避免继续写入链缓存。保留主动保存名单、普通窗口发起无痕访问的原有记录、必要的临时放行状态，不擅自删除既有日志。无痕不是匿名网络，不限制操作系统、代理、DNS 或网站记录。增加 private tab 跳转、确认及实际存储断言模拟测试。

**S03（Low）：点击来源校验不够一致。** 条件：可在确认页上下文派发合成事件（通常需要额外的扩展上下文访问能力）；普通网页不能直接跨源触发其内部按钮。修复：手动打开、无痕打开明确要求 isTrusted 为 true，取消要求真实事件；仍保留有效白名单自动继续逻辑。模拟事件缺失/false 拒绝、真实事件通过。

**S04（Low）：备注和手工网址可能被浏览器输入建议/拼写服务处理。** 在部分名单、备注和 Profile 输入字段增加 autocomplete=off 和 spellcheck=false；不新增设置及按钮。浏览器可能不完全遵从 autocomplete，本项为纵深防御，不是加密或禁止所有外部输入法/拼写服务的保证。

**S05（Low）：无效网址诊断记录。** 如果扩展收到已进入原有来源检查的无效、超长或含凭据网址，旧逻辑可能尝试生成日志。修复：诊断消息同时使用完整导航输入验证器，拒绝无效 URL；记录原有逻辑不再扩大。不是远程代码执行问题。

### 4.2 本轮新修复及验证（S06–S09）

**S06（Medium，输入边界）：** `list-tools.js:44–57`。此前 JSON 导入先交给 URL 规范化，有些歧义原始写法（控制字符、反斜线、空 userinfo 等）可能被解析器删除或重新解释，使导入的授权对象与原始文本含义不一致。条件：攻击者能提供名单 JSON，用户主动导入并确认预览；不是网页直接获得放行权限。修复：先限制数组至 300 条，逐条要求明确 HTTP(S) authority，拒绝原始控制字符、双向文字控制符、反斜线及 authority 内 @，执行完整导航验证，再走原有规范化与冲突合并。错误提示明确是哪一条。正常导出文件、有效百分号编码参数、存储中的旧规则和精确匹配算法保持不变。新增歧义样例及正常编码 URL 测试。预期变化仅为异常导入文件不能直接导入，需用户修正。

**S07（Low，日志可信度）：** `teams-guard.js:80–84`。Teams 页面脚本可派发合成 DOM 点击或键盘事件，旧处理可能把它登记为用户点击，污染访问记录。条件：能在 Teams 匹配的网页中执行 JS 并构造相应事件；不表示能够绕过网络拦截。修复：保留原有阻止默认行为、保护提示，只在发送点击记录前要求 event.isTrusted === true。真实点击、中键、键盘、Ctrl/Shift 点击、右键等原测试继续通过；新增合成点击与键盘事件不增加记录断言。

**S08（Low，隐私纵深）：** `floating-label.js:87; lists.html:1`。动态生成的悬浮备注及名单搜索、批量网址输入可能仍被浏览器拼写检查或输入建议处理。修复：补齐 autocomplete=off 和 spellcheck=false；不改变布局、文案、保存事件、拖动行为。适用条件为浏览器启用了相关输入功能；浏览器和输入法可能不遵守这些属性，不能视为绝对保密。动态输入及静态属性测试通过。

**S09（Low，无痕缓存）：** `background.js:766–768`。上一轮已抑制无痕日志和自动归组，但成功访问的域名仍可能进入共享内存 recentVisits，供后续来源提示使用。条件：无痕已授权扩展、在私密 tab 执行一次访问且 worker 仍存活。修复：私密上下文删除该 tab 的 recentVisits 条目，普通上下文保持原行为。既不影响临时授权，也不改变自动归组、恢复必要状态或用户主动保存的规则；测试断言无痕访问后缓存不存在该 tab。仅为减少附带痕迹，不承诺无痕完全没有任何瞬时内存状态。

### 4.3 文件差异及功能保护

相对输入 r9，只有下列 16 个既有文件变化：
- 运行逻辑：background.js（S09、内部构建号）、list-tools.js（S06）、teams-guard.js（S07）、floating-label.js、lists.html（S08）、ui-transport.js（内部构建号）。
- 说明：README.md（本轮说明）。
- 测试：tests/confirm-integration.js、tests/confirm-page.js、tests/floating-label-events.js、tests/list-tools.js、tests/lists-manager-events.js、tests/security-static.js、tests/teams-events.js、tests/ui-composed.js、tests/ui-transport.js（新增断言或更新内部构建号）。
- 没有删除任何既有文件。新增复审报告及本轮测试证据。manifest.json、policy.js、rules/failsafe.json、confirm.js/html/css、list-quick.js、lists.js/css、popup.js/html/css、page-click-guard.js、图标、GitHub 工作流全部逐字节保持。版本、权限、DNR 匹配与优先级、白名单单按钮继续、长网址上限、归组方式、名单保存/导入预览/撤销、无痕开启方式、所有既有 UI 操作不变。安全加固会拒绝上述异常输入/伪造事件，而不是保证异常行为完全不变。

## 5. 逐文件及风险类别核查

| 文件 | 核查要点 / 结果 |
|---|---|
| background.js | 消息鉴别、URL 和 tab 绑定、名单原生规则、优先级、写入回滚、权限撤销、无痕及诊断；见 S01/S02/S05/S09 与剩余风险 |
| policy.js | HTTP(S) 白名单、拒绝 URL 凭据、范围验证、黑名单优先、正则转义、长度及条数约束；没有修改原有片段匹配语义 |
| confirm.js / confirm.html / confirm.css | 只使用本地脚本，URL/错误通过文本节点展示，主框架和真实点击；见 S03/S04 |
| list-quick.js | 真实点击、原始目标绑定、并发操作控制和保存后继续；后台再次核验，未新增权限 |
| lists.js / lists.html / lists.css | 文本节点、导入预览、冲突保留、扩大范围确认、批量/备份；导入 2MB 限制，导出完整数据；见 R03 |
| list-tools.js | JSON.parse 后结构/范围/长度/数量校验，不执行输入，不解压，拒绝 URL 用户凭据/控制字符；本轮 S06 在规范化前检查 |
| popup.js / popup.html / popup.css | 显示状态和诊断，记录清理，通过内部消息处理；见 S04 |
| ui-transport.js | 构建号握手、错误约束及重复读取；不向远程服务传输 |
| teams-guard.js / page-click-guard.js | Teams 点击捕获、危险协议约束、确认页导航，不进行远程代码加载；见 S07 |
| floating-label.js | DOM 构造/影子根、真实操作事件、UI 数据消息；网站仍可覆盖视觉元素，见 R06/S08 |
| manifest.json / rules/failsafe.json | MV3 本地 service worker，必需权限较宽但符合现有全网站功能，webRequest 为可选，无远程脚本/外部消息配置；见 R02 |
| .github/workflows/release.yml | 固定 SHA、tag 校验、最小 job 权限、git archive 白名单、短期 token、发布前 tag 复核；见 D01/R07 |
| .gitignore / tests / docs / icons | 密钥、输入样例、回归覆盖、静态资源及归档检查；未发现真实凭据，历史待确认 |

未发现本项目生产脚本使用 eval/new Function、外部脚本、原生 shell、SQL/NoSQL、后端 HTTP 服务、数据库、自造密码学或关闭 TLS 校验。静态扫描未发现 innerHTML/outerHTML 等直接 HTML 注入点。SQL 注入、服务端 SSRF/CSRF/CORS、服务端上传解压、桌面 IPC/nodeIntegration 等在本地项目结构中不适用；不代表浏览器、上游 CI 或其他服务无漏洞。URL 导航是核心功能，不能把用户主动批准的跨站访问一概当作开放重定向漏洞；仍需防钓鱼及误授权。扩展既不是恶意站点检测器，也不是完整网络防火墙。

## 6. 密钥检查

对原始与最终源码文件内容做模式扫描，覆盖 PEM 私钥、GitHub/GitHub PAT、AWS、Google、OpenAI、Slack、Webhook、JWT、Bearer、连接 URI、常见密码/token/secret 赋值；也检查配置、测试、注释、历史文档、二进制可解码内容与敏感文件名。仅 `tests/list-tools.js:8,25,60`、`tests/confirm-integration.js:280` 附近四处合成 URL 凭据样例，用于验证拒绝含用户密码的 URL；非真实密钥。没有发现 .env、私钥/证书/credentials.json 等实际敏感文件。`.gitignore` 已覆盖 .env/.env.*、密钥/证书、导出、归档、认证配置；工作流使用 GitHub 临时 token，不是硬编码密码。没有新建不必要的 .env.example。此次是启发式扫描，不能覆盖所有编码/高熵变种；没有 `.git`，不能判断敏感文件是否曾进入版本控制。若以后发现已泄露密钥，应先到平台撤销并重新生成，再清理 Git 历史；删除代码不足以撤销泄露凭据。

## 7. 待开发者决定与剩余风险

- **D01 CI 上游依赖：** 推荐保留固定 SHA，先使用本地安装包，等待含修复的官方 checkout；若必须立即 CI 发布，需批准改造 checkout 流程。未替换 Action、未触发远端发布。
- **R01 无痕授权：** 现有产品允许在没有无痕扩展权限时直接打开无痕窗口，后续跳转不受扩展保证。选项 A 保留便捷行为（本轮保持）；B 无授权时明确阻止打开无痕窗口，用户先设置权限（更严格，改变现有行为）。建议若目标是强制每跳保护，采用 B；未经同意不改。
- **R03 网址保密：** 网址保存为本地规则、备份/导出含完整参数；普通跳转临时状态含 URL，确认页地址片段也可能被浏览器历史、其他高权限扩展或本地进程看到。保持精确匹配语义，避免保存含登录票据的网址；如需敏感参数脱敏/禁止永久保存，必须定义参数规则和误判处理，不擅自删改 URL。当前浏览器 DNR 原生 URL 规则也不可能仅靠 UI 加密做到完整保密。
- **R02 权限：** 全 HTTP/HTTPS 是全局访问保护、浮动备注所需；减少到特定站点会改变核心功能；可选 webRequest 保持。网页可诱导打开公开确认页，但授权仍由当前来源、名单和用户操作校验。不要把全网站权限扩大成读 Cookie、请求正文或认证信息。
- **R04/R08 网络边界：** 现有 DNR 针对 main_frame HTTP(S)，25 秒临时规则以 tab + URL 限定，并有导航事件、定时及故障隔离清理；不可保证 Chrome worker 暂停时严格到秒的失效，SPA history 检查发生在事件后，缓存/Service Worker/片段导航/非 HTTP/子资源/POST 重放行为需真实验证。不修改这些既定行为；不要宣称系统级防火墙。Chromium 的 webNavigation 对扩展 scheme 有过滤条件，现有依赖确认页提交事件的归组可能出现版本相关漏识别；本轮只保障安全校验，不改此前已正常的归组业务，真实浏览器需验收。
- **R05/R06/R07：** Chrome 存储隔离异常时应提示并重载扩展，不主动删用户名单；网页上的浮动备注不是可信身份凭证；建议远端开启发布标签保护、限制 workflow 修改与 release 权限、使用不可变发布（以实际 GitHub 仓库设置为准）。旧的无痕诊断若需要清理，可使用现有清除记录功能（会清除所有诊断记录）。
- **R09：** 本地测试 Node 版本不是当前补丁版。开发机和 CI 应使用仍受支持的最新安全补丁，Chrome 也需保持更新。未替用户改系统工具链，远端 runner 实际工具版本无法确认。

### 7.1 额外需要确认的兼容取舍

严格拒绝缺少 documentId 的确认消息可进一步缩小 S01 剩余窗口，但可能破坏现有浏览器兼容路径。建议先在真实 Chrome 116+ 验证实际消息字段后决定，不在本轮更改；不把 isTrusted 或页面 ID 当作对已被攻陷的扩展上下文的完整安全边界。全部待决定项目保持原行为，未删除功能、扩大权限、升级第三方或轮换任何密钥。

## 8. 验证与发布

最终构建的测试输出见源码内 `SECURITY_REAUDIT_TEST_RESULTS_1.0.3.txt`。使用原有全部 17 个脚本以及新增的安全断言；构建以项目原有 git archive 文件清单打包，检查 ZIP 完整性、内容及 manifest 文件一致性。未运行远端 GitHub 发布。真实 Chrome 管理策略阻止加载扩展，模拟测试不能代替真实 DNR、runtime.getContexts、无痕和视觉验收。

建议本地验收：覆盖原安装目录、在 chrome://extensions/ 重载、关闭旧确认页、检查构建 1.0.3-r20261206.10，分别测试普通/长 URL、单次访问、加入白名单并继续、黑名单、Google 多跳、刷新确认页、无痕两种授权状态、名单导入导出与现有 UI。不需卸载或清除用户名单。若无法打开，记录构建号及故障信息，不发送含登录票据的完整 URL。

### 8.1 本轮实际结果（非上轮报告复用）

| 验证 | 结果 |
|---|---|
| 原有全部 17 个 Node 测试脚本 | 17 个通过，0 个失败，全部退出码 0；两轮执行 |
| 11 个生产 JS + 17 个测试 JS 语法检查 | 28/28 通过 |
| S06 JSON 导入正常/异常 URL | 通过 |
| S07 真实与合成 Teams 操作 | 通过 |
| S08 动态备注及静态输入属性 | 通过 |
| S09 无痕访问不记录共享缓存 | 通过 |
| HTTP 301/302/303/307/308 本地服务器及模拟 DNR | 通过（非真实浏览器 DNR） |
| 正常/长网址、原生白名单、黑名单优先、临时规则、文档绑定、连续跳转、分组、权限撤销 | 原测试通过 |
| 名单管理、UI 组合、备注、Teams、Profile、失败回滚、发布标签及构建白名单 | 原测试通过 |
| 本地安装包构建 | git archive 按原工作流 25 文件白名单打包、ZIP CRC 和文件内容逐字节核验通过 |
| 真实 Chrome、线上 CI、历史 Git 密钥及全量上游机器扫描 | 待确认，原因见第 1 节 |

具体测试输出及退出码随源码交付。没有运行真实外部广告链接，没有修改用户电脑或远端仓库。安装包 SHA-256：`d17e49747919ac8b48cffb6c68c4294e27e9a5868f4dab29e38ca9551dab32d5`。

## 9. 复审结论与后续顺序

1. 本地扩展：可以交付人工验收。没有确认本地 High/Critical 漏洞，但本报告不是无漏洞保证。
2. 先进行真实 Chrome 验收（重点确认文档绑定、跳转与无痕），再替换日常使用版本；保留旧包作为回退，不清除用户数据。
3. GitHub CI 暂缓公开发布，优先决定 D01；未擅自停用或改变现有 workflow。
4. 对 R01/R03 由开发者选择安全边界；R02/R04/R05/R06/R07/R08/R09 按条件继续验证。补做实际仓库历史凭据扫描、远端 runner 及固定 Action 全量依赖扫描。没有确认的数据或漏洞状态一律标为待确认。
