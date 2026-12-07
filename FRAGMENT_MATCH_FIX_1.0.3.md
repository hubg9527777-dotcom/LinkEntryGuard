# LinkEntryGuard 1.0.3 — URL 片段匹配与原生规则诊断修复

构建：1.0.3-r20261206.3。基线：1.0.3-r20261206.2 NativeWhitelist。版本不变；未新增权限、第三方依赖或外部服务。

## 确认的代码缺陷

- `policy.js`：名单匹配先剥离 URL 片段（包括空的 `#`），但旧版精确网络规则以 `$` 严格结尾。给定包含末尾 `#` 的原始 Facebook checkpoint 地址，旧版 JS 名单匹配为真，原始 URL 与网络规则匹配为假；剥离 `#` 后匹配为真。
- `background.js`：临时放行也采用同一错误假设，故可能出现白名单命中、手动打开同样返回确认页的情况。
- `tests/confirm-integration.js`：旧版网络匹配模拟预先删除了 URL 片段，因此掩盖了上述差异。新测试直接匹配完整地址和去掉片段的地址。
- Chromium 源码显示 DNR 的正则匹配使用请求 URL 的 spec 字符串，不能仅凭 HTTP 不发送片段就假定 Chrome 规则引擎一定删除片段。具体用户浏览器实际请求和匹配结果尚未取得。

## 修改

1. `policy.js` 的精确规则允许可选的字面 `#` 片段，仍然严格限定协议、主机、端口、路径、查询参数及其大小写，不扩展至其他 URL。不改变原有忽略片段的名单语义。
2. `background.js` 的精确单次放行复用 `ListPolicy.regex`，黑名单和白名单使用一致的匹配机制，黑名单优先级 200、临时放行 100、白名单 50、默认确认 10、静态兜底 1 保持不变。已安装的动态名单规则由现有校验/事务阻断流程自动迁移，不要求删除用户名单。
3. `confirm.html`、`confirm.js`、`confirm.css`：增加用户主动触发的“检测网络规则”，调用 Chrome `testMatchOutcome`，分别检查完整 URL 与删除片段的假设 GET 请求。显示本扩展匹配规则编号、动作、构建编号；不访问网站，不写入规则、历史或凭据，不输出完整目标网址。拒绝嵌入页面与非可信点击。API 不可用时明确提示。该 API 仅适用于解压安装扩展；检测只反映本扩展的假设请求，不是实际网络事件，也不能查看其他扩展。
4. `background.js` 的自动恢复失败提示改为引导检测，而不是未经证实地归因于其他扩展。
5. 更新内部构建标识、README、相关测试。保留原生白名单和 GitHub Checkout v7.0.1 工作流。

## 验证

- 用户提供的完整 checkpoint URL 通过环境变量进入测试，不写入公开源码。旧版/新版对照：名单匹配均为真；带 `#` 的精确网络表达式旧版为假，新版为真；去掉 `#` 的地址均为真。
- 原始 URL、有/无空片段、有内容片段、不同路径/查询/协议/相似域名，白名单和临时精确放行边界；黑名单含片段优先覆盖；测试通过。
- 原生诊断 UI 使用模拟 Chrome API 验证两种 URL、当前标签、可信点击、动作输出和不显示完整 URL。
- 17 个现有 Node 测试脚本和 JS 语法检查通过；真实 HTTP 服务器重定向用例仍通过，网络规则由模拟器判断，不是 Chrome 实际运行。

## 待确认与风险

当前环境的 Chromium 管理策略阻止安装扩展和访问普通网页；未执行真实 Chrome DNR 或 Facebook 登录验收。因此已确认并修复代码中的匹配差异，但尚不能断言它就是用户实际故障的唯一原因。如果仍返回确认页，使用新增检测按钮提供两种匹配结果，进一步区分网络规则问题、浏览器/其他扩展干预、网站服务端跳转等原因。网站真实账号验证不得绕过。未自动放行其他跳转目标，未添加分组授权。此为针对性修复，不是全量安全审计。

参考：
- https://developer.chrome.com/docs/extensions/reference/api/declarativeNetRequest
- https://chromium.googlesource.com/chromium/src/+/96d204c5f08ced3357eb964d7b1dffa8ebd652b9/extensions/browser/api/declarative_net_request/regex_rules_matcher.cc
- https://chromium.googlesource.com/chromium/src/+/refs/heads/main/extensions/browser/api/declarative_net_request/request_params.cc
