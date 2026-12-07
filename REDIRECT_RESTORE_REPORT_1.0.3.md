# LinkEntryGuard 1.0.3 — 跳转信息恢复、功能防退化与专项安全复核报告

- 基线：`LinkEntryGuard_1.0.3_SecurityReaudit_Source.zip`（构建 `1.0.3-r20261206.10`）。历史对照：`LinkEntryGuard_1.0.3_SingleWhitelist_InstallFix_Source.zip`。
- 本轮构建：`1.0.3-r20261206.11`，产品版本仍为 1.0.3，最低 Chrome 116 不变。
- 范围：恢复跳转信息、首次授权入口、无痕临时跳转信息、防退化测试。不是重新进行第三轮完整依赖漏洞扫描。原 `SECURITY_AUDIT_R9.md`、`SECURITY_REAUDIT_R10.md` 及历史报告均保留。

## 1. 项目概况与依赖

原生 JavaScript、HTML、CSS，Manifest V3，后台 Service Worker，无 npm 包清单或锁文件，无第三方浏览器运行依赖。本轮不新增依赖、不改变 manifest 权限、不改变 GitHub Actions。上一轮报告中的上游 checkout/undici 风险及其待决策状态不变；本轮未重新核查每个上游包的当前漏洞、未进行新的一轮 OSV/NVD 全量扫描，也未运行远端 CI。不得将本轮报告解释为所有依赖均无漏洞。

## 2. 问题汇总

| 编号 | 类别 | 级别 | 位置（本轮文件） | 风险 / 条件 | 状态 |
|---|---|---|---|---|---|
| F01 | 代码 / 功能完整性 | Medium | list-quick.js:17–48；confirm.html:9 | 已观察的入口、来源、层级、分组和数量被 UI 精简隐藏，影响用户判断 | 已恢复 |
| F02 | 代码 / 功能完整性 | Medium | list-quick.js:10–66 | 未授权或无法确认来源时没有解释，首次授权入口难以发现 | 已恢复 |
| F03 | 代码 / 功能完整性 | Low | background.js:199–217 | 同一确认文档重复收到提交事件，可能清掉已识别的链 | 已加固 |
| F04 | 代码 / 隐私与功能 | Medium | background.js:145–231,282–308,421–424,789–797,846,871,1022,1071 | 原无痕访问完全停止关联；若简单恢复原记录会重新引入隐私风险 | 临时显示恢复，持久日志仍禁用 |
| F05 | 代码 / 防退化测试 | Medium | tests/list-quick-events.js；tests/confirm-integration.js；tests/ui-composed.js | 原测试把隐藏信息当作正确行为 | 已更新有明确变更授权的断言，并补充验证 |
| F06 | 代码 / 版本提示 | Low | confirm.html:18；background.js:3；ui-transport.js:4 | 静态构建提示与执行代码不同 | 已统一 |
| D01 | 依赖 | High（沿用上一轮评估） | .github/workflows/ | 上游依赖风险及实际可利用条件待核实 | 待开发者决定，未改 CI |

严重等级针对功能丢失及隐私影响作相对评估，并非新发现 CVE 或已证实权限绕过。无新增硬编码密钥；本轮新增的测试 token 均为合成数据。当前包无 .git 历史，不可核验历史泄露。

## 3. 已修复细节

- 真实 HTTP 跳转：确认页始终展示已可靠识别的当前第 N 层、起始网址、直接来源网址；有建议归组时显示计划分组和分组内层级、将同时整理的已存在白名单数量。有已存在分组、手动解除、黑名单或分组冲突时按实际状态说明。折叠区按顺序展示已经捕获的各跳；未知跳转、缺少证据或权限的情况不虚构编号。名单管理中的原有层级显示保持原样。
- 首次授权：仅未开启时显示「开启自动识别」，需要真实点击并由 Chrome 授权，不改变 manifest。拒绝后在当前浏览器会话内不重复展示开启按钮，仍可通过管理名单开启。授权不能补回已经错过的事件；已授权时日常页面无额外操作。只有一个白名单保存并继续按钮；没有恢复独立白名单复选框，保留管理页解除关联功能。
- 无痕：按 Chrome 实际标签类型区分普通 `leg_redirect_chains_v1` 与无痕 `leg_private_redirect_chains_v1`。仅在 `chrome.storage.session` 中保存活跃链，默认不向内容脚本开放。无痕上限 8 条、160000 序列化字符、每条最多 64 个网址；等待确认 5 分钟、进行中的请求 30 秒（后台周期性清理，非精确删除时刻）。关闭标签页、正常访问完成、权限撤销时清理；浏览器重启或扩展重新加载后会话存储消失。无痕不生成归组令牌，不自动修改持久分组，保存接口亦显式拒绝私密标签归组令牌。用户主动保存的规则仍持久化，原有即时故障提示和网络规则检测保留；不恢复无痕持久化历史故障记录。
- 诊断与隐私：来源、入口及展开路径不显示查询参数，仍可能包含路径中的敏感内容；当前目标网址仍保持原有完整显示。临时链为了准确匹配保留原始网络 URL（无 # 片段），仅用于受信任扩展上下文，不上传、不读取 Cookie、请求头或正文。所有新增 DOM 文本使用 textContent。未增加网页消息入口，原消息来源及页面身份校验继续生效。
- 安全边界：分组不是访问许可；原精确临时授权、黑名单优先、白名单匹配、DNR 规则、保存后继续访问、规则撤销、4,096 字符限制均保留。

## 4. 需要开发者决定 / 剩余风险

- 无痕模式未授予扩展运行权限时，扩展不能保证后续跳转可见或受保护；原行为未调整。无痕访问不会新增永久日志，若希望长期留存无痕日志需另行明确隐私策略。
- 未授权、超时、浏览器未提供事件、跨标签、JS/meta 跳转、链缓存容量不足或浏览器事件顺序异常时，不能保证捕获完整链。只显示可核实的部分，不从域名或时间猜测关联，不扩大权限。首次授权之前的记录无法恢复。
- 上一轮 CI 供应链风险、含敏感参数网址的长期存储策略、Chrome 文档身份字段缺失时兼容处理、真实浏览器联调等未决事项保留，参见原安全报告。没有为了本轮恢复信息而替换依赖或删除功能。
- 真实 Chromium 验收待完成：本环境实际读取的管理员策略含 `ExtensionInstallBlocklist: ["*"]`、`IncognitoModeAvailability: 1`，未加载扩展测试，未修改管理员策略。使用 Node VM 的 Chrome API 模拟及本地规则测试，不等同于真实浏览器中 HTTP 跳转事件联调。

官方技术依据（本轮核查）：
- https://developer.chrome.com/docs/extensions/reference/api/storage — session 内存存储及默认受信任上下文。
- https://developer.chrome.com/docs/extensions/reference/api/permissions — 运行时可选权限须经用户操作授权。

## 5. 功能完整性与测试

基线源码原有 75 个文件全部保留；发布包原有 25 个文件全部保留。仅改动下列文件（未计入新报告和日志）：

- `README.md`
- `background.js`
- `confirm.css`
- `confirm.html`
- `list-quick.js`
- `tests/confirm-integration.js`
- `tests/confirm-page.js`
- `tests/list-quick-events.js`
- `tests/lists-manager-events.js`
- `tests/ui-composed.js`
- `tests/ui-transport.js`
- `ui-transport.js`

发布文件中逐字节未改动：

- `confirm.js`
- `floating-label.js`
- `icons/icon128.png`
- `icons/icon16.png`
- `icons/icon32.png`
- `icons/icon48.png`
- `icons/incognito.svg`
- `list-tools.js`
- `lists.css`
- `lists.html`
- `lists.js`
- `manifest.json`
- `page-click-guard.js`
- `policy.js`
- `popup.css`
- `popup.html`
- `popup.js`
- `rules/failsafe.json`
- `teams-guard.js`

保留 17 个历史测试脚本；其中针对旧错误 UI 行为的两项隐藏断言明确替换为显示断言，新增起始/来源/层级/过程/分组数量、可选授权接受/拒绝、未知关联、黑名单、无痕会话隔离、拒绝无痕归组令牌、关闭标签清除、重复提交保留链的测试；其他测试继续执行。构建编号同步不改变测试逻辑。没有用删除测试或修改断言来掩盖失败。

运行环境 Node v22.16.0。执行 `node --check` 对全部 28 个生产和测试 JS 文件语法检查；全部通过。最终 17 个脚本均在 65 秒超时保护内以退出码 0 正常退出（退出结果及 stdout/stderr 汇总见同包 `REDIRECT_RESTORE_TEST_RESULTS_1.0.3.txt`）。其中 `confirm-integration.js` 为 Chrome API 事件模拟，不是实际联网登录测试。

| 测试脚本 | 退出码 |
|---|---:|
| always-visible.js | 0 |
| confirm-integration.js | 0 |
| confirm-page.js | 0 |
| floating-label-events.js | 0 |
| list-quick-events.js | 0 |
| list-tools.js | 0 |
| lists-manager-events.js | 0 |
| page-click-events.js | 0 |
| popup-events.js | 0 |
| privacy-failure.js | 0 |
| release-safety.js | 0 |
| release-tag.js | 0 |
| security-static.js | 0 |
| teams-events.js | 0 |
| test.js | 0 |
| ui-composed.js | 0 |
| ui-transport.js | 0 |

验收建议：覆盖原目录、重新加载原扩展、关闭旧确认页后，从实际入口链接重新访问。核对构建号、第一层及第二层显示、白名单单按钮继续、黑名单拦截、名单分组、正常/无痕访问、长网址。不要卸载原扩展或清空现有名单。
