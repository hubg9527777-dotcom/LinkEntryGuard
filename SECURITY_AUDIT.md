> 追加说明（1.0.3-r20261206.2）：下文为上一构建的完整审计记录，不等同于本次新代码的完整独立审计。原生白名单与事务阻断的针对性安全复核及测试见 `NATIVE_WHITELIST_FIX_1.0.3.md` 和 `TEST_RESULTS_1.0.3.txt`。

# LinkEntryGuard 1.0.3 安全复审报告

- 日期：2026-12-06；内部构建 `1.0.3-r20261206.1`。
- 基线：`LinkEntryGuard_1.0.2_WhitelistFix_Source.zip`（61个文件），非用户 Mac 实际目录或 Git 历史。
- 结论：完成静态源码复核、模式扫描、可安全实施的加固及自动化验证；是待实机验收的发布候选，不是无漏洞认证。
- 产品版本依开发者明确要求升至并固定为 **1.0.3**；既有 1.0.2 历史文档保留。未改变名单访问次数策略、权限、存储键、数据模式或扩展身份，未推送 GitHub。

## 1. 范围与依赖清单

原生 JavaScript、HTML、CSS，Chrome Manifest V3；Service Worker、DNR 静态/动态/会话规则。无 npm/Python/Go/Rust/Java 等依赖清单或锁文件，无第三方扩展运行包；npm audit 等无项目依赖图可审计。Chrome 最低版本116为 API 兼容性下限，不是安全推荐版本，应使用当前受支持并打补丁的 Chrome。

唯一外部 Action：`actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1`（官方 v7.0.1），两个 job 各引用一次，固定完整 SHA，`persist-credentials: false`。官方发布页及提交页确认版本和签名提交；项目安全页未列出公告。对 GitHub Advisory Database、OSV 和 NVD 进行了针对该名称的网页检索，未找到明确适用于该固定版本及当前工作流的 Critical/High 公告；命中的第三方 PR 工作流问题不能归为 Checkout 自身漏洞。不能将检索无命中当作数据库完整扫描。尝试获取固定提交的上游 package.json 和 package-lock.json，均未能取得，故其内部直接/间接版本和逐包漏洞 **待确认**。不虚构依赖清单或 CVE。官方仓库正常维护，无仿冒迹象。

构建工具：本地 Node v22.16.0、Git 2.47.3、Bash、jq、zip/unzip；GitHub runner `ubuntu-24.04` 的实际软件版本由远程执行决定，待确认。Node 22 属 LTS，但此本地补丁版本旧于官方 2026-11-11 安全版本 v22.23.5，公开安全修复包含 HTTP/2 问题。本项目仅运行本地 JS、文件及模拟 API 测试，不建立 HTTP/2 服务；未证实该漏洞在本测试路径可利用。建议在维护者机器使用当前已发布的同系列安全更新（截至本日 v22.23.5 或后续已发布修订），并关注官方预告的 12 月 9 日更新。未更改容器系统工具或宣称重新测试于新 Node。GitHub runner 及其预装工具应持续更新。新增发布校验使用 runner 预装 jq；无新增扩展运行依赖或 Action。

## 2. 问题清单（行号为修订版）

| 编号 | 类别 | 级别 | 位置 | 状态 |
|---|---|---|---|---|
| A01 | 代码 | Low | background.js:373–384, 787–794 | 已加固 |
| A02 | 代码 | Low | background.js:574–598 | 已修复 |
| A03 | 代码 | Low | background.js:629–633, 705–709 | 已加固 |
| A04 | 代码/CI | Medium | .github/workflows/release.yml:72–88 | 已加固 |
| D01 | 依赖/开发环境 | Medium | 本地 Node v22.16.0；runner 工具版本 | 建议关注，补丁待环境维护者落实 |
| R01 | 代码/隐私 | Medium | background.js:274–284, confirm.js:10–19 | 待开发者决定 |
| R02 | 代码/授权边界 | Medium | background.js:429–547, 752–780 | 待开发者决定 |
| R03 | 代码/访问边界 | Medium | background.js:629–665, manifest.json | 建议关注 |
| R04 | 代码/可用性 | Low | background.js:498–547, list-quick.js:73–75 | 建议关注 |
| R05 | 代码/CI | Low | .github/workflows/release.yml:78–95 | 建议关注 |
| R06 | 代码/隐私 | Low | background.js:43–59, floating-label.js | 建议关注 |

本轮实际修复/加固：1 Medium、3 Low；未发现可由当前证据证实的 Critical/High 项目漏洞。表中的未决风险是独立统计，不能写成全部修复。环境工具的公开漏洞严重度与项目上下文评级不同。

## 3. 具体修改与条件

**A01：后台健康检查并发一致性。** 原先全局规则修复在队列之外，临时权限清理及名单同步分两次进入队列。并发状态查询/名单编辑可能观察到不同阶段的状态，导致瞬时状态不一致；不是已证实远程绕过。修订将全局、会话、名单核验集中于同一个 `runRules` 串行任务，初始化复用该路径。新增挂起健康检查并发测试，验证其间后续规则任务不得插队。已有异常撤销和紧急规则保持。

**A02：过期确认页面的名单读取。** 原入口只比较 `tab.url`，未校验 `pendingUrl`；排队后标签也可能已改变。用户在后台读取期间导航至其他页时，旧页面可能显示已失效的名单状态；实际放行本来还有独立校验。现在入口及串行读取前后均使用 `assertCurrentTab`，名单修改继续使用已有的 sourceCheck。测试 pendingUrl 场景拒绝旧读取和写入。

**A03：后台入口网址长度一致性。** 确认 UI 已拒绝超过1600字符的 URL，普通放行也有限制，但未授权无痕运行的直接创建分支没有相同入口校验。只有受信任扩展页面消息或错误前端才可触发，不是外部网页可直接调用的接口。两个打开消息统一早期拒绝超长 URL；测试包含无痕未授权状态，不创建窗口或导航。未改变原 UI 允许的网址范围。

**A04：发布标签与打包源码一致性。** `gh release create --verify-tag` 仅保证标签存在；如果有仓库标签写权限的人或其他发布流程在打包后移动标签，可能将旧源码包挂到新提交的同名 Release。发布前重新查询远程 Git ref，支持轻量和附注标签（有界解引用），检查最终 commit 与实际打包 HEAD 相同，否则拒绝。另核对 manifest 版本。保留固定 Action SHA、只读 verify/写权限 release 分离、显式安装包清单。新增 shell mock 测试：正常、附注、移动、缺失、错误版本。API 检查与创建 Release 仍不是原子操作（R05），推荐保护标签/不可变 Release；不擅自修改仓库设置。

## 4. 逐文件/模块复核摘要

| 文件 | 检查及结果 |
|---|---|
| manifest.json | MV3、最小兼容版本、仅 HTTP(S) 广泛主机权限；为全局导航保护及悬浮标签所需，未扩大。无 externally_connectable、无 nativeMessaging、无 file:// 权限。仅 confirm.html 对 HTTP(S) 可访问；后台仍校验顶层发送者。 |
| rules/failsafe.json | 静态主文档阻断，低于动态确认；异常时紧急规则高于精确放行。 |
| background.js | 消息发送者、frameId、目标 URL、版本协议、存储隔离、名单事务/回滚、精确规则及读回、撤销、SPA 黑名单、日志域名及右键短期令牌；A01–A03。 |
| policy.js | HTTP(S)、用户凭据、精确/目录/同源、正则转义、黑名单优先；片段不进入网络匹配。 |
| list-tools.js | 本地文本补全，拒绝危险协议，JSON 格式/上限/重复规则；导入不执行代码，冲突保留原规则。 |
| ui-transport.js | 固定构建协议、读重试、写不自动重放；请求超时不是后台取消。 |
| confirm.js / confirm.html / confirm.css | 顶层窗口检查、URL 纯文本、按钮状态、重试、目标片段变化；隐私残余 R01。 |
| list-quick.js | 黑白名单状态、匹配快照、自动打开、编辑和重试；不恢复次数限制。 |
| lists.js / lists.html / lists.css | 本地导入、预览、导出、撤销、选择、编辑、单行长网址提示、文本 DOM sink；名单含敏感参数的隐私风险仍需用户注意。 |
| popup.js / popup.html / popup.css | 本地备注、状态和最近日志，脱敏诊断；界面状态非真实网络成功证明。 |
| floating-label.js | closed shadow、受信任事件入口、限次 DOM 恢复；网页仍可覆盖/仿冒视觉内容，重要判断以原生弹窗为准。 |
| teams-guard.js | 专用捕获阻断、右键复制、消息来源限制；不宣称阻止所有非标准脚本导航。 |
| page-click-guard.js | 兼容占位，不注入或抢占普通网站点击。 |
| icons/* | 4 PNG 与 1 SVG；SVG 无脚本或远程引用；PNG 静态资源，未进行专门隐写取证。 |
| .github/workflows/release.yml | tag push、版本校验、固定 SHA、非 PR 特权触发、权限隔离、无直接表达式插入 shell、明确打包清单；A04。 |
| .gitignore | 忽略 .env、密钥、凭据、导出名单、ZIP、dist 等；无法保护此前已经跟踪的文件。 |
| tests/*.js | 17组本地模拟脚本；fixture URL/Token 为测试数据，无真实凭据；检查静态、消息、隐私、异常、连续导航、界面及 CI。 |
| README、CHANGELOG、历史审计/测试/修复文档 | 作为历史资料保留，扫描凭据；以本报告和新测试记录为当前结论。 |

注入、XSS、动态代码、远程脚本、路径穿越、CSRF/SSRF、CORS、认证绕过、密钥、弱加密、TLS 检查：项目无服务器数据库、命令执行入口、网络上传逻辑、远程代码或本地原生 IPC；未发现对应可证实漏洞。扩展特权消息和导航重定向不是传统 Web 服务接口，已按实际信任边界检查。JSON 导入为数据而非代码；发布 ZIP 只从显式 Git 跟踪文件生成，不解压用户上传档案。不存在需要配置的应用端密钥，故不创建无用的 .env.example。

## 5. 凭据扫描

扫描源码、测试、示例、历史文档、配置、静态资源；本轮报告写入前共64文件（60 UTF-8文本，4 PNG）。使用常见 GitHub token、AWS key、Google key、API key、JWT、私钥、Webhook、URL 用户凭据与敏感赋值模式。只匹配 `tests/confirm-integration.js:272`、`tests/list-tools.js:8,25` 三个故意构造的无效凭据 URL 样例；未发现真实硬编码凭据。此为模式扫描，非完整熵分析/隐写检测；本环境无 gitleaks。源 ZIP 不含 .git，历史提交、远端仓库和用户本机私人名单均未审计。已提交过的凭据必须在对应平台撤销/轮换，单纯删除不够。

## 6. 未决风险、方案和建议

- R01：完整 URL fragment 用于 DNR 重定向确认页，可能出现在历史或诊断环境；存储名单/导出可包含 URL 查询参数。选择保留（现有行为、推荐暂时保留并避免敏感 URL 入名单），或设计令牌化替代并验证 MV3 请求前机制。不能承诺无敏感 URL 泄露。
- R02：精确、标签级 session allow 并非原子单次许可；后台休眠时定时清理不保证实时，重启后孤儿规则由后台清理；Chrome 同时拒绝撤销与紧急阻断时无法确保 fail closed。维持现有策略（推荐），或采用更严格的受管浏览器/网络层方案（会改变部署）。不要扩大成全标签或整个同源临时放行。
- R03：无痕未授权时后续网页不受扩展保护；DNR 不覆盖所有 Service Worker/CacheStorage、特殊协议或纯客户端导航；POST 请求重建可能改变方法/上下文。保留当前用户明确认可的行为，或强制无痕运行授权（业务改变，需同意）。主机广权限是功能必要条件，收窄会改变全局保护。
- R04：白名单已取消固定次数限制，真正的重定向环可能持续，浏览器可自行终止或用户关闭标签。不是访问权限绕过；建议以后仅对可验证的程序异常做处理，不恢复按次数暂停。Facebook checkpoint、Muse 登录流程仍由网站自身控制，未在本环境验证。
- R05：发布前远端标签检查仍存在检查与使用之间的窗口。建议保护 v* 标签、启用适当的仓库规则/不可变发布、限制发布写权限，保留历史版本；未擅自更改远程配置。
- R06：若 storage.local 受信任上下文隔离 API 失败，程序停止访问/写日志并尝试删除既往日志，不擅自清除用户名单或备份；旧存储未必已隔离。悬浮名称显示是网页层 UI 而非身份认证。建议保持 Chrome 更新、发生隔离异常停止使用并排查，不通过本地文件读取个人资料。
- D01：开发工具补丁应由维护者环境更新；Checkout 上游锁文件和间接依赖完整扫描待确认。没有发现需要立刻变更产品依赖大版本的证据。无需为此擅自升级产品或重装系统。

## 7. 验证与交付

基线16组均通过；修订后17/17组通过，全部 JS 语法检查通过，YAML解析及各 shell 片段语法检查通过。连续导航回归：同一标签25次同一白名单 URL、25次不同白名单 URL，原阈值内均通过；仍按精确规则放行并撤销，黑名单优先，未授权网址不自动打开。新增回归覆盖 A01–A04。权限比较显示 manifest 仅 version/version_name 变化。见 TEST_RESULTS_1.0.3.txt。

真实 Chrome：本容器策略文件明确包含 ExtensionInstallBlocklist=*、IncognitoModeAvailability=1、URLBlocklist=*；未绕过管理策略，未进行真实扩展安装验收。远端 Actions 未执行；用户真实 Facebook/Muse/Teams 测试及多 Profile 验证待确认。安装包采用工作流同一 Git archive 文件清单在临时仓库构建。源码包不含 .git，不影响远端历史。待验收后使用新标签 v1.0.3，无需删除旧 v1.0.2。

## 8. 官方参考（2026-12-06 查询）

- https://github.com/actions/checkout/releases/tag/v7.0.1
- https://github.com/actions/checkout/commit/3d3c42e5aac5ba805825da76410c181273ba90b1
- https://github.com/actions/checkout/security
- https://github.com/advisories 、https://osv.dev/ 、https://nvd.nist.gov/ （网页检索，非完整数据库导出）
- https://developer.chrome.com/docs/extensions/reference/api/declarativeNetRequest
- https://nodejs.org/en/about/previous-releases
- https://nodejs.org/en/blog/release/v22.23.5/
- https://nodejs.org/en/blog/vulnerability/december-2026-security-releases （未来安全更新预告，非已发布版本）
