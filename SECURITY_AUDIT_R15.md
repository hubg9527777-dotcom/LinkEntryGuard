# LinkEntryGuard 1.0.3 完整安全审核报告（R15）

审核日期：2026-12-06；构建：`1.0.3-r20261206.15`。基准：GroupUI R14 源码 ZIP。产品版本不变。本报告记录实际发现和测试，不是安全认证，也不保证不存在未知漏洞。

## 1. 项目概况与审核范围

原始源码包 83 个文件（79 个文本、4 个 PNG），包含历史报告、测试、发布流程及实际扩展文件。原生 JavaScript、HTML、CSS，Chrome Manifest V3，最低 Chrome 116；后台 Service Worker，11 个生产 JS、17 个 Node 测试脚本。无框架、无 npm/Python/其他第三方浏览器运行依赖，无 package.json、lockfile 或安装依赖步骤。唯一直接外部 CI Action 为 actions/checkout（两次调用，同一 SHA）。本地 Node v22.16.0、npm 10.9.2；CI ubuntu-24.04 的实际系统工具补丁版本待远端验证。

审查范围：生产文件、静态资源、规则、测试、文档、配置、发布工作流、安装文件清单及源码差异。已逐项审查权限、消息、URL 解析、名单匹配、临时规则、信任继承、隐私、输入和 DOM 操作。没有仓库 .git 历史；没有真实 Chrome 扩展加载和无痕验收条件（本环境管理策略 ExtensionInstallBlocklist=["*"]、IncognitoModeAvailability=1）；远端 CI 未执行。不能将模拟测试等同真实浏览器验证。

## 2. 问题汇总

| 编号 | 类别 | 严重级别 | 位置（R15） | 状态 |
|---|---|---|---|---|
| S10 | 代码 | Low | background.js:899–909,1104–1106,1200–1215 | 已修复：右键预填令牌绑定目标编辑标签页与无痕标志 |
| S11 | 代码 | Low | floating-label.js:109–141 | 已修复：拖动位置不再从网页可改的 DOM 样式取值 |
| S12（原 R10） | 代码 | Low | popup.js:25–60,83–89 | 已加固：设置、清除记录的真实事件检查 |
| S01–S09 | 代码 | Medium/Low | 历史 SECURITY_AUDIT_R9.md、SECURITY_REAUDIT_R10.md、SECURITY_AUDIT_R12.md | 保留并回归复验 |
| D01 | 依赖 | High（上游公告，项目利用性待确认） | .github/workflows/release.yml:21,49 | 待开发者决定/等待官方修复 |
| R01 | 代码 | Medium | background.js:987 附近 confirm-incognito | 待决定：未开启扩展无痕权限时保护边界 |
| R02 | 代码 | Medium | manifest.json; background.js:187–294 | 建议关注：全站权限及可信同源范围 |
| R03 | 代码 | Medium | policy.js:38–97; list-tools.js:44; background.js:467–558 | 待决定：完整网址及导出文件可能含敏感参数 |
| R04 | 代码 | Medium | background.js:739–887 | 建议关注：临时网络放行清理失败/并发窗口 |
| R05 | 代码 | Medium | background.js:48,145–175,212–219 | 建议关注：会话隔离失败及浏览器自身历史 |
| R06 | 代码 | Low | floating-label.js | 建议关注：网页能模仿悬浮备注，不是可信浏览器 UI |
| R07 | 代码 | Low | .github/workflows/release.yml:76–96 | 建议关注：发布标签检查后的竞争窗口 |
| R08 | 代码 | Medium | background.js:187–294,797–887,1143 | 待真实 Chrome 验证：事件顺序、重放、文档身份 |
| R09 | 依赖 | Medium（工具链剩余风险，非已确认漏洞） | 本地 Node/npm、CI runner | 建议关注：采用受支持最新安全补丁 |
| R11 | 代码 | Medium | policy.js:38–64; background.js:270–294 | 建议关注：同源和不透明参数不等于业务语义可信 |
| K01 | 密钥 | 待确认 | .gitignore、源码包及缺失的 .git 历史 | 未发现真实硬编码密钥；历史待确认 |

未确认新的本地 Critical/High 漏洞。风险分级是针对本项目利用条件的工程判断；D01 的 High 来自上游公告。建议关注项不等于已复现漏洞。

### 2.1 依赖漏洞与维护情况

唯一直接依赖（CI）：`actions/checkout v7.0.1`，固定完整 SHA `3d3c42e5aac5ba805825da76410c181273ba90b1`。锁文件是上游项目的，并非本地运行依赖。以下版本均对应同一固定提交的实际锁文件；本轮重新查阅主要条目，部分较小包的版本沿用同一不可变 SHA 的 R12/R13 核查。逐包进行了公开公告关键词检索，但并非全部数据库的机器化穷尽扫描。

| 包 | 实际版本 | 关系与检索结论 |
|---|---|---|
| @actions/core | 3.0.1 | checkout 直接依赖；旧 workflow command 问题不能直接认定适用本版本 |
| @actions/exec | 3.0.0 | checkout 直接依赖；未取得适用独立高危公告，待确认 |
| @actions/github | 9.1.1 | checkout 直接依赖；关注 HTTP 客户端 |
| @actions/io | 3.0.2 | checkout 直接依赖；未取得适用公告，待确认 |
| @actions/tool-cache | 4.0.0 | checkout 直接依赖；未取得适用公告，待确认 |
| @actions/http-client | 4.0.1、3.0.2 | 间接网络依赖；关注 undici |
| undici | 6.27.0 | D01，已知适用版本公告 |
| @octokit/request | 10.0.10 | 检索到旧版本公告，未确认适用于当前版本 |
| @octokit/request-error | 7.1.0 | 检索到历史公告，具体当前适用性待确认 |
| @octokit/plugin-paginate-rest | 14.0.0 | 已查旧版公告范围不含此版本；其他公告待确认 |
| @octokit/plugin-rest-endpoint-methods | 17.0.0 | 未取得适用公告，待确认 |
| @octokit/graphql | 9.0.3 | 未取得适用公告，待确认 |
| @octokit/types | 16.0.0 | 类型依赖；未取得适用公告，待确认 |
| @octokit/core | 7.0.6 | 未取得适用公告，待确认 |
| @octokit/auth-token | 6.0.0 | 未取得适用公告，待确认 |
| @octokit/endpoint | 11.0.3 | 已查旧版 9.x/10.x 公告范围不含此版本；其他公告待确认 |
| @octokit/openapi-types | 27.0.0 | 类型依赖；未取得适用公告，待确认 |
| before-after-hook | 4.0.0 | 未取得适用公告，待确认 |
| universal-user-agent | 7.0.3 | 未取得适用公告，待确认 |
| content-type | 2.0.0 | 未取得适用公告，待确认 |
| json-with-bigint | 3.5.8 | 未取得适用公告，待确认 |
| semver | 7.8.4 | 已查历史 <7.5.2 公告不适用该版本；其他公告待确认 |
| tunnel | 0.0.6 | 多年无新版本；正式停止维护声明待确认，需关注 |

无本地第三方包，未发现仿冒包迹象；上游包名来自官方固定锁文件，不代表完整供应链信誉审核。上游所有开发依赖及全部非关键间接项的逐版本机器化扫描未完成。

**本地工具实际结果：** `npm audit --offline --ignore-scripts --json` 返回 ENOLOCK（本地无 npm 锁文件）；不是零漏洞通过。无 OSV Scanner/Gitleaks；容器直接下载上游依赖时 DNS 解析失败，未生成虚构的 npm/OSV 扫描结果。使用 WebSearch 查 GHSA、官方发布、锁文件与部分 OSV；NVD 及部分 OSV 新条目未取得可读正文，交叉核验不完整。

#### D01：undici 6.27.0

| 官方公告 | 风险与必要条件概述 | 6.x 修复版本 |
|---|---|---|
| GHSA-2m5v-pch6-74hx | 特定 TLS 配置下验证选项丢失 | 6.29.1 |
| GHSA-xjj6-f33q-929c | 特制 content-encoding 响应导致进程异常；OSV 对应 CVE-2026-109869 | 6.29.1 |
| GHSA-qrxm-fqhp-jwvm | TLS 1.2 特制重新协商导致进程终止 | 6.29.1 |
| GHSA-4qv8-2p9j-2685 | EventSource 解析内存消耗（Medium） | 6.29.1 |
| GHSA-fgj4-8x8v-fqhm | 特定 request 跨源跳转及 servername 配置的 TLS 问题 | 6.29.2 |
| GHSA-h5rf-4xrf-76mc | 特定 HTTP/1.1 响应/暂停解析及连接关闭触发断言异常 | 6.29.2 |
| GHSA-5p8q-mfqp-v63m | EnvHttpProxyAgent 特定代理 TLS 配置问题 | 6.29.2 |
| GHSA-qfv9-2fjm-5p4m | 特定代理头共享时的凭据风险（Low；2026-12-04 发布记录） | 6.29.2 |

本项目只调用 checkout 获取固定提交。checkout 有 Git 及 REST 回退/API 辅助路径，可能使用上游网络库；工作流没有主动配置自定义 TLS、EventSource 或关闭证书校验。未验证 runner 的具体网络路径、代理配置或这些函数是否被调用，不能认定全部漏洞可实际利用，也不能认定不可达。6.29.2 是上述公告的修复基线，不是对该版本无其他漏洞的承诺。浏览器安装包不含 undici。官方 checkout 发布页本轮仍显示 7.0.1；未核实包含补丁的正式 checkout 版本。不能通过在本项目添加 npm overrides 修复已经打包的 Action。保持 SHA 和工作流不变。

官方资料（2026-12-06 检索；部分交叉核验待确认）：
- [checkout 固定提交](https://github.com/actions/checkout/tree/3d3c42e5aac5ba805825da76410c181273ba90b1)、[实际锁文件](https://raw.githubusercontent.com/actions/checkout/3d3c42e5aac5ba805825da76410c181273ba90b1/package-lock.json)、[发布记录](https://github.com/actions/checkout/releases)
- [Undici 官方安全公告](https://github.com/nodejs/undici/security/advisories)、[发布记录](https://github.com/nodejs/undici/releases)、[OSV GHSA-xjj6-f33q-929c](https://osv.dev/vulnerability/GHSA-xjj6-f33q-929c)、[NVD 对应条目（未取得正文）](https://nvd.nist.gov/vuln/detail/CVE-2026-109869)
- [GHSA-2m5v-pch6-74hx](https://github.com/nodejs/undici/security/advisories/GHSA-2m5v-pch6-74hx)
- [GHSA-xjj6-f33q-929c](https://github.com/nodejs/undici/security/advisories/GHSA-xjj6-f33q-929c)
- [GHSA-qrxm-fqhp-jwvm](https://github.com/nodejs/undici/security/advisories/GHSA-qrxm-fqhp-jwvm)
- [GHSA-4qv8-2p9j-2685](https://github.com/nodejs/undici/security/advisories/GHSA-4qv8-2p9j-2685)
- [GHSA-fgj4-8x8v-fqhm](https://github.com/nodejs/undici/security/advisories/GHSA-fgj4-8x8v-fqhm)
- [GHSA-h5rf-4xrf-76mc](https://github.com/nodejs/undici/security/advisories/GHSA-h5rf-4xrf-76mc)
- [GHSA-5p8q-mfqp-v63m](https://github.com/nodejs/undici/security/advisories/GHSA-5p8q-mfqp-v63m)
- [GHSA-qfv9-2fjm-5p4m](https://github.com/nodejs/undici/security/advisories/GHSA-qfv9-2fjm-5p4m)
- [Actions toolkit 安全公告](https://github.com/actions/toolkit/security/advisories)、[Octokit request 安全公告](https://github.com/octokit/request.js/security/advisories)、[GitHub Advisory Database](https://github.com/advisories)、[OSV](https://osv.dev/)、[NVD](https://nvd.nist.gov/)、[tunnel 发布信息](https://www.npmjs.com/package/tunnel)。通用数据库入口不表示所有记录均已核验。

### 2.2 逐文件及漏洞类别审查

| 生产文件或配置 | 核查结果、边界 |
|---|---|
| manifest.json | 7 项权限 tabs/storage/declarativeNetRequest/webNavigation/alarms/contextMenus/webRequest；http(s) 全站范围为现有功能所需，风险 R02。仅 confirm.html 对网页开放；未配置 externally_connectable、远程脚本或放松 CSP；不新增权限。 |
| background.js | 消息校验来源、frame、文档及版本；确认操作校验当前标签页、URL 与名单，临时授权与黑名单优先、超时和循环保护。仅修复 S10 及同步构建号；R01–05/R08/R11 保留。 |
| policy.js | URL 协议、长度、凭据、异常字符、精确/目录/同源规则及动态跳转条件；没有依赖第三方解析库；没有放宽匹配。 |
| confirm.js / confirm.html / confirm.css | 确认页安全显示、真实操作校验、来源/层级、单次访问及授权；仅 HTML 构建号变动。 |
| list-quick.js | 保存名单并继续、明确授权范围、冲突及错误处理；未变。 |
| lists.js / lists.html / lists.css | 文本渲染、搜索、分组折叠、批量操作、导入导出及撤销；没有由网址拼接可执行 HTML 的已确认路径；未变。 |
| list-tools.js | JSON 导入大小、结构、规则类型、URL 边界校验；未变。无 ZIP 解压功能。 |
| floating-label.js | 页面共享 DOM、备注输入与拖动状态、重挂载上限；S11 修复，网页仿冒风险 R06。 |
| popup.js / popup.html / popup.css | 设置、日志及诊断输出；S12 真实事件检查；结构和 CSS 不变。 |
| page-click-guard.js | 真实事件与页面身份辅助保护；未变。 |
| teams-guard.js | Teams 站点限定、链接捕获和真实点击记录；未变。 |
| ui-transport.js | 消息版本及异常处理；仅构建号更新。 |
| rules/failsafe.json | 主页面兜底拦截；未变。 |
| icons（4 PNG、1 SVG） | 静态资源；不执行外部脚本；未变。 |
| .github/workflows/release.yml | 不使用 pull_request_target；固定 Action SHA，按 job 限权，不持久化 checkout 凭据；校验发布标签，固定提交，git archive 白名单，残余 D01/R07。 |
| .gitignore / README.md / 历史报告 / 测试 | 敏感文件忽略、发行文档及安全测试检查；原始文件全部保留。 |

SQL/NoSQL、服务端 CSRF/SSRF/CORS、桌面 IPC/nodeIntegration/WebView、数据库和自造加密均无对应实现；传统服务端漏洞不适用。未确认 eval/远程 JS/生产系统命令注入、模板注入、危险反序列化或主动关闭 TLS 校验。CI 中命令参数、标签和归档清单另行核查。URL 导航是产品有意提供的功能，不能仅凭存在导航 API 认定开放重定向漏洞；重点检查其授权边界。JSON 导入不执行代码；扩展无压缩包解压，交付 ZIP 另做路径及内容检查。

### 2.3 密钥与凭据检查

模式扫描覆盖 79 个原始文本文件（包括测试、示例、注释、历史报告、配置及生产文件），并对发布文本与源码做一致性检查。搜索 API Key、GitHub/AWS/Google/OpenAI Token、Bearer/JWT、私钥标记、数据库连接串、Webhook、URL 凭据和可疑赋值。仅发现 4 处测试用模拟 URL 凭据（tests/confirm-integration.js:281；tests/list-tools.js:8,25,60），未确认真实泄露。PNG 二进制未做隐写或元数据专项密钥扫描。模式扫描不能排除所有编码、混淆或无固定格式的秘密。

.gitignore 已忽略 .env、.env.*、私钥、认证配置、名单导出及 ZIP 等；.env.example 被明确允许，但项目无需要配置的密钥，因此不凭空增加变量。CI GH_TOKEN 从 github.token 临时注入，不是硬编码。无 .git，无法核实过去是否跟踪敏感文件。若真实凭据曾泄露，必须在对应平台撤销、轮换并检查使用日志；仅删除代码/历史不够。

## 3. 已修复的问题、风险与具体改动

### S10 右键名单预填令牌绑定（Low）

原来随机一次性令牌已存于 session 且仅名单管理页可读，但未限定到创建的具体编辑标签页。如果另一个可用的扩展管理页获得该令牌，可能读取消费目标网址；没有证据表明普通网页能够直接执行此操作。现在将随机令牌、目标标签页 ID、无痕标志同时绑定；读取校验来源、目标页及 URL，有效期60秒，最多20条；错误标签页/无痕状态不会消耗正确令牌，关闭标签页清理。创建及存储共用队列，避免页面启动读取早于写入。保留浏览器原有窗口选择行为：若 Chrome 将用户主动右键操作打开到普通窗口，不能声称实现了源无痕窗口至目标窗口的绝对隔离。未新增历史记录。测试覆盖错标签页、错无痕标志、正确读取、重放、关闭清理。

### S11 悬浮备注位置的共享 DOM 篡改（Low）

原来拖动结束会读取页面能够修改的宿主 DOM 样式，恶意网页若在用户真实拖动期间篡改样式，可能污染当前 Profile 保存的位置。现在只保存闭包内依据真实指针移动计算、经过原边界校验的最后位置；保留拖动、取消捕获、失焦和重置。测试模拟把样式改为 777/888 后正常结束，确认保存值仍为真实指针位置。页面仍可能隐藏或仿冒悬浮元素，无法把网页 DOM 变成可信安全提示。

### S12 弹窗设置及清除记录真实事件加固（Low）

原有 popup 部分事件未显式校验 isTrusted。只有在能触发扩展自身页面合成事件的条件下才可能影响设置；未发现普通网页可直接到达。现对显示开关、名称失焦/回车、位置重置、清除记录加入真实事件检查；原有错误反馈与按钮不变。不是抵御已经能执行特权扩展代码的安全边界。测试验证合成事件不保存或清除，真实操作仍可执行。

本轮新增安全相关生产改动 3 项；其他变更为构建号及回归测试。此前 S01–S09 仍保留（过期确认页、无痕隐私、真实点击、输入隐私、异常记录、异常导入、Teams 真实点击、悬浮输入及无痕缓存）。没有新增权限、删除功能或改变用户认可的可信入口策略。

## 4. 待开发者决定事项（未修改）

| 项目 | 选项和建议 |
|---|---|
| D01 CI 上游依赖 | 保留固定 SHA 等待官方修复（延续此前方案）；若急需发布可本地打包手动发布，或另行审批改用经过审计的原生 Git 流程。未擅自改工作流。 |
| R01 无痕访问边界 | 保留当前打开功能，或要求无痕扩展权限后才允许打开。后者改变使用行为，需要批准；当前不能保证未授权无痕环境的后续保护。 |
| R03 完整 URL 和导出 | 保留精准匹配及提醒；可选增加敏感参数检测警告，或禁止持久化某些网址。后两者可能影响复杂登录跳转。建议不未经授权丢弃参数。 |
| R02/R11 信任范围 | 当前同源 HTTPS、可验证 GET 跳转、受限跨站授权。若自动信任所有子域或陌生外站，可能利用开放重定向，需另行批准，不推荐。 |
| R08 文档身份与兼容性 | 保持现有兼容处理；在真实 Chrome 116+ 验证后再决定是否收紧缺失文档标识的处理。 |

## 5. 剩余风险、后续建议及交付验证

- R04：临时规则撤销存在浏览器 API 失败或事件竞争条件；现有短有效期、清理、名单校验保留，真实并发与休眠恢复需验收。
- R05：session 隔离及失败处理需实际浏览器验证；扩展不控制浏览器历史、其他软件或系统级记录。右键操作属于用户主动行为。
- R06：普通网页可以仿冒/遮挡网页内标记，安全判断应以真实扩展页面和浏览器状态为准。
- R07：标签在最后一次检查与 release 创建之间仍可能被移动；推荐启用仓库标签保护规则、限制发布权限。未更改仓库。
- R09：保持受支持的 Node/Chrome/runner 最新安全补丁；本地 Node 22.16.0 仅为测试环境版本，未完成工具链全量 CVE 映射。
- 上游全部依赖和 Git 历史密钥扫描仍待完成；真实浏览器测试尤其是可信入口、动态跨站重定向、黑名单冲突、右键无痕、标签关闭和长网址，需在可安装扩展的环境验收。当前不宣称真实网站流程已通过。

### 实际回归与打包

17 个现有测试脚本全部以退出码 0 正常结束；新增断言纳入现有三个脚本。28 个 JS 全部 `node --check` 通过。测试原始输出另附 `SECURITY_AUDIT_R15_TEST_RESULTS.txt`。模拟覆盖既有可信跳转、黑白名单、长网址、动态参数、文档身份、无痕隔离、分组折叠/展开/搜索、批量管理、导入导出、Teams、悬浮备注、CI 标签检查。没有真实扩展联调。

R14→R15 实际变化的原始文件：background.js、confirm.html、floating-label.js、popup.js、ui-transport.js、tests/confirm-integration.js、tests/confirm-page.js、tests/floating-label-events.js、tests/lists-manager-events.js、tests/popup-events.js、tests/ui-composed.js、tests/ui-transport.js。测试变动包含新增断言及构建号同步；没有删除旧测试脚本。manifest、policy、名单 UI HTML/CSS/JS、名单工具、Teams 保护、规则、GitHub 工作流均保持逐字节不变。

交付沿用原安装包25文件白名单，源码包保留全部83个原始文件，另附本报告与测试日志。ZIP 路径、CRC、文件一致性及 SHA-256 以实际打包校验为准。产品版本固定 1.0.3，构建号 R15。升级建议覆盖原目录后重新加载，不卸载旧扩展；先备份名单。
