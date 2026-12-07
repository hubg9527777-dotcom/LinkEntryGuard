# LinkEntryGuard 1.0.3 · 名单分组 UI 优化与专项复核报告

构建：1.0.3-r20261206.14。基准：TrustedRedirect Source .13（81 个文件）。本轮仅为名单管理交互/UI专项，不是重新开展全部依赖漏洞扫描或 Git 历史审计；原安全报告 SECURITY_AUDIT_R13.md 及历次报告保留。

## 1. 设计依据
- NN/g 渐进披露：https://www.nngroup.com/articles/progressive-disclosure/ —— 默认仅展示摘要，展开后提供详细操作。
- NN/g 共同区域：https://www.nngroup.com/articles/common-region/ —— 同一分组以连续边界、缩进和背景归属，不靠颜色单独表达。
- NN/g 视觉层级：https://www.nngroup.com/articles/visual-hierarchy-ux-definition/ —— 用字号、字重、间距突出组名和网址。
- GOV.UK Accordion：https://design-system.service.gov.uk/components/accordion/ —— 统一全部展开/折叠入口。
- W3C APG Accordion：https://www.w3.org/WAI/ARIA/apg/patterns/accordion/ —— 原生按钮、标题、aria-expanded/aria-controls、键盘操作及焦点恢复。

## 2. 改动与行为
- lists.js：以 expandedGroups 保存临时展开状态，新分组及新页面默认折叠；搜索独立展开状态，清空后恢复；单组点击和全部操作不写入后台。分组容器包裹同组条目、按已有层级排序，显示全组和当前筛选计数。分组标题恢复键盘焦点。保留原编辑、转名单、取消关联放行、删除、重命名、解散、整组移除、批量、导入导出、撤销。
- lists.html：新增一个动态全部展开/折叠按钮；无分组时隐藏。全选标签说明包含折叠项。搜索和筛选仍作用于全量名单，不遗漏折叠项。
- lists.css：独立容器、3px 左侧边线、浅灰绿标题背景，16px 粗体组名，14px URL，12px 摘要与备注；12px 组间距，组内缩进、细分隔线。独立网址单独容器。绿色/红色加文字表示白/黑名单，宽窄屏布局。主要文本配色对比计算如下（并非完整 WCAG 认证）：
- 组名：11.92:1
- 组摘要：6.55:1
- 白名单：6.34:1
- 黑名单：6.52:1
- 备注：5.74:1
- README：更新使用说明。background.js、confirm.html、ui-transport.js 仅同步构建编号，测试中的编号同步。产品版本与 manifest 保持原样。

## 3. 安全及防退化专项检查
| 项目 | 风险/利用条件 | 处理状态 |
|---|---|---|
| 分组折叠误改权限 | UI状态错误写入名单 | 已防护：折叠只使用页面内 Set，测试验证无 list-edit 消息 |
| 隐藏项目参与批量操作 | 全选后误认为仅选择可见行 | 已明确提示含折叠项，组标题显示已选条数；原批量确认保留 |
| 分组名和网址注入 | 导入或备注含恶意 HTML | 使用 textContent，不新增 innerHTML 或执行代码，标题 ID 使用本地数字 |
| 搜索结果不可见 | 折叠导致找不到匹配规则 | 自动展开命中组，筛选计数，清空恢复 |
| 键盘操作丢失焦点 | 重绘后焦点丢失 | 组标题及全部按钮重绘后恢复焦点，原生键盘事件 |
| 既有权限及信任策略 | 非本轮修改范围 | manifest、policy、核心授权、Teams、备注、CI 保留；后台只有构建号变化 |

历史待处理风险：上游 checkout/undici 依赖风险沿用 .13 报告，本轮未重新在线扫描或替换。无痕边界及真实导航验收等未决事项仍保留。本轮无新增第三方依赖、无新增权限，无新增密钥或外部请求代码；不宣称零漏洞。

## 4. 测试及限制
- 17/17 现有 Node 测试脚本退出码 0，28 个 JS 语法检查通过。
- 原列表管理测试保留增删改、批量、撤销、导入、导出相关既有断言；因 DOM 容器与默认折叠行为变更，分组断言对应更新，并新增默认折叠、全部展开/折叠、混合状态、搜索、选中计数、焦点、无后台写入、两个分组与独立网址场景。
- Chromium 实际 HTML/CSS 渲染，注入模拟扩展 API 及虚构名单（非实际用户数据）：1280px 与 390px，单组/全组开合、Enter 键和焦点恢复、搜索、黑名单筛选、无页面脚本错误；390px 无横向溢出。已人工查看截图。不是在 Chrome 扩展上下文中测试，真实扩展安装与导航仍受管理员策略限制。
- 原 81 个文件全部保留，安装包沿用原25项发布白名单。无 GitHub 发布测试或完整依赖扫描。本轮不改变授权规则。

## 5. 文件差异
- README.md
- background.js
- confirm.html
- lists.css
- lists.html
- lists.js
- tests/confirm-integration.js
- tests/confirm-page.js
- tests/lists-manager-events.js
- tests/ui-composed.js
- tests/ui-transport.js
- ui-transport.js
