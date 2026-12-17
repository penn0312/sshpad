# Microsoft Edge Add-ons 上架指南

Microsoft Edge Add-ons 开发者注册与扩展上架**完全免费**（无需支付 \$5 注册费或绑定外币信用卡），且支持与 Chrome 完全相同的 Manifest V3 安装包。

## 1. 准备工作与免费注册

1. 使用个人或工作 Microsoft 账号登录 [Microsoft Edge Partner Center](https://partner.microsoft.com/en-us/dashboard/microsoftedge)。
2. 免费注册为 Edge Add-ons 个人开发者（通常几分钟内即可通过邮箱验证）。
3. 本地运行打包命令生成扩展包：
   ```bash
   npm run package
   ```
   产物位于 `dist/sshpad-<version>.zip`（也可以直接下载 GitHub Releases 附带的同款 zip）。

## 2. 上传包与图标截图素材

在后台点击 **Create new extension**，依次上传以下本地文件：

| 字段 | 仓库路径 | 规格要求 |
| --- | --- | --- |
| 扩展安装包（Package） | `dist/sshpad-<version>.zip` | `extension/` 打包产物 |
| 商店图标（Store logo） | `docs/store/logo-300.png` | `300×300` PNG |
| 截图 1（终端全景：主机水印 + 命令栏） | `docs/store/screenshot-1-terminal.png` | `1280×800` PNG |
| 截图 2（命令库管理与拖拽排序） | `docs/store/screenshot-2-options.png` | `1280×800` PNG |
| 截图 3（Alt+K 快捷连接浮层） | `docs/store/screenshot-3-quick-connect.png` | `1280×800` PNG |
| 截图 4（主机标识与大字水印实时预览） | `docs/store/screenshot-4-host-display.png` | `1280×800` PNG |

## 3. 商店元数据（可直接复制填写）

### 基础信息（Properties）
- **Category（分类）**：`Developer tools`（开发工具）
- **Website URL**：`https://github.com/penn0312/sshpad`
- **Support contact / URL**：`https://github.com/penn0312/sshpad/issues`
- **Privacy policy URL**：`https://github.com/penn0312/sshpad/blob/main/PRIVACY.md`

### 商店详情（Store listings）

#### 简体中文（zh-CN）
- **名称**：`sshpad - JumpServer Luna 快捷命令栏与终端增强`
- **简短说明（Short description，132 字以内）**：
  `给 JumpServer Luna 终端加生产红字大字水印、分组快捷命令栏、Alt+K 快捷连接与终端输出录制导出，纯本地零外联。`
- **详细描述（Description）**：
  ```text
  sshpad 是专为 JumpServer Luna Web 终端打造的效率增强扩展（支持 Luna / KoKo v4.10.21）：

  1. 分组快捷命令栏
  - 分组平铺、自动换行、支持多色标签与折叠，点击按钮直接向当前 SSH 会话提交命令。
  - 发送前后核对会话标识（iframe / sessionId / terminalId），分屏、断开或跨源状态自动禁用，避免发错机器。
  - 明文凭据提醒与 4 秒二次确认；支持命令筛选（快捷键 /）、发送字符串（\n / \p）与 JSON 导入导出。

  2. 终端快捷连接（Quick Connect）
  - 按 Alt+K 或点击底栏「连接」呼出居中搜索浮层，多词模糊搜索主机名、IP、分组或备注。
  - 置顶最近连接资产，支持一键切换已打开终端标签，并通过 Luna 原生资产树通道建连。

  3. 屏幕主机标识与大字水印
  - 顶部彩色身份横幅 + 鼠标穿透的终端背景大字水印 + 环境色警示边框，自动区分生产/预发/测试环境，避免多标签搞混机器。
  - 水印默认简洁单行显示主机名，支持切换显示备注/完整信息，并可自定义全局及单机字体颜色与本地备注。

  4. 终端输出录制与缓冲导出
  - 支持实时录制当前终端输出或导出已有滚动缓冲，自动清洗 ANSI 控制字符，可选自动脱敏后保存为本地 .log 文件。
  - 支持固定目录直写或弹窗选择目录/直接下载。

  隐私与安全：纯本地运行，零外部网络请求，仅在用户显式授权的 JumpServer 站点生效。
  ```

#### English（en）
- **Name**: `sshpad - JumpServer Luna Command Bar & Watermark`
- **Short description**:
  `Production host watermark, grouped command bar, Alt+K Quick Connect, and terminal output recorder for JumpServer Luna.`
- **Description**:
  ```text
  sshpad enhances JumpServer Luna web terminals (v4.10.21) without modifying the server:

  - Grouped Command Bar: Color-coded, collapsible command buttons injected cleanly below the terminal. Verifies the active session target (iframe, sessionId, terminalId) before and after submission to prevent sending commands to the wrong host. Supports single-line commands, send-string sequences (\n, \p), credential confirmation prompts, JSON import/export with diff preview, and drag/keyboard reordering.
  - Quick Connect (Alt+K): Fuzzy multi-token search over permitted JumpServer assets by hostname, IP, node, or comment, with one-click tab switching and native AssetTree connection.
  - Screen Host Banner & Watermark: Color-coded top host banner, pointer-transparent background watermark, and environment frame border so you never mix up production and test servers. Supports clean single-line hostname or remark modes, per-host local notes, and customizable global/per-host font colors.
  - Terminal Recording & Buffer Export: Capture live terminal output or export the scrollback buffer as clean plain-text .log files (with ANSI stripping and optional secret redaction) to a chosen local directory or browser download.

  Privacy-first: Zero external network requests, no telemetry, and scripts run strictly on user-authorized JumpServer origins.
  ```

## 4. 审核备注（Certification Notes，可直接复制）

> 在 **Notes for certification** 一栏粘贴以下说明，可显著减少因 `optional_host_permissions` 或内网页面无法登录而被驳回的概率：

```text
1. Purpose & Permissions:
- "optional_host_permissions" ("https://*/*", "http://*/*") is requested strictly per-origin at runtime only when a user adds their self-hosted JumpServer URL in the extension Options page and confirms the browser permission prompt. No scripts are injected on any other websites.
- "scripting" dynamically registers and injects the command bar and MAIN-world session probe solely on authorized JumpServer "/luna" pages.
- "storage" stores user-defined commands, site origins, host display preferences/notes, and recording preferences locally with TRUSTED_CONTEXTS access level. No data is sent to any external server.

2. How to Test Without a Private JumpServer Instance:
This open-source repository includes standalone local HTML fixtures (tests/luna-fixture.html and tests/koko-fixture.html) and automated Playwright tests:
- Repo: https://github.com/penn0312/sshpad
- Quick manual check: Serve tests/ over localhost (e.g. `npx serve tests` or `python3 -m http.server 8000` in tests/), open Extension Options, authorize `http://127.0.0.1:8000`, load the example command library, and visit `http://127.0.0.1:8000/luna-fixture.html` (or `/luna/`).
```
