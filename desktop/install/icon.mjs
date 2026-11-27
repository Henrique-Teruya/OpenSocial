// ICNS supports PNG payloads at the standard icon and Retina resolutions.
import { writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
const source = new URL('../../apps/web/public/opensocial-ai-tiktok-1024.png', import.meta.url)
const entries = [
  ['icp4', 16],
  ['icp5', 32],
  ['icp6', 64],
  ['ic07', 128],
  ['ic08', 256],
  ['ic09', 512],
  ['ic10', 1024],
]
const chunk = (tag, data) => {
  const header = Buffer.alloc(8)
  header.write(tag, 0, 4, 'ascii')
  header.writeUInt32BE(data.length + 8, 4)
  return Buffer.concat([header, data])
}
const images = []
for (const [tag, size] of entries) {
  const png = await sharp(fileURLToPath(source))
    .resize(size, size, { fit: 'contain', background: '#00000000' })
    .png()
    .toBuffer()
  images.push(chunk(tag, png))
}
await writeFile(process.argv[2], chunk('icns', Buffer.concat(images)))
