# sshpad

JumpServer 终端增强扩展：分组快捷命令栏、屏幕主机标识与水印、快捷连接与输出录制工具。

给 [JumpServer](https://www.jumpserver.org/) 的 Luna Web 终端加一条**分组快捷命令栏**与**屏幕主机标识 / 大字水印**。
点一下按钮，命令就提交到当前 SSH 会话——不用再从备忘里复制粘贴；终端屏幕直接醒目展示当前主机名、备注与环境警示色，避免多标签切换时搞混机器；同时支持快捷键搜索直连主机与一键**实时录制终端输出**或导出终端缓冲保存为本地文件。

[![CI](https://github.com/penn0312/sshpad/actions/workflows/ci.yml/badge.svg)](https://github.com/penn0312/sshpad/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

> 一个 Chrome 扩展（Manifest V3）：无构建、无依赖、无外部网络请求（快捷连接仅同源请求你已授权的 JumpServer 资产接口）。
> 适配 Luna / KoKo **v4.10.21**。

![命令栏](docs/images/bar.png)

---

## 为什么

跳板机上重复输入的是同一批命令：连数据库、tail 日志、cd 到项目目录、重启服务。
把 SecureCRT 时代的按钮栏搬到 Web 终端，最直接的收益是**少打几百次键盘**。
查询 MySQL 大表、`tail -f` 或 `cat` 长日志时，也不必再手动框选复制，直接点录制并保存成干净的 `.log` 文件即可。

但快捷命令的危险在于：**它会替你在生产 shell 里按下回车**。所以 sshpad 的第一原则是
「宁可停用，也不发错机器」——每一次提交前后都会核对当前终端是不是你看着的那一个。

## 特性

- **一眼看全**：分组平铺、自动换行、分组带色标签，首行排满不留空。
- **只发给对的机器**：提交前后各采样一次会话标识（iframe / sessionId / terminalId），
  不一致就拒绝；分屏、断开、跨源终端直接停用并说明原因。
- **按站点隔离**：可同时接入多套 JumpServer，每个站点单独选择显示哪些分组。
- **导入不覆盖本地**：命令库支持 JSON 导入，本地改过的名称、颜色、删除记录不会被下次导入冲掉。
- **危险命令点两次**：命令里带明文密码或令牌时按钮标记黄条，需要再点一次确认。
- **找得快**：按 `/` 聚焦筛选框，按名称、命令内容或分组过滤；点击分组名可折叠该分组。
- **快捷连接终端**：按 `Alt+K`（支持在 `chrome://extensions/shortcuts` 自定义，且焦点在终端内同样生效）或点击底栏「连接」打开搜索浮层，多关键词模糊搜索主机名、IP、分组或备注，回车/点击直接发起连接，也可一键切换已打开的终端标签。
- **终端主机标识与屏幕备注**：自动识别当前激活终端对应的 JumpServer 资产名称、IP、分组与备注（`comment`），通过**顶部彩色身份横幅 + 终端背景大字水印 + 环境色警示边框**放大展示在屏幕上（生产红 / 预发黄 / 测试绿自动识别，水印默认简洁单行主机名并完全鼠标穿透）；支持全局及按单台主机自定义字体颜色与本地备注，彻底避免只看顶部小标签时搞混机器。
- **可排序、可备份**：设置页拖动调整顺序，支持导出 JSON，删除后可撤销。
- **配色**：命令栏固定深色（与 Luna 终端一致），设置页跟随系统明暗主题。
- **终端录制与缓冲导出**：一键录制长输出（`cat` / `tail` / SQL 查询结果）并导出为干净纯文本文件，支持每次弹窗选目录或设置页绑定固定目录自动写入。
- **轻**：没有轮询，Service Worker 正常休眠；页面状态由事件驱动，稳态零 IPC。

## 安装

支持 Google Chrome 123+ 与 Microsoft Edge 123+（Chromium 内核）。

### 方式一：从 GitHub Releases 下载安装（推荐）

1. 前往 [Releases 页面](https://github.com/penn0312/sshpad/releases) 下载最新版本的 `sshpad-<version>.zip` 并解压到本地目录。
2. 打开 `chrome://extensions`（Edge 打开 `edge://extensions`），开启「开发者模式 / 开发人员模式」。
3. 点击「加载未打包的扩展程序 / 加载解压缩的扩展」，选择解压后的目录。
4. 点扩展图标打开设置，填入站点源地址（例如 `https://jump.example.com`，可带端口），
   点「添加或授权站点」，在浏览器提示中确认。
5. 打开或刷新该站点的 Luna 页面，终端底部出现命令栏。

### 方式二：从源码目录加载

1. 克隆本仓库后，在 `chrome://extensions` 或 `edge://extensions` 中开启开发者模式。
2. 点击「加载未打包的扩展程序」，直接选择本仓库的 `extension/` 目录即可（后续步骤同上）。

> 首次安装后**必须刷新 Luna 页面**：脚本是在页面加载时注入的；若是从旧版本更新或热重载扩展，已打开的 Luna 页面会自动原地替换命令栏，无需断开 SSH 会话。

想先看看效果：设置页「本地命令库」为空时点「用示例命令库试用」。

> 商店上架说明与素材包见 [`docs/publish-edge.md`](docs/publish-edge.md)（Microsoft Edge Add-ons 免费审核发布）。

## 使用

### 命令栏

| 操作 | 说明 |
| --- | --- |
| 按 `Alt+K` 或点 `连接` | 打开终端快捷连接浮层（终端内也可呼出）；`↑/↓` 选择、`Enter`/点击直连、`Esc` 关闭 |
| 单击按钮 | 提交该命令，并把焦点交回终端 |
| 悬停 | 查看完整命令 |
| `● 录制` / `■ 停止` | 开始或停止实时录制当前终端输出，录制中实时显示耗时与字节数 |
| 导出终端缓冲图标 | 立即抓取当前终端滚动缓冲区并保存为本地文件 |
| 按 `/` 或点 `/` 图标 | 展开筛选框；`Esc` 清空并收起 |
| `⚙` 图标 | 打开设置页 |

命令栏只在**当前标签恰好一个已连接、且允许发送**的 KoKo SSH 窗格时启用。
分屏、断开、多终端或无法识别目标时按钮禁用，状态行说明原因。

### 终端主机标识与屏幕备注

- **顶部彩色身份横幅**：紧贴终端上方展示环境标签（`生产` / `预发` / `测试` / `运维`）、备注、主机名、可点击复制的 IP 与分组路径；支持点击右侧「备注」就地为当前机器设置本地备注、警示色与自定义字体颜色，或点击「水印」一键显隐背景水印。
- **终端背景大字水印与警示边框**：叠加在终端区域上方且完全鼠标穿透（`pointer-events: none`），不拦截终端输入、滚动和框选复制。水印默认采用「仅主机名 / 标题（简洁单行）」模式，也可在设置页切换为「备注 + 主机名」或「完整信息」，并自定义位置、字号、透明度与任意 `#RRGGBB` 字体颜色。
- **保守防错与状态保留**：即使处于只读禁止粘贴、分屏或已断开状态仍持续显示当前主机标识；检测到多台同名资产且无法唯一确定时，会提示「重名」而不猜测显示错误备注。

### 终端录制与导出

- **实时录制**：在命令栏点击 `录制`，从当前会话开始旁路收集所有终端输出；点击 `停止` 自动清理并保存。
- **缓冲快照（忘记提前录时的补救）**：点击 `导出终端缓冲` 图标，抓取当前终端 `buffer.active` 中的历史输出并自动合并折行。
- **两种保存方式**：
  - **弹窗选目录**（默认）：未配置固定目录时，停止或导出后在安全上下文中直接拉起目录选择器；若处于纯 HTTP 内网页面、权限需确认或遇到断连自动停止，则弹出保存窗口支持选目录、改文件名或直接下载，且支持勾选「记住为固定目录」。若误点取消，底栏会出现 `保存` 重试按钮保留刚才的内容。
  - **固定目录直写**：在设置页「终端录制」选定固定目录后，停止录制或导出缓冲会直接写入该目录（无弹窗）。
- **会话隔离与安全边界**：录制严格绑定在启动录制时的会话标识上，切到其他标签页不会混入别的机器输出；SSH 意外断开或达到 `50 MiB` 内存上限时会自动停止并保留已录制内容。
- **纯文本清洗与脱敏**：默认清洗 ANSI 颜色、光标及控制序列，并可在设置页开启「导出前自动脱敏」以遮蔽常见密码、令牌和环境变量密钥。

### 命令模式

| 模式 | 行为 |
| --- | --- |
| 自动识别（默认） | 没有引号且出现 `\n\p` 时按发送字符串处理，否则当单行命令 |
| 单行命令 | 原样提交一行，可以写 `pwd && whoami` 这样的命令链 |
| 发送字符串 | `\n`/`\r` 回车、`\p` 暂停一秒、`\\` 表示反斜杠，例如 `sudo git pull\n\pusername` |

交互式命令（如 `sudo git pull`）只需保存命令本身，等提示出现后自己输入密码。

### 设置页

- 多站点授权，逐站点选择显示哪些分组
- 终端主机标识与屏幕备注：独立开关横幅 / 水印 / 警示边框 / 自动环境配色，调节水印显示内容、位置、字号、透明度与全局字体颜色，实时缩略预览并管理已保存的本地主机备注
- 终端录制设置：配置或清除固定保存目录、开关 ANSI 清洗与敏感信息脱敏
- 添加 / 编辑 / 删除命令，批量选择删除，给按钮选颜色
- 分组重命名、折叠，按名称或命令内容搜索
- 导入 JSON 前先预览新增、删除、修改与顺序变化

![设置页](docs/images/settings.png)

## 命令库 JSON

格式说明见 [`docs/command-library.md`](docs/command-library.md)。最小示例：

```json
{
  "version": 1,
  "sourceId": "example-team",
  "groups": [
    {
      "id": "shell-basics",
      "name": "Shell basics",
      "commands": [
        { "id": "working-directory", "name": "Working directory", "command": "pwd" },
        { "id": "current-user", "name": "Current user", "command": "whoami" }
      ]
    }
  ]
}
```

保持 `sourceId`、分组 ID 和命令 ID 稳定，重新导入时站点的分组选择和本地修改才会保留。

## 从 SecureCRT 迁移

macOS、Python 3.9+ 标准库，只读解析 SecureCRT 的 `ButtonBarV5.ini` 与 `Commands/`：

```bash
python3 scripts/sync_securecrt.py --dry-run
python3 scripts/sync_securecrt.py --output "$HOME/Downloads/securecrt-commands.json"
```

然后在设置页导入该文件。详见 [`docs/import-securecrt.md`](docs/import-securecrt.md)。

## 安全说明

命令栏会替你在 shell 里按回车，所以有几条硬规则：

- 只在**显式授权**的站点运行，按站点动态注册内容脚本
- 提交走与 Luna 自身相同的 `CMD` 消息，KoKo 仍会执行会话权限与剪贴板 ACL
- 命令正文不接受控制字符和换行，单行提交
- 命令正文**以明文保存在扩展本地存储中**；凭据检测只是提示，不是保险

**不要把生产密码写进快捷命令。** 需要密码时让命令停在提示处手动输入，
或使用 `-p` 让工具自己提示。更多见 [SECURITY.md](SECURITY.md)。

## 开发

需要 Node.js 20+、Python 3.9+、Chromium。

```bash
npm ci
npx playwright install chromium
npm test          # 单元 + 端到端 + 导出脚本
npm run package   # 生成 dist/sshpad-<version>.zip
```

| 命令 | 覆盖 |
| --- | --- |
| `npm run test:unit` | 命令库视图、筛选、状态文案、凭据识别与脱敏、录制清洗、快捷连接与主机标识匹配 |
| `npm run test:python` | SecureCRT INI 解析、转义、冲突、原子写 |
| `npm run test:e2e` | 真实 Chromium 加载未打包扩展，跑授权、导入、执行、竞态、布局不变量等场景 |

浏览器测试使用本地虚构的 Luna / KoKo 页面（`tests/*-fixture.html`），**不需要真实 JumpServer**。

### 代码结构

| 路径 | 作用 |
| --- | --- |
| `extension/worker.js` | Service Worker：站点授权、注册脚本、消息路由、执行调度 |
| `extension/probe.js` | **MAIN world** 探针：会话与主机身份探测、终端输出录制/缓冲读取、快捷连接资产查询与原生连接 |
| `extension/bar.js` | 命令栏、快捷连接浮层与屏幕主机标识/水印 UI（无 import 的普通脚本，样式隔离在 Shadow DOM） |
| `extension/luna.js` | 提交动作，执行前向探针复核会话标识 |
| `extension/library.js` | 数据模型、JSON 校验、导入 diff、站点分组过滤 |
| `extension/catalog.js` | 命令栏视图数据（纯函数，可单测） |
| `extension/sensitive.js` | 明文凭据识别与脱敏 |
| `extension/send-string.js` | `\n` / `\p` 发送字符串解析 |
| `extension/recording.js` | 终端输出 ANSI 清洗、脱敏与文件命名 |
| `extension/quick-connect.js` | 终端快捷连接的资产规范化、模糊评分排序与节点构造 |
| `extension/host-identity.js` | 主机身份匹配消歧、环境风险配色、本地主机备注与屏幕展示模型 |
| `extension/host-display-settings.js` | 设置页终端主机标识、水印预览与本地主机备注管理 |
| `extension/fs-store.js` | 扩展本地目录句柄持久化与文件写入 |
| `extension/save.html` / `save.js` | 目录授权与保存弹窗页面 |

**要适配新版 JumpServer，通常只需要改 `extension/probe.js`**：
上游的 DOM 选择器和 Vue 状态结构都收敛在那一个文件里。

## 兼容性与已知限制

- 只适配 Luna / KoKo **v4.10.21** 的主终端页。
- 页面状态探测依赖 KoKo 暴露的 Vue Pinia 状态。上游改名或重构后可能失效；
  失效时会**停用而不是误发**，并在状态行说明原因。
- 命令正文以明文保存在扩展本地存储中（见上文安全说明）。
- 尚未在真实 JumpServer 实例上验证执行回显，现有测试全部基于虚构夹具。

## 贡献

欢迎 issue 和 PR。改动 `probe.js` 的探测逻辑时，请一并补充对应的测试夹具场景——
那是最容易随上游版本一起坏掉的部分。

## 许可证

[MIT](LICENSE)。安全问题请通过仓库 Security advisory 私下报告。

版本变更见 [CHANGELOG.md](CHANGELOG.md)。