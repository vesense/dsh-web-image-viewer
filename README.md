# dsh-web-image-viewer

[English](README.md) · [简体中文](README.zh-CN.md)

A host bundle for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH) that lets the assistant **actually see images from fetched web pages** and show relevant pictures in its answers without being asked.

![Node 22](https://img.shields.io/badge/node-%E2%89%A522-3c873a)
![DSH](https://img.shields.io/badge/dsh-%5E0.3.0--rc.2-4d6bfe)
![License](https://img.shields.io/badge/license-MIT-blue)

## What it does

- **Automatic page images.** After a successful `web_fetch`, the plugin extracts image links from the Markdown result, downloads a few substantial images, saves them through the DSH attachment store, and appends the image blocks plus a source list to the **same tool result**. The model sees the page text and its pictures together.
- **`view_page_images` tool.** For pages where `web_fetch` did not attach images, call `view_page_images({ url })`. It reads the page's raw HTML and looks at `og:image`, `<img>` (including common lazy-load attributes and `srcset`), and video posters.
- **`web-image-viewer` skill + prompt guidance.** The skill tells the assistant to inspect attached images, embed useful ones in its answer with `![caption](source-url)` by default, and skip logos, ads, and unrelated pictures.
- **Conservative by design.** If anything goes wrong — no image-capable model route, download failure, unsupported format, tiny image — the normal `web_fetch` text result is left untouched.

## Requirements

- DeepSeek Harness `0.3.0-rc.2` or newer in the `0.3.x` line.
- Node.js 22 or newer (the Node that ships with DSH is fine).
- A model route that declares image input (for example, DeepSeek's `deepseek-flash` route in the tested profile).

## Install

1. Clone this repository.

   ```sh
   git clone https://github.com/vesense/dsh-web-image-viewer.git
   ```

2. In DSH, open **Plugins → Add plugin** and choose the cloned directory.
3. Make sure **Web image viewer** is enabled. If it was not already active, open a new conversation (or recompose the profile) so the new skill and tool are offered.
4. Ask a question that involves a web page with pictures, or try:

   > Search today's AI news. Fetch the most relevant articles and show me the important pictures.

No plugin index source is needed; the folder is installed directly as a local bundle. It also works when used from a plugin index that points at this Git repository.

## Configuration

Defaults live in the bundle's [`cordis.patch.yml`](cordis.patch.yml). Override the values in the profile's `cordis.patch.yml` on the `web-image-viewer` row (an `- id: web-image-viewer` entry with a `config` object).

| Option | Default | Meaning |
|---|---:|---|
| `maxImages` | `3` | Maximum images attached to one `web_fetch` result (1–10). |
| `maxCandidates` | `24` | Maximum candidate links to examine per page (1–60). Candidates are tried in small batches; scanning stops once enough usable images are found. |
| `minSide` | `120` | Images with either dimension below this many pixels are treated as icons and skipped. |
| `maxDownloadBytes` | `8388608` | Maximum bytes downloaded per image (8 MiB). |
| `timeoutMs` | `6000` | Overall download budget for one image pass, in milliseconds. |

The plugin only attaches images when the exact model route used for the call declares image input. Otherwise the text result is returned unchanged.

## How it works

1. A `tools/post-execute` hook observes successful `web_fetch` results.
2. `lib/extract.js` extracts Markdown image links, resolves relative URLs against the final page URL, drops decorative/duplicate candidates, and cuts the candidate list at common "related / recommended" section headings (`为你推荐`, `相关推荐`, `Related`, …).
3. Candidates are downloaded four at a time with an overall deadline, verified by file signature (PNG / JPEG / WebP / GIF), normalized and stored by `ctx.attachments.saveImage()`.
4. The plugin appends a `[web-image-viewer]` notice and real `image` content blocks to the existing tool result. The lead model can therefore see them on its next step.
5. The registered skill and prompt section tell the model to look at the images and include relevant ones in its answer as standard Markdown.

```mermaid
flowchart TD
  Q[User asks about a web page or the news] --> S[web_search]
  S --> F[web_fetch]
  F --> H[tools/post-execute hook]
  H --> E[Extract & filter image candidates]
  E --> D[Download, verify, save to DSH attachments]
  D --> R[Append notice + image blocks to the result]
  R --> A[Assistant sees text and images]
  A --> O[Answer includes relevant images inline]
  F -. no attached images .-> T[view_page_images tool]
  T --> E
```

## Repository layout

| Path | Purpose |
|---|---|
| [`index.js`](index.js) | Host plugin: prompt section, skill registration, `web_fetch` hook, `view_page_images` tool. |
| [`lib/extract.js`](lib/extract.js) | Dependency-free pure helpers for Markdown/HTML image extraction and filtering; unit-tested. |
| [`skills/web-images/SKILL.md`](skills/web-images/SKILL.md) | The instructions shown to the assistant when it loads the `web-image-viewer` skill. |
| [`cordis.patch.yml`](cordis.patch.yml) | Bundle entry, default config, and the plugin row. |
| [`locale/`](locale) | Plugin Manager display text (English and Chinese). |
| [`icon.svg`](icon.svg) | Original plugin icon. |
| [`assets/icon-180.png`](assets/icon-180.png) | Raster storefront icon used by plugin market indexes. |
| [`test/extract.test.mjs`](test/extract.test.mjs) | `node:test` coverage for the extraction helpers. |
| [`.github/workflows/test.yml`](.github/workflows/test.yml) | CI: syntax checks and unit tests. |

## Development

There are no runtime or build dependencies; the host plugin imports only Node built-ins and its own relative files.

```sh
npm test      # extraction unit tests
npm run check # syntax checks + tests
```

The extraction logic is deliberately pure so it can be tested without a running DSH profile. Host-facing code keeps one rule: image attachment is an enhancement and must never break the original web result.

## Limitations and safety

- Works on **still images only**. Video and audio are not decoded; video `poster` images may be used as candidates.
- Only direct image URLs found in `web_fetch` Markdown or the page HTML are considered. Images that need JavaScript, login, or anti-hotlink cookies may be missed.
- The related-section and decorative-image rules are heuristics: they cover common Chinese and English patterns, not every site.
- Image URLs come from untrusted page content. The plugin fetches them directly from the DSH host and does not send cookies or user credentials, but it may contact private/loopback addresses if a page points there. For hostile or multi-tenant environments, apply network egress restrictions.
- Images are stored in the DSH attachment store and become part of the conversation's image context. Uninstall/disable the plugin to remove its hook, tool, skill, and prompt section.

See [SECURITY.md](SECURITY.md) for vulnerability reporting.

## Contributing

Issues and pull requests are welcome in English or Chinese. See
[CONTRIBUTING.md](CONTRIBUTING.md) for the development checklist.

## License

[MIT](LICENSE) © 2026 Xin Wang

This is a community project and is not affiliated with or endorsed by DeepSeek.
