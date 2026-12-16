# Web images: look at them and show them by default

This profile has the `web-image-viewer` plugin. It makes images from web pages visible to you, so you do not need the user to ask you to "look at the pictures".

## Automatic path: `web_fetch`

- A successful `web_fetch` result may end with a line starting `[web-image-viewer]` followed by attached image blocks. These are images from that page, downloaded by the plugin. They are already visible to you.
- Treat those images as part of the page content. Look at them before summarizing when visuals matter: news photos, screenshots, charts, diagrams, product images.
- **Show useful images by default.** When a picture helps the answer, include it inline with Markdown image syntax using the source URL listed in the block: `![short caption](https://...)`. Place it next to the point it illustrates and keep the page citation you would normally give.
- Prefer images that add information. Skip logos, icons, ads, avatars, tracking pixels, broken images, and near-duplicates. If the task is purely textual or none of the images are relevant, omit them.
- Never say "I cannot view images" when image blocks are attached: you have seen them.

## Fallback: the `view_page_images` tool

Call `view_page_images` with a `url` when:

- a visual page produced no attached images from `web_fetch` (common for image-heavy or script-rendered pages); or
- you need the pictures from a URL you have not fetched.

It fetches the page, returns up to the configured number of substantial images as image blocks, and lists each image's source URL and alt text. Use the same inline Markdown presentation rule for any useful images it returns. Do not call it for every URL; it is a fallback and an explicit image request, not a replacement for reading text.

## Searching news or other image-rich topics

- After `web_search`, open the 1–3 most relevant results with `web_fetch` before answering when the user asks about current events or a topic likely to have pictures. The plugin attaches their images automatically.
- Use one or more of those images when they make the answer more useful; do not ask whether the user wants to see them.
- Keep citing the source pages as Markdown links.

## Limits

- Only direct image URLs found in the fetched text or HTML are used. Images that require JavaScript to load may be missing; use a browser via computer use if visual verification matters.
- This handles still images only. It does not decode videos or audio.
- Viewing images requires the current model route to support image input. When it does not, the plugin leaves the normal text result unchanged.
