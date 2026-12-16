# dsh-web-image-viewer

[English](README.md) · [简体中文](README.zh-CN.md)

一个用于 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）的 Host 组合包：让助手**真正看到网页里的图片**，并在回答里自动呈现相关配图，不需要用户再特意开口。

![Node 22](https://img.shields.io/badge/node-%E2%89%A522-3c873a)
![DSH](https://img.shields.io/badge/dsh-%5E0.3.0--rc.2-4d6bfe)
![License](https://img.shields.io/badge/license-MIT-blue)

## 功能

- **`web_fetch` 自动附图**：抓取成功后，从返回的 Markdown 中提取图片链接，挑选并下载几张有效图片，经 DSH 附件库保存后，把可查看的图片块和来源列表追加到**同一个工具结果**里。模型能同时看到正文和配图。
- **`view_page_images` 工具**：若 `web_fetch` 没有自动附上图，可调用 `view_page_images({ url })`。它读取页面原始 HTML，检查 `og:image`、`<img>`（含常见懒加载属性与 `srcset`）以及视频封面（`poster`）。
- **`web-image-viewer` skill 与提示词**：告诉助手检查附上的图片，默认用 `![说明](源URL)` 把有用的图片嵌进回答，并跳过 logo、广告和不相关的图。
- **失败时保持原样**：没有支持图片输入的模型路由、下载失败、格式不支持、图片太小等情况下，都不会破坏原本的 `web_fetch` 文字结果。

## 环境要求

- DeepSeek Harness `0.3.0-rc.2` 或 0.3.x 系列中更新的版本。
- Node.js 22 或更新版本（DSH 随附的 Node 即可）。
- 一条声明了图片输入的模型路由（例如测试用的 DeepSeek `deepseek-flash` 路由）。

## 安装

1. 克隆仓库：

   ```sh
   git clone https://github.com/vesense/dsh-web-image-viewer.git
   ```

2. 在 DSH 中打开 **插件 → 添加插件**，选择克隆下来的目录。
3. 确认 **网页图片查看（Web image viewer）** 已启用。若不是立即生效，请新开一个对话（或重新组合 profile），让新 skill 和工具进入会话。
4. 问一个涉及带图网页的问题，或者试试：

   > 搜索今天的 AI 新闻，打开最相关的几篇文章，并把重要配图直接展示出来。

不需要额外添加插件索引源——这就是一个直接从本地目录安装的 bundle。也可以把索引条目指向本 Git 仓库来安装。

## 配置

默认值在 bundle 的 [`cordis.patch.yml`](cordis.patch.yml) 中。可在你的 profile 的 `cordis.patch.yml` 中，对 `web-image-viewer` 这一行（带 `config` 对象的 `- id: web-image-viewer` 条目）做覆盖。

| 选项 | 默认值 | 含义 |
|---|---:|---|
| `maxImages` | `3` | 单次 `web_fetch` 最多自动附上的图片数（1–10）。 |
| `maxCandidates` | `24` | 每个页面最多检查的候选链接数（1–60）；分批尝试，凑够可用图片就停止。 |
| `minSide` | `120` | 任一边小于该像素数的图片当作图标跳过。 |
| `maxDownloadBytes` | `8388608` | 单张图片下载大小上限（8 MiB）。 |
| `timeoutMs` | `6000` | 一轮抓图的整体时间预算（毫秒）。 |

只有本次调用所用模型路由明确声明了图片输入时才会附图；否则原始文字结果原样返回。

## 工作原理

1. `tools/post-execute` 钩子观察成功的 `web_fetch` 结果。
2. [`lib/extract.js`](lib/extract.js) 提取 Markdown 图片链接、按最终页面 URL 解析相对地址、去除重复与装饰图候选，并在常见的「相关推荐 / 为你推荐 / Related / Recommended」等区块标题处截断。
3. 候选图以每批 4 张并发下载，共享一个总超时；通过文件签名校验（PNG / JPEG / WebP / GIF）后，交给 `ctx.attachments.saveImage()` 规范化保存。
4. 插件把一段 `[web-image-viewer]` 提示和真正的 `image` 内容块追加到原来的工具结果中，主模型下一步就能看到这些图片。
5. 注册的 skill 和系统提示段落要求模型看图，并用标准 Markdown 把相关图片放进回答。

```mermaid
flowchart TD
  Q[用户询问网页或新闻] --> S[web_search]
  S --> F[web_fetch]
  F --> H[tools/post-execute 钩子]
  H --> E[提取并过滤图片候选]
  E --> D[下载、校验并保存到 DSH 附件库]
  D --> R[在结果末尾追加提示与图片块]
  R --> A[助手看到正文和图片]
  A --> O[回答中内嵌相关图片]
  F -. 没有自动附图 .-> T[view_page_images 工具]
  T --> E
```

## 目录结构

| 路径 | 用途 |
|---|---|
| [`index.js`](index.js) | Host 插件：系统提示、skill 注册、`web_fetch` 钩子、`view_page_images` 工具。 |
| [`lib/extract.js`](lib/extract.js) | 无依赖的纯函数：Markdown / HTML 图片提取与过滤，带单元测试。 |
| [`skills/web-images/SKILL.md`](skills/web-images/SKILL.md) | 助手加载 `web-image-viewer` skill 时读到的说明。 |
| [`cordis.patch.yml`](cordis.patch.yml) | bundle 入口、默认配置、插件行。 |
| [`locale/`](locale) | 插件管理页的中英文显示文案。 |
| [`icon.svg`](icon.svg) | 原创插件图标。 |
| [`assets/icon-180.png`](assets/icon-180.png) | 供插件市场索引展示的位图图标。 |
| [`test/extract.test.mjs`](test/extract.test.mjs) | 针对提取函数的 `node:test` 测试。 |
| [`.github/workflows/test.yml`](.github/workflows/test.yml) | CI：语法检查与单元测试。 |

## 开发

没有运行时依赖，也不需要构建：Host 插件只导入 Node 内置模块和自己的相对文件。

```sh
npm test      # 提取函数单元测试
npm run check # 语法检查 + 测试
```

提取逻辑刻意保持为纯函数，不依赖运行中的 DSH profile 即可测试。Host 侧只有一条原则：附图是增强，绝不能让原本的网页抓取结果失败。

## 限制与安全

- 只处理**静态图片**，不解码视频和音频；视频 `poster` 会作为图片候选。
- 只考虑 `web_fetch` 的 Markdown 或页面 HTML 中直接出现的图片 URL。依赖 JavaScript、登录或防盗链 cookie 的图片可能抓不到。
- 相关推荐区块与装饰图过滤是启发式规则，覆盖常见中英文站点，不能保证适配所有页面。
- 图片地址来自不受信任的页面内容。插件由 DSH Host 直接请求这些地址，不发送 cookie 或用户凭据；但如果页面指向内网/loopback 地址，也会发出请求。在不可信或多租户环境中请配置网络出口限制。
- 图片会存入 DSH 附件库，成为会话图片上下文的一部分。卸载或关闭插件后，钩子、工具、skill 和提示词段落都会一并移除。

漏洞报告方式见 [SECURITY.md](SECURITY.md)。

## 参与贡献

欢迎用中文或英文提 issue / PR；提交前请参考 [CONTRIBUTING.md](CONTRIBUTING.md)
里的检查清单。

## 许可证

[MIT](LICENSE) © 2026 Xin Wang

这是一个社区项目，与 DeepSeek 无隶属或背书关系。
