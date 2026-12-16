/**
 * Pure helpers for finding candidate page images in the text and HTML returned
 * by web tools. This file deliberately uses only standard JavaScript so the
 * rules can be unit-tested without the DSH runtime.
 */

const NAMED_ENTITIES = {
  amp: '&',
  apos: "'",
  gt: '>',
  lt: '<',
  nbsp: ' ',
  quot: '"',
}

export function decodeHtmlEntities(input) {
  return String(input ?? '').replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]+);/g, (raw, entity) => {
    if (entity.startsWith('#')) {
      const hex = entity[1] === 'x' || entity[1] === 'X'
      const value = Number.parseInt(hex ? entity.slice(2) : entity.slice(1), hex ? 16 : 10)
      try {
        return Number.isFinite(value) ? String.fromCodePoint(value) : raw
      } catch {
        return raw
      }
    }
    const named = NAMED_ENTITIES[entity.toLowerCase()]
    return named ?? raw
  })
}

export function collapseWhitespace(input) {
  return String(input ?? '').replace(/\s+/g, ' ').trim()
}

/**
 * Resolve an image source against its page URL. Only absolute http(s) URLs are
 * returned; data URLs, script URLs and malformed values are rejected.
 */
export function resolveHttpUrl(raw, baseUrl) {
  if (typeof raw !== 'string') return undefined
  const value = decodeHtmlEntities(raw).trim().replace(/^["']|["']$/g, '')
  if (value.length === 0) return undefined
  if (/^(?:data|javascript|blob|about):/i.test(value)) return undefined
  try {
    const parsed = new URL(value, baseUrl)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined
    return parsed.href
  } catch {
    return undefined
  }
}

function pickLargestSrcset(srcset) {
  let best
  let bestScore = -1
  for (const part of String(srcset ?? '').split(',')) {
    const bits = part.trim().split(/\s+/)
    if (!bits[0]) continue
    let score = 1
    const descriptor = bits[1]
    if (descriptor !== undefined) {
      const width = /^(\d+(?:\.\d+)?)w$/i.exec(descriptor)
      const density = /^(\d+(?:\.\d+)?)x$/i.exec(descriptor)
      if (width !== null) score = Number(width[1])
      else if (density !== null) score = Number(density[1]) * 1000
    }
    if (score >= bestScore) {
      best = bits[0]
      bestScore = score
    }
  }
  return best
}

function parseAttributes(tagText) {
  const attrs = {}
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g
  let match
  while ((match = re.exec(tagText)) !== null) {
    attrs[match[1].toLowerCase()] = match[2] ?? match[3] ?? match[4] ?? ''
  }
  return attrs
}

/**
 * Find Markdown image destinations in the text rendered by web_fetch.
 * @param {string} text
 * @param {string | undefined} baseUrl
 * @returns {{ url: string, alt: string }[]}
 */
export function extractMarkdownImageCandidates(text, baseUrl) {
  const source = String(text ?? '')
  const out = []
  const seen = new Set()
  let from = 0
  while (from < source.length) {
    const start = source.indexOf('![', from)
    if (start < 0) break
    let cursor = start + 2
    let altEnd = -1
    while (cursor < source.length) {
      if (source[cursor] === '\\') {
        cursor += 2
        continue
      }
      if (source[cursor] === ']' && source[cursor + 1] === '(') {
        altEnd = cursor
        break
      }
      if (source[cursor] === '\n' && source[cursor + 1] === '\n') break
      cursor += 1
    }
    if (altEnd < 0) {
      from = start + 2
      continue
    }
    const destStart = altEnd + 2
    let depth = 1
    let end = destStart
    while (end < source.length && depth > 0) {
      const ch = source[end]
      if (ch === '\\') {
        end += 2
        continue
      }
      if (ch === '(') depth += 1
      else if (ch === ')') {
        depth -= 1
        if (depth === 0) break
      }
      end += 1
    }
    if (depth !== 0) {
      from = start + 2
      continue
    }
    const inside = source.slice(destStart, end).trim()
    let rawDest = inside
    if (inside.startsWith('<')) {
      const close = inside.indexOf('>')
      if (close > 0) rawDest = inside.slice(1, close)
    } else {
      rawDest = inside.split(/\s+/)[0] ?? ''
    }
    const url = resolveHttpUrl(rawDest, baseUrl)
    if (url !== undefined && !seen.has(url)) {
      seen.add(url)
      out.push({
        url,
        alt: collapseWhitespace(decodeHtmlEntities(source.slice(start + 2, altEnd))),
      })
    }
    from = end + 1
  }
  return out
}

/**
 * Find candidate images in raw HTML. Open Graph / Twitter image metadata is
 * placed first, followed by img elements (including common lazy-load
 * attributes and srcset) and video poster images.
 * @param {string} html
 * @param {string | undefined} baseUrl
 * @returns {{ url: string, alt: string }[]}
 */
export function extractHtmlImageCandidates(html, baseUrl) {
  const source = String(html ?? '')
  const out = []
  const seen = new Set()

  const push = (raw, alt = '') => {
    const url = resolveHttpUrl(raw, baseUrl)
    if (url === undefined || seen.has(url)) return
    seen.add(url)
    out.push({ url, alt: collapseWhitespace(decodeHtmlEntities(alt)) })
  }

  const metaRe = /<meta\b[^>]*>/gi
  let match
  while ((match = metaRe.exec(source)) !== null) {
    const attrs = parseAttributes(match[0])
    const key = (attrs.property ?? attrs.name ?? '').toLowerCase()
    if (key === 'og:image' || key === 'og:image:url' || key === 'og:image:secure_url'
      || key === 'twitter:image' || key === 'twitter:image:src') {
      push(attrs.content, '')
    }
  }

  const imgRe = /<img\b[^>]*>/gi
  while ((match = imgRe.exec(source)) !== null) {
    const attrs = parseAttributes(match[0])
    const alt = attrs.alt ?? ''
    for (const name of ['src', 'data-src', 'data-original', 'data-lazy-src', 'data-actualsrc', 'data-url']) {
      if (attrs[name]) push(attrs[name], alt)
    }
    if (attrs.srcset) push(pickLargestSrcset(attrs.srcset), alt)
    if (attrs['data-srcset']) push(pickLargestSrcset(attrs['data-srcset']), alt)
  }

  const videoRe = /<video\b[^>]*>/gi
  while ((match = videoRe.exec(source)) !== null) {
    const attrs = parseAttributes(match[0])
    if (attrs.poster) push(attrs.poster, attrs.title ?? '')
  }

  return out
}

/**
 * Parse the header web_fetch prepends to a successful body:
 * `Fetched <final URL> (HTTP <status>)`.
 * @param {string} text
 * @param {string | undefined} fallbackUrl
 * @returns {{ url: string | undefined, statusCode: number | undefined }}
 */
export function readFetchHeader(text, fallbackUrl) {
  const match = /^Fetched\s+(\S+)\s+\(HTTP\s+(\d+)\)/.exec(String(text ?? '').trimStart())
  if (match === null) return { url: fallbackUrl, statusCode: undefined }
  return { url: decodeHtmlEntities(match[1]), statusCode: Number(match[2]) }
}

const RELATED_HEADING_RE = /^(?:#{1,6}\s*)?(?:为你推荐|相关推荐|相关阅读|相关文章|相关新闻|推荐阅读|延伸阅读|猜你喜欢|热点推荐|热门推荐|专题推荐|更多精彩|精彩推荐|Related(?:\s+(?:Articles|Stories|Posts|News))?|Recommended(?:\s+for\s+you)?|More\s+(?:from|stories|articles|news)|You may also like|Read more|See also)\s*[:：]?\s*$/im

const RELATED_INLINE_RE = /(?:为你推荐|相关推荐|相关阅读|相关文章|相关新闻|推荐阅读|延伸阅读|猜你喜欢|热点推荐|热门推荐|专题推荐|更多精彩|精彩推荐|Related(?:\s+(?:Articles|Stories|Posts|News))?|Recommended(?:\s+for\s+you)?|More\s+(?:from|stories|articles|news)|You may also like|See also)/i

/**
 * Find the character offset where a related/recommended section begins so page
 * images belonging to recommendations can be excluded. Returns -1 when no
 * such heading line exists.
 * @param {string} text
 * @returns {number}
 */
export function findRelatedSectionIndex(text) {
  const match = RELATED_HEADING_RE.exec(String(text ?? ''))
  return match === null ? -1 : match.index
}

/**
 * Raw HTML has no line structure to anchor a heading match, so trim it at the
 * first related/recommended marker text before extracting its images.
 * @param {string} html
 * @returns {string}
 */
export function trimHtmlAtRelatedSection(html) {
  const source = String(html ?? '')
  const match = RELATED_INLINE_RE.exec(source)
  return match === null ? source : source.slice(0, match.index)
}

/**
 * Whether a candidate looks like site chrome rather than article content.
 * Used only for the raw-HTML image tool where large share logos can pass the
 * usual size filter.
 * @param {{ url: string, alt?: string }} candidate
 * @returns {boolean}
 */
export function isDecorativeImageCandidate(candidate) {
  let path = String(candidate.url ?? '')
  try {
    path = new URL(path).pathname
  } catch {
    // Keep the raw string; the URL was already validated when the candidate was made.
  }
  const text = `${path} ${String(candidate.alt ?? '')}`.toLowerCase()
  return /(?:logo|favicon|sprite|avatar|qrcode|watermark|placeholder|spacer|tracking)/.test(text)
}

/**
 * Identify a supported image format from its file signature.
 * @param {Uint8Array} data
 * @returns {'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif' | undefined}
 */
export function sniffImageMediaType(data) {
  if (!(data instanceof Uint8Array)) return undefined
  const ascii = (offset, value) => {
    if (data.byteLength < offset + value.length) return false
    for (let i = 0; i < value.length; i += 1) {
      if (data[offset + i] !== value.charCodeAt(i)) return false
    }
    return true
  }
  if (data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) return 'image/png'
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg'
  if (ascii(0, 'GIF87a') || ascii(0, 'GIF89a')) return 'image/gif'
  if (ascii(0, 'RIFF') && ascii(8, 'WEBP')) return 'image/webp'
  return undefined
}
