import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  extractHtmlImageCandidates,
  extractMarkdownImageCandidates,
  findRelatedSectionIndex,
  isDecorativeImageCandidate,
  readFetchHeader,
  sniffImageMediaType,
  trimHtmlAtRelatedSection,
} from '../lib/extract.js'

test('extracts markdown image URLs, resolves relative URLs and deduplicates', () => {
  const text = [
    '# A page',
    '![A chart](https://cdn.example.com/chart.png "title")',
    '![Relative](/images/photo.jpg)',
    '![Same again](https://cdn.example.com/chart.png)',
    '![Data](data:image/png;base64,AAAA)',
    '![With parens](https://cdn.example.com/photo_(1).jpg)',
  ].join('\n')
  const found = extractMarkdownImageCandidates(text, 'https://news.example.com/story')
  assert.deepEqual(found, [
    { url: 'https://cdn.example.com/chart.png', alt: 'A chart' },
    { url: 'https://news.example.com/images/photo.jpg', alt: 'Relative' },
    { url: 'https://cdn.example.com/photo_(1).jpg', alt: 'With parens' },
  ])
})

test('reads the web_fetch header and rejects non-2xx handling decisions at the caller', () => {
  assert.deepEqual(readFetchHeader('Fetched https://news.example.com/a (HTTP 200)\n\nbody', undefined), {
    url: 'https://news.example.com/a',
    statusCode: 200,
  })
  assert.deepEqual(readFetchHeader('no header', 'https://fallback.example.com/'), {
    url: 'https://fallback.example.com/',
    statusCode: undefined,
  })
})

test('finds a related/recommended heading so recommendation images can be skipped', () => {
  const text = 'article photo\n\n![main](https://news.example.com/main.jpg)\n\n为你推荐\n\n![rec](https://news.example.com/rec.jpg)'
  assert.ok(findRelatedSectionIndex(text) > 0)
  assert.equal(findRelatedSectionIndex('no related heading here'), -1)
})

test('flags obvious site chrome candidates for the raw HTML tool', () => {
  assert.equal(isDecorativeImageCandidate({ url: 'https://img.example.com/pic/gmwLogo_share.jpg' }), true)
  assert.equal(isDecorativeImageCandidate({ url: 'https://news.example.com/photo.jpg', alt: 'Company logo' }), true)
  assert.equal(isDecorativeImageCandidate({ url: 'https://news.example.com/photo.jpg', alt: 'A map of the region' }), false)
})

test('trims raw HTML at a related/recommended marker', () => {
  const html = '<img src="/main.jpg"><div>为你推荐</div><img src="/rec.jpg">'
  const trimmed = trimHtmlAtRelatedSection(html)
  assert.ok(trimmed.includes('/main.jpg'))
  assert.equal(trimmed.includes('/rec.jpg'), false)
  assert.equal(trimHtmlAtRelatedSection('<img src="/only.jpg">'), '<img src="/only.jpg">')
})

test('extracts Open Graph, lazy images, srcset and video posters from HTML', () => {
  const html = `
    <html><head>
      <meta property="og:image" content="https://news.example.com/hero.jpg">
      <meta name="twitter:image" content="/twitter.png">
    </head><body>
      <img src="data:image/gif;base64,AAAA" data-src="/lazy-1.jpg" alt="Lazy one">
      <img srcset="small.jpg 320w, https://news.example.com/big.jpg 1280w" alt="Big one">
      <video poster="https://news.example.com/thumb.jpg"></video>
    </body></html>`
  const found = extractHtmlImageCandidates(html, 'https://news.example.com/article')
  assert.deepEqual(found.map(item => item.url), [
    'https://news.example.com/hero.jpg',
    'https://news.example.com/twitter.png',
    'https://news.example.com/lazy-1.jpg',
    'https://news.example.com/big.jpg',
    'https://news.example.com/thumb.jpg',
  ])
  assert.equal(found[2].alt, 'Lazy one')
  assert.equal(found[3].alt, 'Big one')
})

test('sniffs supported image signatures', () => {
  assert.equal(sniffImageMediaType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'image/png')
  assert.equal(sniffImageMediaType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), 'image/jpeg')
  assert.equal(sniffImageMediaType(Buffer.from('RIFF0000WEBP', 'ascii')), 'image/webp')
  assert.equal(sniffImageMediaType(Buffer.from('GIF89a', 'ascii')), 'image/gif')
  assert.equal(sniffImageMediaType(Buffer.from('<html>', 'ascii')), undefined)
})
