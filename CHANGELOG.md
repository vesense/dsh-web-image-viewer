# Changelog

All notable changes to this project will be documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/).

## [1.0.0] - 2026-12-16

### Added

- Host plugin that appends web-page images to successful `web_fetch` results
  as native DSH image blocks.
- `view_page_images` tool for fetching images from a page's raw HTML
  (`og:image`, lazy-loaded `<img>`, `srcset`, and video posters).
- Runtime `web-image-viewer` skill and system-prompt guidance so the assistant
  inspects attached images and shows relevant ones inline by default.
- Filtering for tiny images, decorative site chrome, duplicate URLs, and
  related/recommended content sections.
- Configurable limits: `maxImages`, `maxCandidates`, `minSide`,
  `maxDownloadBytes`, and `timeoutMs`.
- English and Chinese display metadata, documentation, and an original icon.
- Unit tests for the pure extraction helpers and a GitHub Actions test
  workflow.

[1.0.0]: https://github.com/vesense/dsh-web-image-viewer/releases/tag/v1.0.0
