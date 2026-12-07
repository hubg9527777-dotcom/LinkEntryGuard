# LinkEntryGuard 1.0.3 — 安全审核、产品交互与功能防退化报告（R12）

审核日期：2026-12-06。基准：RedirectRestore 源码（R11）；交付构建：1.0.3-r20261206.12。产品版本保持 1.0.3。

## 1. 项目概况、范围及方法

输入 ZIP 77 个文件，原生 JavaScript（11 个生产脚本、2121 行）、HTML、CSS、Manifest V3、DNR 兜底规则、17 个 Node 测试脚本、1 个 GitHub Actions 工作流、图标和历史文档。无 npm/Python/Go/Rust 等第三方运行库，无包管理清单和锁文件；本地直接与间接第三方运行依赖均为 0。Node 标准库用于测试；Git、Bash、Node、zip/unzip、jq、gh 用于构建和发布。唯一外部直接构建 Action 是 actions/checkout（两处相同引用）。

方法：对照 R11 实际 ZIP，审查生产脚本、HTML、权限声明、DNR、工作流与测试；静态危险 API 和密钥模式检查；本地全部测试与语法检查；在线核对官方权限文档、固定提交的上游包清单、关键安全公告；检查归档路径与逐字节一致性。历史报告保留，不把历史结论冒充新扫描。尚未完成远端历史/实际 CI、上游完整依赖机器扫描及真实 Chrome 验收。

## 2. 问题汇总（严重度为场景评估，不是 CVSS）

| 编号 | 类别 | 严重级别 | 位置（R12） | 状态 |
|---|---|---|---|---|
| U01 | 代码/交互 | Low | manifest.json:8–16; confirm.html:10; list-quick.js:9–38,160; lists.html:1; lists.js:8–20 | 已修复：首次额外授权与重复设置入口；删除后遗留的旧刷新判断已修复 |
| P01 | 代码/权限 | Medium | manifest.json:8–16; background.js:295–314 | 已按开发者批准调整：webRequest 成为必要权限；观察范围不扩大，原权限可单独拒绝的能力不再提供 |
| S01 | 代码 | Medium | background.js:720–734,739–805,806–895 | 历史修复复核：当前确认文档绑定 |
| S02 | 代码 | Medium | background.js:145–230,252–294,486–497,739–805 | 历史修复复核：无痕临时隔离，不自动归组、不新增持久访问日志 |
| S03 | 代码 | Low | confirm.js:27–31,65–66 | 历史修复复核：真实点击校验 |
| S04 | 代码 | Low | confirm.html:11; popup.html; lists.html:1 | 历史加固保留：输入隐私属性 |
| S05 | 代码 | Low | background.js:875–890 | 历史修复保留：诊断消息网址验证 |
| S06 | 代码 | Medium | list-tools.js:44–57 | 历史修复复核：异常导入网址拒绝 |
| S07 | 代码 | Low | teams-guard.js:80–84 | 历史修复复核：网页合成点击不写入访问记录 |
| S08 | 代码 | Low | floating-label.js:87; lists.html:1 | 历史加固保留：动态备注、搜索、批量输入隐私 |
| S09 | 代码 | Low | background.js:778–782 | 历史修复复核：无痕不进入共享域名缓存 |
| D01 | 依赖 | High（上游公告；本项目可利用性待确认） | .github/workflows/release.yml:21,49 | 待开发者决定：undici 6.27.0 安全公告 |
| R01 | 代码 | Medium | background.js:900–967 | 待决定：未授权无痕扩展时，后续跳转无法保证保护 |
| R02 | 代码 | Medium | manifest.json:8–70; background.js:145–314 | 建议关注：全网站权限和默认观察范围；用户已同意必要权限 |
| R03 | 代码 | Medium | policy.js:27–81; list-tools.js:17–57; lists.js:113; background.js:149–175,400–485 | 待决定：完整网址、本地备份和导出可能含敏感参数 |
| R04 | 代码 | Medium | background.js:633–805,1021–1085 | 建议关注：临时放行清理时间窗、Chrome API 失败和跨事件事务边界 |
| R05 | 代码 | Medium | background.js:48–62,321–330,486–497 | 建议关注：存储隔离 API 失败时旧数据和浏览器自身记录不一定可清理 |
| R06 | 代码 | Low | floating-label.js:1–187 | 建议关注：网页可以模仿悬浮备注；非可信身份标记 |
| R07 | 代码 | Low | .github/workflows/release.yml:70–94 | 建议关注：标签并发修改剩余窗口、远端保护规则待确认 |
| R08 | 代码 | Medium | background.js:177–230,1027–1067 | 待验证：浏览器实际事件时序、跨标签/客户端跳转与缓存过期 |
| R09 | 依赖 | Medium | 本地构建环境 | 建议关注：Node v22.16.0 不应作为生产安全基准，远端工具版本待确认 |
| R10 | 代码 | Low | popup.js:15–49,70–74 | 建议关注：部分设置/清日志 UI 事件未显式检查 isTrusted；需已能执行可信扩展页面脚本，未确认外部网页可达 |
| K01 | 密钥 | Low（扫描结论；非已确认漏洞） | 全输入源码、产物 | 建议关注：未发现真实硬编码密钥，历史提交待确认 |

本轮没有新增已确认的本地 Critical/High 漏洞。U01 是交互缺陷，不应计为高危安全漏洞；P01 是已授权的权限调整，不是漏洞修复。九项历史安全加固继续保留。未发现需要立即改动原有授权策略的新确定漏洞。D01 尚未解决。

## 3. 依赖漏洞与供应链

### 3.1 直接依赖

运行时 0；项目工作流直接构建依赖 1：GitHub 官方 actions/checkout v7.0.1，固定 SHA `3d3c42e5aac5ba805825da76410c181273ba90b1`。官方包清单与固定锁文件重新打开，锁文件原始行 7815–7822 确认 undici 6.27.0；直接上游包及网络依赖行 46–129；Octokit 请求相关行 1397–1470。下表是关键上游版本清单（部分非关键条目沿用同一不可变提交的 R10 核验结果，未逐项重新展开锁文件）。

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


本轮实际检索了上述核心包、Octokit 网络包、semver、tunnel 及若干辅助包的公开公告；对 openapi-types、types、plugin-rest-endpoint-methods 等未取得完整独立检索结果，标为待确认。除 D01 外，当前查询未确认适用于上述版本的其他 High/Critical 公告，不等同零漏洞。tunnel 0.0.6 长期未更新，未确认正式 EOL；其余包维护状态及上游开发依赖完整清单、所有版本逐个 OSV/NVD 扫描待确认。无本地仿冒包；上游包来源需继续以锁文件/完整 SHA 和官方仓库验证。

本地 npm audit --offline --ignore-scripts --json 实际返回 ENOLOCK，项目无 npm 锁文件；不能声称 npm audit 通过。OSV Scanner/Gitleaks 未安装。未擅自生成无意义的 npm 依赖或修改上游已打包代码。

### 3.2 D01 已知公告

| 官方公告 | 利用条件/影响摘要 | 6.x 修复版本 |
|---|---|---|
| GHSA-2m5v-pch6-74hx | 特定 TLS 配置下验证绕过 | 6.29.1 |
| GHSA-xjj6-f33q-929c | 攻击者控制响应的异常 content-encoding，导致进程异常 | 6.29.1 |
| GHSA-qrxm-fqhp-jwvm | TLS 1.2 特制证书重新协商，导致进程终止 | 6.29.1 |
| GHSA-fgj4-8x8v-fqhm | 特定跨源跳转 TLS 名称复用 | 6.29.2 |
| GHSA-h5rf-4xrf-76mc | 特制 HTTP/1.1 响应触发解析异常 | 6.29.2 |
| GHSA-5p8q-mfqp-v63m | 特定代理配置丢失目标 TLS 设置 | 6.29.2 |
| GHSA-4qv8-2p9j-2685 | EventSource 解析无界内存（Medium） | 6.29.1 |

上游工作流使用 Git checkout，存在 REST 回退和 API 辅助路径；没有显式自定义 TLS 回调、代理地址或关闭证书检查。是否命中受影响调用、具体代理配置、发布 runner 可利用性均待确认。风险限于 CI，不进入扩展安装包。官方 checkout 发布页本次显示 v7.0.1，尚未核实包含补丁的正式版本；不应在本项目创建 overrides 试图修改上游 bundle。建议暂缓公开 CI 发布，核实官方修复后再固定新 SHA；如必须立即发布，待开发者同意后审计替代 checkout 流程。可使用本地独立安装包测试。

来源（2026-12-06）：
- [固定提交 package.json](https://github.com/actions/checkout/blob/3d3c42e5aac5ba805825da76410c181273ba90b1/package.json)、[锁文件原文](https://raw.githubusercontent.com/actions/checkout/3d3c42e5aac5ba805825da76410c181273ba90b1/package-lock.json)、[官方发布记录](https://github.com/actions/checkout/releases)、[官方安全页](https://github.com/actions/toolkit/security)。
- [Undici 公告](https://github.com/nodejs/undici/security/advisories)、[发布记录](https://github.com/nodejs/undici/releases)、[OSV GHSA-xjj6-f33q-929c](https://osv.dev/vulnerability/GHSA-xjj6-f33q-929c)（对应 CVE-2026-109869）；[NVD](https://nvd.nist.gov/vuln/detail/CVE-2026-109869) 本轮未取得可读正文，交叉核查未完成。
- [GHSA-2m5v-pch6-74hx](https://github.com/nodejs/undici/security/advisories/GHSA-2m5v-pch6-74hx)
- [GHSA-xjj6-f33q-929c](https://github.com/nodejs/undici/security/advisories/GHSA-xjj6-f33q-929c)
- [GHSA-qrxm-fqhp-jwvm](https://github.com/nodejs/undici/security/advisories/GHSA-qrxm-fqhp-jwvm)
- [GHSA-fgj4-8x8v-fqhm](https://github.com/nodejs/undici/security/advisories/GHSA-fgj4-8x8v-fqhm)
- [GHSA-h5rf-4xrf-76mc](https://github.com/nodejs/undici/security/advisories/GHSA-h5rf-4xrf-76mc)
- [GHSA-5p8q-mfqp-v63m](https://github.com/nodejs/undici/security/advisories/GHSA-5p8q-mfqp-v63m)
- [GHSA-4qv8-2p9j-2685](https://github.com/nodejs/undici/security/advisories/GHSA-4qv8-2p9j-2685)

## 4. 逐文件代码审核及安全边界

| 文件 | 审核重点、结果 |
|---|---|
| manifest.json | MV3；仅 confirm.html 对 HTTP(S) 页面公开；无 externally_connectable、无 remote code；新增必要 webRequest 一项（由 optional 转入），无 cookies、webRequestBlocking、scripting、debugger/history 权限；host_permissions 不变。全站权限仍是功能必要的广泛权限。 |
| background.js | 消息核对 extension ID、页面路径、frameId、活动文档/目标；读写锁、快照对比、DNR barrier、黑名单优先、临时规则回读清理；日志仅域名，私密分区、短期缓存；事件 filter 限制 main_frame；未发现观察器授权新网址。已有 API 失败、事件顺序、缺失 documentId 的兼容风险保留。 |
| policy.js | HTTP(S)、无用户名密码、长度限制、显式目录、精确匹配和正则转义、长 URL 元字符限制；组信息不参与匹配。保持原样。 |
| list-tools.js | JSON 解析、2MB/300 条限制、异常 URL 导入拒绝、重复和冲突检查、组 ID 验证；不执行文件内容。保持原样。 |
| confirm.js / confirm.html / confirm.css | 当前页与 hash 绑定、嵌入拒绝、真实点击、错误反馈，动态文本用 textContent；保留打开、无痕、取消、诊断及安全提示。仅 HTML 按钮去冗余/改名称，JS 和核心样式不变。 |
| list-quick.js | 读写状态、单按钮新增/更新保存继续、较宽白名单确认、真实点击；取消权限申请 UI；保留跳转层级、来源、入口、分组数量、冲突、未知来源。 |
| lists.js / lists.html / lists.css | 文本 DOM、导入预览、批量确认、导出本地 Blob、撤销与分组；移除权限开关，不删其他功能；网址检测仅改名称。 |
| popup.js / popup.html / popup.css | 状态、备注设置、诊断和清除；无危险 HTML 插入。R10 低风险合成事件防御建议，非已证实外部漏洞；未改原设置行为。 |
| floating-label.js | 文字节点显示、真实编辑和拖动、限制位置；内容脚本不会接收名单和原始历史。网页可仿造备注（R06）。 |
| teams-guard.js | Teams 地址/事件判断，网页合成事件仍可被阻止但不写假日志；保持原样。 |
| page-click-guard.js | 原普通网页点击保护兼容占位（已退休），未重新启用。 |
| ui-transport.js | 构建版本核对、读请求有限重试，写不自动重试；只更新内部构建编号。 |
| rules/failsafe.json | 静态 DNR 兜底未改；动态规则验证由后台执行。 |
| .github/workflows/release.yml | 完整 SHA、tag 严格格式、verify 只读/release 写权限、persist-credentials:false、固定文件归档、远端 tag 复核；无 pull_request_target；D01 与标签并发风险保留。 |
| .gitignore / tests / 文档 / 图标 | 忽略敏感配置及本地导出；测试使用虚拟网址；生产图标未改；历史报告不作为新扫描证据。 |

其他检查项：项目无 SQL/NoSQL、后端鉴权/CORS、服务端 SSRF、桌面 IPC、移动 WebView 或文件解压执行功能，此类场景不适用。浏览器导航至用户授权 HTTP(S) 网址是预期功能，不应把它直接称为开放重定向漏洞；公开确认页不得替代授权。未发现生产脚本 eval/new Function、innerHTML 赋值、远程脚本加载、fetch/XHR/WebSocket 上传记录、系统命令执行、TLS 校验禁用、硬编码加密密钥/IV。JSON 导入不执行脚本；归档路径另行验证。消息来源校验不等于抵御已取得扩展自身代码执行能力的攻击者。未做真实攻击渗透测试。

### 4.1 本轮实际修改、原因和利用条件

- U01：原先新用户需要在确认页点击开启，并可在名单管理再次切换；用户要求默认启动，故删除两个入口、临时拒绝标记及申请/移除权限的 UI 代码。首次测试发现旧 focus handler 引用已删除变量，触发窗口焦点时可令刷新异常；已移除该条件并复测。属于 Low 可用性缺陷，非越权。若 API 不可用仍显示说明，黑白名单继续按现有规则处理。
- P01：将原可选 webRequest 移入必要 permissions，安装/更新交由浏览器授权。浏览器可限制站点访问；升级是否显示授权警告取决于浏览器现有授权及规则，不保证无提示。观察器同步注册，保留权限变化防御路径和缓存清理；没有 blocking/headers/body options。默认启用会观察更多正常使用期间的主页面重定向，属经同意的隐私取舍。不会因为同域名或同标签页就直接授权任何网站。
- UI 文案：在当前浏览器打开 → 仅打开这一次（悬停解释不新增白名单）；网址匹配检测（高级）→ 检查网址是否会被拦截。保留保护性确认、源网址、层级和完整跳转详情。删除 CSS 中无用的旧设置样式。依据 [NN/g 十项可用性原则](https://www.nngroup.com/articles/ten-usability-heuristics/) 减少无用操作而非删减有用信息。
- 构建编号同步至 R12；README 更新新授权流程、纠正过期构建编号和无痕说明；原有版本号和发布文件清单保持不变。
- 测试调整仅替换开发者明确批准取消的可选授权/文字断言，补充后台启动自动注册、过滤参数、重复权限事件不重复注册、两页均无旧按钮、保留主要按钮及信息、不可用时明确说明且不改变黑白名单判断。未删除原有白名单、黑名单、关联层级、安全与隐私的功能断言。

Chrome 官方参考：[webRequest](https://developer.chrome.com/docs/extensions/reference/api/webRequest)、[权限声明](https://developer.chrome.com/docs/extensions/develop/concepts/declare-permissions)、[权限警告](https://developer.chrome.com/docs/extensions/develop/concepts/permission-warnings)、[storage](https://developer.chrome.com/docs/extensions/reference/api/storage)。

## 5. 密钥与凭据泄露

实际对输入及修改后的文本/可解码文件使用私钥标记、GitHub token/PAT、AWS key、Google key、OpenAI key、JWT、常见 webhook、URL 内用户名密码、常见明文密码/key 赋值模式扫描。命中 4 处，均为测试使用的 u:p@example.test/list.example 模拟网址：tests/list-tools.js:8,25,60；tests/confirm-integration.js:281。未发现可确认真实密钥。无 .env 文件、无密钥配置或密码读取需求；因此不额外增加 .env.example。.gitignore 已忽略 .env/.env.*、私钥/证书、credentials.json、secrets.json、导出名单等；无 .git 历史，无法验证过去是否追踪或提交过秘密。模式扫描无法发现所有高熵自定义凭据或隐写，不宣称绝对无泄露。若发现真实泄露，须在对应平台立即撤销并重新生成，删除代码不足以阻止旧凭据使用。

## 6. 待开发者决定及剩余风险

| 事项 | 选项与建议 |
|---|---|
| D01 发布工具 | 保留固定提交并暂缓公开 CI 发布（推荐）；或批准替代工作流后单独审核。未修改 workflow。 |
| R01 无痕保护 | 保留现有打开方式（未授权扩展时仍可打开，但后续未受控）；或强制要求无痕授权才打开。后者会改变已有功能，待决定。 |
| R03 完整 URL | 保留精确匹配及提示（现状）；增加敏感参数提醒；或禁止持久保存疑似登录参数。后两者需明确产品政策，避免误伤登录跳转。 |
| R08 文档/导航 | 真 Chrome 验收后决定是否对缺失 documentId 严格拒绝；当前兼容行为不变。 |
| R02/R04/R05 | 持续审查所有站点权限、临时规则失败、浏览器自身历史；可选更严格策略可能改变打开体验，需单独验证。 |
| R10 | 可在下一专项统一可信 UI 事件校验（低优先）；目前没有证据表明正常网页能直接执行这些扩展设置处理器。 |

自动识别仅记录有浏览器事件证据的 HTTP 重定向；JS/meta 跳转、跨标签、Chrome 内部事件遗漏、缓存过期不保证可识别。完整 URL 在内存会话存储中短期存在，查询参数在跳转路径展示中隐藏，URL 路径仍可能含敏感内容；用户主动保存的名单及备份/导出保持完整。无痕临时数据隔离、过期/关闭/浏览器退出清理，不写持久访问日志；浏览器自身记录和用户主动保存不受此承诺覆盖。临时数据并非匿名化，不读取请求正文、Cookie 或请求头。默认观察带来的资源开销需真浏览器压测。

## 7. 实际构建、测试与功能防退化

本地 Node v22.16.0、Git 2.47.3、Chromium 144.0.7559.96。11 个生产及 17 个测试 JS 语法检查通过；17 个现有测试脚本最终均以退出码 0 正常退出（包含实际本地 HTTP 测试服务器与 DNR 模拟，非真实扩展端到端）。首轮发现两项因移除旧 UI/修改名称引起的测试失败，修正遗留引用并同步明确批准的文案断言后复跑全部通过，未以跳过测试换取通过。测试原始输出另附。

- 新安装自动注册，无需 UI 授权；只观察主页面、无额外 headers/body、权限事件不重复注册；API 不可用时仍显示原因。
- 逐跳起始/来源/层级/分组数量、无痕隔离、冲突提示、未知网址单独确认、长 URL 参数及黑名单优先、过期文档、规则失效恢复：模拟回归通过。
- 悬浮备注拖动、Teams、名单增删改查/搜索/批量/导入导出/撤销/分组、临时规则清理、版本/工作流安全：已有测试通过。
- 与 R11 逐字节比对：77 个输入文件全部保留；未删生产文件。业务核心 `policy.js`、`confirm.js`、`rules/failsafe.json`、`teams-guard.js`、`floating-label.js`、`popup.js`、`list-tools.js`、工作流均未改。`background.js` 仅构建编号及两处注释调整。host 权限不变。

修改文件清单（相对 R11；新增报告与测试记录不计入此表）：
- `README.md`
- `background.js`
- `confirm.html`
- `list-quick.js`
- `lists.css`
- `lists.html`
- `lists.js`
- `manifest.json`
- `tests/confirm-integration.js`
- `tests/confirm-page.js`
- `tests/list-quick-events.js`
- `tests/lists-manager-events.js`
- `tests/security-static.js`
- `tests/test.js`
- `tests/ui-composed.js`
- `tests/ui-transport.js`
- `ui-transport.js`

### 真实验收限制

管理策略文件明确设置 ExtensionInstallBlocklist=["*"]、IncognitoModeAvailability=1、URLBlocklist=["*"]。无法真实加载并操作 Chrome 扩展，不能宣称完成真实 Google/Facebook/Muse 跳转或视觉验收；没有实际访问用户的广告链接。远端发布未执行。上游全部依赖的机器漏洞扫描、历史提交扫描未完成。安装后建议在新 Profile 验证首次直接识别、二层跳转及原名单覆盖更新，正常/黑名单/无痕各测一次。保留必要权限和宽范围操作确认，不追求绝对无漏洞或删除所有提示。

附：源码包内保留 R9/R10 安全报告及 R11 功能恢复报告，含历史问题详细利用条件、原修复位置及历史测试依据。当前报告为 R12 复核，未完成的项目均标为待确认。
