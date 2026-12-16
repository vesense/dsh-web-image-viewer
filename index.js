/**
 * Web image viewer — makes images from fetched web pages visible to the agent.
 *
 * The host plugin adds three complementary pieces:
 *  - a successful web_fetch result gets the page's main images appended as
 *    durable image blocks, so the model can actually see them;
 *  - a `view_page_images` tool fetches a URL and returns its images directly;
 *  - a runtime skill and prompt guidance tell the model to show relevant
 *    images in its answer without being asked.
 */

import { readFileSync } from 'node:fs'
import {
  collapseWhitespace,
  extractHtmlImageCandidates,
  extractMarkdownImageCandidates,
  findRelatedSectionIndex,
  isDecorativeImageCandidate,
  readFetchHeader,
  sniffImageMediaType,
  trimHtmlAtRelatedSection,
} from './lib/extract.js'

export const name = 'web-image-viewer'

/** Services required by this host plugin. */
export const inject = ['tools', 'attachments', 'llm', 'systemPrompt', 'skills', 'web']

const SKILL_NAME = 'web-image-viewer'
const IMAGE_MEDIA_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']

const SKILL_DESCRIPTION = 'Use for web and news tasks that may include pictures: explains how web_fetch page images are attached automatically, how to show them inline by default, and when to call view_page_images for a page.'

const SYSTEM_PROMPT_SECTION = 'Web image viewing: a successful web_fetch result may include a [web-image-viewer] notice followed by attached images from that page. They are part of the page content you can see. Inspect them and, when relevant to the user\'s request, show them directly in your answer with Markdown image syntax using their source URLs, for example ![short caption](https://example.com/image.jpg); do not wait for the user to ask. If a visually rich page was fetched without attached images, call view_page_images with its URL. Never claim you cannot view images when image blocks are attached. Follow the web-image-viewer skill for details.'

const VIEW_PAGE_IMAGES_DESCRIPTION = 'Fetch a web page and return candidate images for viewing. Use when web_fetch did not attach images for a page that likely has pictures, or when you need the images from a URL you have not fetched. Returns image blocks plus their source URLs and alt text.'

const IMAGE_VALUE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['url', 'attachmentId', 'mediaType', 'bytes', 'width', 'height'],
  properties: {
    url: { type: 'string' },
    alt: { type: 'string' },
    attachmentId: { type: 'string' },
    mediaType: { type: 'string', enum: IMAGE_MEDIA_TYPES },
    bytes: { type: 'integer' },
    width: { type: 'integer' },
    height: { type: 'integer' },
    name: { type: 'string' },
    originalDimensions: {
      type: 'object',
      additionalProperties: false,
      required: ['width', 'height'],
      properties: {
        width: { type: 'integer' },
        height: { type: 'integer' },
      },
    },
  },
}

const VIEW_PAGE_IMAGES_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['url', 'statusCode', 'images'],
  properties: {
    url: { type: 'string' },
    statusCode: { type: 'integer' },
    images: { type: 'array', items: IMAGE_VALUE_SCHEMA },
  },
}

const VIEW_PAGE_IMAGES_PARAMETERS = {
  type: 'object',
  additionalProperties: false,
  required: ['url'],
  properties: {
    url: {
      type: 'string',
      description: 'HTTP(S) URL of the page whose images should be returned.',
    },
    limit: {
      type: 'number',
      description: 'Maximum number of images to return (defaults to the configured limit).',
    },
  },
}

function positiveInteger(value, fallback, minimum, maximum = Number.MAX_SAFE_INTEGER) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(maximum, Math.max(minimum, Math.floor(value)))
}

function resolveConfig(raw) {
  return {
    maxImages: positiveInteger(raw?.maxImages, 3, 1, 10),
    maxCandidates: positiveInteger(raw?.maxCandidates, 24, 1, 60),
    minSide: positiveInteger(raw?.minSide, 120, 16),
    maxDownloadBytes: positiveInteger(raw?.maxDownloadBytes, 8 * 1024 * 1024, 1024),
    timeoutMs: positiveInteger(raw?.timeoutMs, 6000, 100),
  }
}

function textOf(content) {
  if (!Array.isArray(content)) return ''
  return content
    .filter(block => block !== null && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string')
    .map(block => block.text)
    .join('\n')
}

function imageValueFromRef(url, alt, ref) {
  return {
    url,
    alt: collapseWhitespace(alt ?? ''),
    attachmentId: ref.attachmentId,
    mediaType: ref.mediaType,
    bytes: ref.bytes,
    width: ref.width,
    height: ref.height,
    ...(ref.name === undefined ? {} : { name: ref.name }),
    ...(ref.originalDimensions === undefined
      ? {}
      : { originalDimensions: { width: ref.originalDimensions.width, height: ref.originalDimensions.height } }),
  }
}

function attachmentRefFromImage(image) {
  return {
    attachmentId: image.attachmentId,
    mediaType: image.mediaType,
    bytes: image.bytes,
    width: image.width,
    height: image.height,
    ...(image.name === undefined ? {} : { name: image.name }),
    ...(image.originalDimensions === undefined
      ? {}
      : { originalDimensions: { width: image.originalDimensions.width, height: image.originalDimensions.height } }),
  }
}

function imageBlockFromImage(image) {
  return { type: 'image', attachment: attachmentRefFromImage(image) }
}

async function routeSupportsImages(ctx, exec) {
  const routed = exec.agent?.session.requestHeader()?.config
  const provider = routed?.provider ?? exec.agent?.options.provider
  const model = routed?.model ?? exec.agent?.options.model
  if (provider === undefined || model === undefined) return false
  const info = await ctx.llm.resolveModelInfo(provider, model, exec.signal)
  return Array.isArray(info?.inputModalities) && info.inputModalities.includes('image')
}

function discardResponse(response) {
  try {
    const cancel = response?.body?.cancel?.()
    void cancel?.catch?.(() => {})
  } catch {
    // A response that cannot be cancelled is harmless; it will be collected.
  }
}

async function fetchImageBytes(candidate, settings, signal) {
  let response
  try {
    response = await fetch(candidate.url, {
      redirect: 'follow',
      signal,
      headers: {
        accept: 'image/avif,image/webp,image/apng,image/png,image/jpeg,image/gif,image/*;q=0.8,*/*;q=0.5',
        'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      },
    })
  } catch {
    return undefined
  }
  if (!response.ok) {
    discardResponse(response)
    return undefined
  }
  const contentType = (response.headers.get('content-type') ?? '').toLowerCase()
  if (contentType.length > 0 && !contentType.startsWith('image/') && !contentType.includes('octet-stream')) {
    discardResponse(response)
    return undefined
  }
  const declaredLength = Number(response.headers.get('content-length') ?? 0)
  if (Number.isFinite(declaredLength) && declaredLength > settings.maxDownloadBytes) {
    discardResponse(response)
    return undefined
  }
  let bytes
  try {
    bytes = new Uint8Array(await response.arrayBuffer())
  } catch {
    return undefined
  }
  if (bytes.byteLength === 0 || bytes.byteLength > settings.maxDownloadBytes) return undefined
  const mediaType = sniffImageMediaType(bytes)
  if (mediaType === undefined) return undefined
  return { data: bytes, mediaType }
}

/**
 * Download candidates concurrently within one shared deadline, then store the
 * first usable images in page order. Individual failures are skipped.
 */
async function downloadAndStore(ctx, exec, candidates, settings, limit) {
  if (candidates.length === 0 || limit <= 0) return []
  const attachments = ctx.get('attachments')
  if (attachments === undefined) return []
  const deadline = AbortSignal.timeout(settings.timeoutMs)
  const signal = exec.signal === undefined ? deadline : AbortSignal.any([exec.signal, deadline])
  const images = []
  const pool = candidates.slice(0, settings.maxCandidates)
  const batchSize = 4
  for (let start = 0; start < pool.length && images.length < limit; start += batchSize) {
    const chunk = pool.slice(start, start + batchSize)
    const downloaded = await Promise.all(chunk.map(candidate =>
      fetchImageBytes(candidate, settings, signal).catch(() => undefined)))
    for (let index = 0; index < downloaded.length && images.length < limit; index += 1) {
      const download = downloaded[index]
      if (download === undefined) continue
      let ref
      try {
        ref = await attachments.saveImage({ data: download.data, mediaType: download.mediaType })
      } catch {
        continue
      }
      if (ref.width < settings.minSide || ref.height < settings.minSide) continue
      images.push(imageValueFromRef(chunk[index].url, chunk[index].alt, ref))
    }
    if (signal.aborted) break
  }
  return images
}

function autoNoticeText(pageUrl, images) {
  const lines = [
    `[web-image-viewer] ${images.length} image(s) from ${pageUrl} were downloaded and attached below.`,
    ...images.map((image, index) =>
      `${index + 1}. ${image.alt.length > 0 ? image.alt : '(no alt text)'} — source: ${image.url} — ${image.width}x${image.height} px`),
    'Look at the attached images. When relevant, show them in your final answer with Markdown image syntax using their source URLs; skip them if irrelevant.',
  ]
  return lines.join('\n')
}

function renderPageImages(_args, value) {
  const images = value.images
  const blocks = []
  if (images.length === 0) {
    blocks.push({
      type: 'text',
      text: `Page ${value.url} (HTTP ${value.statusCode}): no usable image was found.`,
    })
    return blocks
  }
  const lines = [
    `Page ${value.url} (HTTP ${value.statusCode}): ${images.length} image(s) attached below.`,
    ...images.map((image, index) =>
      `${index + 1}. ${image.alt.length > 0 ? image.alt : '(no alt text)'} — source: ${image.url} — ${image.width}x${image.height} px`),
    'Show relevant images in your answer with Markdown image syntax using their source URLs.',
  ]
  blocks.push({ type: 'text', text: lines.join('\n') })
  for (const image of images) blocks.push(imageBlockFromImage(image))
  return blocks
}

export function apply(ctx, rawConfig) {
  const settings = resolveConfig(rawConfig)
  const attachments = ctx.get('attachments')

  ctx.skills.register({
    name: SKILL_NAME,
    description: SKILL_DESCRIPTION,
    source: 'runtime',
    provider: 'web-image-viewer',
    content: readFileSync(new URL('./skills/web-images/SKILL.md', import.meta.url), 'utf8').trim(),
  })

  ctx.systemPrompt.section({
    name: 'tool:web-image-viewer',
    order: ctx.systemPrompt.getSectionOrder('TOOL_WEB_FETCH') + 10,
    text: SYSTEM_PROMPT_SECTION,
    retirement: 'The web image viewer is no longer active. Its image-viewing guidance no longer applies.',
  })

  ctx.on('tools/post-execute', async (exec, result, next) => {
    const decision = await next()
    if (exec.name !== 'web_fetch' || result.isError === true || decision.kind !== 'accept') return decision
    if (decision.value !== undefined) return decision
    try {
      const baseContent = decision.content ?? result.content
      const text = textOf(baseContent)
      if (text.length === 0) return decision
      const argumentUrl = exec.arguments !== null && typeof exec.arguments === 'object' && typeof exec.arguments.url === 'string'
        ? exec.arguments.url
        : undefined
      const header = readFetchHeader(text, argumentUrl)
      if (header.url === undefined) return decision
      if (header.statusCode !== undefined && (header.statusCode < 200 || header.statusCode >= 300)) return decision
      const cutoff = findRelatedSectionIndex(text)
      const candidates = extractMarkdownImageCandidates(cutoff > 0 ? text.slice(0, cutoff) : text, header.url)
      if (candidates.length === 0) return decision
      if (!(await routeSupportsImages(ctx, exec))) return decision
      const images = await downloadAndStore(ctx, exec, candidates, settings, settings.maxImages)
      if (images.length === 0) return decision
      return {
        ...decision,
        content: [
          ...baseContent,
          { type: 'text', text: autoNoticeText(header.url, images) },
          ...images.map(imageBlockFromImage),
        ],
      }
    } catch {
      // Image attachment is an enhancement: never break the normal web result.
      return decision
    }
  })

  ctx.tools.register({
    name: 'view_page_images',
    host: 'independent',
    description: VIEW_PAGE_IMAGES_DESCRIPTION,
    parameters: VIEW_PAGE_IMAGES_PARAMETERS,
    output: {
      schema: VIEW_PAGE_IMAGES_OUTPUT_SCHEMA,
      render: renderPageImages,
    },
    timeoutMs: 30000,
    isConcurrencySafe: () => true,
    async execute(rawArgs, exec) {
      const args = rawArgs !== null && typeof rawArgs === 'object' && !Array.isArray(rawArgs) ? rawArgs : {}
      if (typeof args.url !== 'string' || args.url.trim().length === 0) {
        throw new Error('invalid arguments: url must be a non-empty http(s) URL')
      }
      let parsedUrl
      try {
        parsedUrl = new URL(args.url)
      } catch {
        throw new Error('invalid arguments: url must be a non-empty http(s) URL')
      }
      if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
        throw new Error('invalid arguments: url must be a non-empty http(s) URL')
      }
      if (attachments === undefined) throw new Error('view_page_images requires the attachment service')
      if (!(await routeSupportsImages(ctx, exec))) {
        throw new Error('view_page_images requires an image-capable model route')
      }
      const page = await ctx.web.fetch({ url: parsedUrl.href }, exec.signal)
      if (page.statusCode < 200 || page.statusCode >= 300) {
        return { url: page.url, statusCode: page.statusCode, images: [] }
      }
      const rawCandidates = page.body.kind === 'html'
        ? extractHtmlImageCandidates(trimHtmlAtRelatedSection(page.body.content), page.url)
        : extractMarkdownImageCandidates(page.body.content, page.url)
      const candidates = rawCandidates.filter(candidate => !isDecorativeImageCandidate(candidate))
      const requestedLimit = typeof args.limit === 'number' && Number.isFinite(args.limit)
        ? Math.floor(args.limit)
        : settings.maxImages
      const limit = Math.min(settings.maxImages, Math.max(1, requestedLimit))
      const images = await downloadAndStore(ctx, exec, candidates, settings, limit)
      return { url: page.url, statusCode: page.statusCode, images }
    },
    presentCall: rawArgs => ({
      card: 'generic',
      title: `View images from ${rawArgs !== null && typeof rawArgs === 'object' && typeof rawArgs.url === 'string' ? rawArgs.url : 'page'}`,
      kind: 'fetch',
    }),
  })
}
