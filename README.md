# sshpad

**让 JumpServer Luna Web 终端像专业本地客户端一样顺手、安全。**

一个纯本地运行的 Chrome / Edge 扩展（Manifest V3）：零外部网络请求、免改动服务端，给 [JumpServer](https://www.jumpserver.org/) Luna 终端装上**屏幕主机标识与大字水印**、**分组快捷命令栏**、**`Alt+K` 快捷搜索直连**和**终端输出实时录制**。

[![CI](https://github.com/penn0312/sshpad/actions/workflows/ci.yml/badge.svg)](https://github.com/penn0312/sshpad/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Manifest V3](https://img.shields.io/badge/Chrome%20%2F%20Edge-Manifest%20V3-4285F4)
![JumpServer](https://img.shields.io/badge/JumpServer%20Luna%20%2F%20KoKo-v4.10.21-1ab394)

[功能演示](#核心功能演示) · [快速安装](#快速安装) · [使用速查](#使用速查) · [安全与隐私](#安全与隐私) · [本地开发](#开发) · **简体中文** / [English](README_EN.md)

![sshpad 终端全景效果](docs/images/overview.png)

---

## 为什么做 sshpad？

每天在跳板机 Web 终端上运维，最常见也最危险的 4 个痛点：

| 痛点 | sshpad 的解法 |
| --- | --- |
| 顶部标签字太小，切来切去**经常搞混生产 / 预发 / 测试机器** | **顶部彩色身份横幅 + 终端背景大字水印 + 环境色警示边框**，红/黄/绿一眼防呆 |
| 连库、查日志、`cd`、重启服务每天**重复敲几百次命令** | **分组快捷命令栏**，一键发送并归还焦点；提交前后核对会话标识，宁可停用绝不发错 |
| 左侧资产树层级深，**找台机器或切标签要点半天** | 任意位置按 **`Alt+K`** 模糊搜主机名 / IP / 分组 / 备注，回车直连或一键切换已开标签 |
| `tail` / `cat` / MySQL 大表**输出太长，框选复制极痛苦** | 一键**实时录制**或**导出滚动缓冲**，自动去 ANSI 乱码、可选脱敏，直接存为干净 `.log` |

---

## 核心功能演示

### 1. 屏幕主机标识与大字水印：彻底告别搞混机器

![屏幕主机标识、环境配色切换与自定义字体颜色演示](docs/images/demo-host-identity.gif)

- **环境色一眼区分**：自动识别生产（🔴红）/ 预发（🟡黄）/ 测试（🟢绿）/ 运维（🔵蓝），顶部横幅、终端边框与大字水印同步联动。
- **不挡字、不拦操作**：背景水印与边框完全鼠标穿透（`pointer-events: none`），不影响终端输入、滚轮与划词复制；默认简洁单行展示主机名/标签标题，也可在设置页切换显示备注或完整信息。
- **自定义备注与字体颜色**：点击横幅右侧「`备注`」可就地为单台机器写本地提醒并挑选任意 `#RRGGBB` 字体颜色；也可在设置页统一自定义全局字体颜色、水印位置、字号与透明度。
- **保守防错**：只读禁粘贴、分屏或断连时继续保留主机身份标识；遇到同名资产无法唯一区分时提示「重名」，绝不张冠李戴。

---

### 2. 分组快捷命令栏：少打几百次键盘，绝不发错机器

![快捷命令提交、筛选与敏感命令二次确认演示](docs/images/demo-commands.gif)

![命令栏特写](docs/images/bar.png)

- **一眼看全、找得快**：分组平铺、多色标签、点击分组名折叠并记住状态；按 `/` 立即筛选命令名称、正文或分组，`Esc` 清空收起。
- **危险命令点两次**：含明文密码 / 令牌的按钮自动标记左侧黄条，首次点击出现红框脉冲与 4 秒倒计时条，再点一次才提交。
- **只发给眼前这台机器**：提交前后各采样一次会话标识（`iframe` / `sessionId` / `terminalId`），切标签、分屏、断开或跨源直接拒绝执行。
- **支持命令链与发送字符串**：单行命令原样提交；支持 `\n` 回车与 `\p` 停顿一秒（如 `sudo git pull\n\pusername`）。

---

### 3. `Alt+K` 快捷连接与标签切换：手不离键盘秒切主机

![Alt+K 快捷搜索连接主机与切换标签演示](docs/images/demo-quick-connect.gif)

- **终端内同样呼出**：焦点在 KoKo 终端 iframe 内直接按 `Alt+K`（支持在 `chrome://extensions/shortcuts` 自定义）或点底栏「`连接`」即可呼出居中搜索框。
- **空格多词模糊搜**：同时匹配主机名、IP、资产树分组与备注，例如 `prod redis` 或 `db 10.24`。
- **置顶最近 + 秒切已开标签**：常用机器自动置顶；已在 Luna 打开的主机会出现绿色「`切换`」按钮，一键跳转无需重复建连。
- **原生安全通道**：仅同源读取当前登录用户有权限的资产，通过 Luna 原生资产树通道建连，完整经过 JumpServer 授权与审计。

---

### 4. 终端输出实时录制与缓冲导出：长日志一键落盘

![终端实时录制与自动保存为纯文本日志演示](docs/images/demo-recording.gif)

- **实时旁路录制**：点击底栏「`● 录制`」即开始记录当前会话输出，按钮实时显示耗时与字节数；点击「`■ 停止`」自动保存。
- **事后补救快照**：忘了提前录？点击底栏「`导出终端缓冲`」图标，立刻抓取当前终端滚动缓冲并自动合并折行。
- **干净纯文本 + 可选脱敏**：默认自动清洗 ANSI 颜色、光标与 `\r`/`\b` 控制符保存为 `.log`；设置页可开启导出前自动遮蔽常见密码与令牌。
- **两种保存方式**：支持设置固定保存目录静默直写，或每次弹窗选目录 / 浏览器直接下载；断连或达到 `50 MiB` 上限时自动停止并保留已录内容。

---

### 5. 设置页：实时预览、拖拽排序与多站点隔离

| 主机标识、水印与字体颜色（带实时预览） | 命令库管理、拖拽排序与 JSON 导入导出 |
| :---: | :---: |
| ![主机标识与屏幕备注设置页](docs/images/settings-host.png) | ![命令库管理设置页](docs/images/settings.png) |

- **按站点隔离**：可同时接入多套 JumpServer，每个站点独立选择显示哪些命令分组，本地主机备注同样按站点隔离。
- **团队一人配置，全组共享**：把团队常用的连库、查日志、排障命令导出为 JSON 发给同事，导入即用；后续更新 JSON 重新导入时自动保留每个人的本地改名、配色与排序。
- **无痛维护**：拖动手柄（或键盘 `↑` `↓`）调序；删除无需弹框确认，支持右下角一键「撤销」。

---

## 快速安装

支持 **Google Chrome 123+** 与 **Microsoft Edge 123+**（Chromium 内核）。

### 方式一：下载安装包（推荐）

1. 前往 [Releases 页面](https://github.com/penn0312/sshpad/releases) 下载最新 `sshpad-<version>.zip` 并解压。
2. 打开 `chrome://extensions`（Edge 打开 `edge://extensions`），开启右上角「开发者模式 / 开发人员模式」。
3. 点击「加载未打包的扩展程序 / 加载解压缩的扩展」，选择解压后的目录。
4. 点击扩展图标打开设置页，填入你的 JumpServer 源地址（例如 `https://jump.example.com`，可带端口），点「添加或授权站点」并确认浏览器权限弹窗。
5. 打开或刷新该站点的 Luna 页面即可生效。

### 方式二：从源码加载

```bash
git clone https://github.com/penn0312/sshpad.git
```

在扩展管理页直接「加载未打包的扩展程序」选择仓库中的 `extension/` 目录即可（无构建步骤）。

> **提示**：首次安装后请刷新一次已打开的 Luna 页面；后续更新或热重载扩展会自动原地替换命令栏与主机标识，**不会断开现有 SSH 会话**。
> 初次试用可在设置页「本地命令库」为空时点「**用示例命令库试用**」一键体验。

---

## 使用速查

### 快捷键与界面操作

| 入口 / 快捷键 | 作用 |
| --- | --- |
| `Alt+K` 或底栏 `连接` | 打开 / 关闭快捷连接搜索框（终端内可用；`↑↓` 选择、`Enter` 连接、`Esc` 关闭） |
| `/` 或底栏搜索图标 | 展开底栏命令筛选框，按名称 / 命令正文 / 分组过滤（`Esc` 清空并收起） |
| 顶部横幅 `备注` | 就地编辑当前主机本地备注、警示色与自定义字体颜色 |
| 顶部横幅 `水印` / 点击 IP | 一键显隐背景大字水印 / 一键复制当前主机 IP |
| 单击命令按钮 / 悬停 | 向当前 SSH 会话提交命令并交回焦点 / 悬停查看完整命令 |
| 点击分组名 | 折叠或展开该分组（状态本地持久保存） |
| `● 录制` / `■ 停止` / 导出图标 | 开始或停止实时录制 / 一键导出当前滚动缓冲区 |
| 底栏 `⚙` 图标 | 打开完整设置页 |

### 命令发送模式

| 模式 | 行为 |
| --- | --- |
| 自动识别（默认） | 不含引号且出现 `\n` / `\p` 时按「发送字符串」执行，否则当单行命令提交 |
| 单行命令 | 原样提交一行（支持 `pwd && whoami` 等命令链） |
| 发送字符串 | `\n`/`\r` 回车、`\p` 暂停 1 秒、`\\` 反斜杠，如 `sudo git pull\n\pusername` |

<details>
<summary><strong>命令库 JSON 格式 &amp; 从 SecureCRT 一键迁移</strong></summary>

#### 命令库 JSON 最小示例

完整规范见 [`docs/command-library.md`](docs/command-library.md)：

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

保持 `sourceId`、分组 ID 与命令 ID 稳定，重复导入时不会覆盖本地改名、颜色、排序与删除记录。

#### 从 SecureCRT 迁移（macOS / Python 3.9+）

只读解析 SecureCRT 的 `ButtonBarV5.ini` 与 `Commands/`（详见 [`docs/import-securecrt.md`](docs/import-securecrt.md)）：

```bash
python3 scripts/sync_securecrt.py --dry-run
python3 scripts/sync_securecrt.py --output "$HOME/Downloads/securecrt-commands.json"
```

然后在设置页导入生成的 JSON 文件即可。

</details>

---

## 安全与隐私

sshpad 的第一原则是**「宁可停用，也不发错机器」**，并且坚持纯本地运行：

- **零外部网络请求**：不收集遥测，不上传任何命令、主机备注或终端日志；资产查询仅同源请求你已授权的 JumpServer 接口。
- **按站点显式授权**：未授权站点不注入任何脚本；移除授权后已打开的 Luna 页面立即卸载所有扩展界面。
- **不绕过 JumpServer 权限**：命令提交沿用 Luna 原生 `CMD` 通道，KoKo 仍完整执行会话权限与剪贴板 ACL；快捷连接复用原生 `AssetTree` 建连。
- **受信任本地存储**：命令库、主机标识设置与本地备注保存在 `chrome.storage.local`（`TRUSTED_CONTEXTS`），页面脚本无法直接读取。
- **切勿在快捷命令中存放生产密码**：凭据检测只是提醒，交互式命令建议停在密码提示处手动输入或使用 `-p`。

详见 [SECURITY.md](SECURITY.md) 与 [PRIVACY.md](PRIVACY.md)。

---

## 开发

环境要求：Node.js 20+、Python 3.9+、Chromium（生成文档 GIF 需本机安装 `ffmpeg`）。

```bash
npm ci
npx playwright install chromium
npm test            # 单元 + 真实 Chromium 端到端 + SecureCRT 导出测试
npm run package     # 打包生成 dist/sshpad-<version>.zip
npm run docs:media  # 重新录制 README 截图与演示 GIF（docs/images/）
npm run docs:store  # 重新生成 1280x800 商店上架截图（docs/store/）
```

| 命令 | 覆盖范围 |
| --- | --- |
| `npm run test:unit` | 命令库视图、筛选、状态文案、凭据识别与脱敏、录制清洗、快捷连接、主机标识与色值校验 |
| `npm run test:python` | SecureCRT INI 解析、转义、冲突处理与原子写 |
| `npm run test:e2e` | 真实 Chromium 加载未打包扩展，覆盖授权、执行、竞态、分屏、热重载、录制、快捷连接、屏幕主机标识与水印全流程 |

浏览器测试基于本地虚构 Luna / KoKo 夹具（`tests/*-fixture.html`），**无需真实 JumpServer 即可完整运行**。

<details>
<summary><strong>代码结构一览</strong></summary>

| 路径 | 作用 |
| --- | --- |
| `extension/worker.js` | Service Worker：站点授权、脚本注册、消息路由、执行调度与配置推送 |
| `extension/probe.js` | **MAIN world** 探针：会话与主机身份探测、终端录制/缓冲抓取、快捷连接资产查询与原生建连 |
| `extension/bar.js` | 命令栏、快捷连接浮层与屏幕主机标识/水印 UI（无 import，样式隔离在 Shadow DOM） |
| `extension/luna.js` | 命令提交动作，执行前向探针复核会话标识 |
| `extension/host-identity.js` | 主机身份匹配消歧、环境风险配色、本地主机备注、自定义字体色值校验与展示模型 |
| `extension/host-display-settings.js` | 设置页主机标识配置、实时预览与本地备注管理 |
| `extension/quick-connect.js` | 快捷连接资产规范化、多词模糊评分排序与节点构造 |
| `extension/recording.js` | 终端输出 ANSI 清洗、脱敏与文件命名 |
| `extension/library.js` | 命令库数据模型、JSON 校验、导入 diff、站点分组过滤 |
| `extension/catalog.js` | 命令栏视图纯函数 |
| `extension/sensitive.js` | 明文凭据识别与脱敏 |
| `extension/send-string.js` | `\n` / `\p` 发送字符串解析 |
| `extension/fs-store.js` | 扩展本地目录句柄持久化与文件写入 |
| `extension/save.html` / `save.js` | 目录授权与录制保存页面 |

> **适配新版 JumpServer 时，通常只需修改 `extension/probe.js`**：上游 DOM 选择器与 Vue/Pinia 状态探测都收敛在此文件中。

</details>

---

## 兼容性与相关文档

- 已在 JumpServer Luna / KoKo **v4.10.21** 主终端页完整验证；其他 v3.x / v4.x 版本欢迎在 [版本兼容性反馈](https://github.com/penn0312/sshpad/issues) 中留言或提交适配 PR。如上游结构变化导致会话探测失效，扩展会**安全停用命令发送并说明原因**，绝不误发。
- 变更记录：[CHANGELOG.md](CHANGELOG.md)
- 商店上架指南：[Chrome Web Store](docs/publish-chrome.md) · [Microsoft Edge Add-ons](docs/publish-edge.md)
- 许可证：[MIT](LICENSE)
