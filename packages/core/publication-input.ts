import { z } from 'zod'
import { id, iso, zone } from './catalog.ts'

export const tiktokPrivacyLevels = [
  'PUBLIC_TO_EVERYONE',
  'FOLLOWER_OF_CREATOR',
  'MUTUAL_FOLLOW_FRIENDS',
  'SELF_ONLY',
] as const
export const tiktokOptions = z.strictObject({
  privacy: z.enum(tiktokPrivacyLevels).optional(),
  comment: z.boolean().optional(),
  duet: z.boolean().optional(),
  stitch: z.boolean().optional(),
  commercial: z.boolean().optional(),
  ownBrand: z.boolean().optional(),
  brandedContent: z.boolean().optional(),
  aiGenerated: z.boolean().optional(),
})
const caption = z.string().max(12000)
const hashtags = z.array(z.string().max(100)).max(100)
export const publicationOptions = z.strictObject({
  caption: caption.optional(),
  hashtags: hashtags.optional(),
  title: z.string().max(200).optional(),
  visibility: z.enum(['public', 'unlisted', 'private']).optional(),
  coverMs: z.number().int().nonnegative().optional(),
  madeForKids: z.boolean().optional(),
  tiktok: tiktokOptions.optional(),
})

export const plannedVideo = z.strictObject({
  mime: z.enum(['video/mp4', 'video/quicktime']),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  duration: z.number().positive(),
  size: z.number().int().positive(),
  codec: z.string().min(1).max(40),
  audioCodec: z.string().min(1).max(40).nullable().default(null),
})
const upload = z.strictObject({
  name: z
    .string()
    .min(1)
    .max(140)
    .regex(/^[^/\\\u0000-\u001f]+$/),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  metadata: plannedVideo,
})
const selector = z.union([
  z.strictObject({ accountId: id }),
  z.strictObject({
    platform: z.enum(['youtube', 'instagram', 'tiktok']),
    handle: z
      .string()
      .max(128)
      .regex(/^@[^\s@/?#]+$/u),
  }),
])
const batchItem = z.strictObject({
  itemId: id,
  caption: caption.default(''),
  hashtags: hashtags.default([]),
  targets: z
    .array(z.strictObject({ account: selector, at: iso, options: publicationOptions.default({}) }))
    .min(1)
    .max(20),
  source: z.union([z.strictObject({ mediaId: id }), z.strictObject({ upload })]),
})
export const batchManifest = z.strictObject({
  version: z.literal(1),
  batchId: z.uuid(),
  projectId: id,
  timezone: zone,
  items: z.array(batchItem).min(1).max(50),
})
export const localBatchManifest = batchManifest.extend({
  items: z
    .array(
      batchItem.extend({
        source: z.union([
          z.strictObject({ mediaId: id }),
          z.strictObject({ file: z.string().min(1).max(4096) }),
        ]),
      }),
    )
    .min(1)
    .max(50),
})
export type BatchManifest = z.infer<typeof batchManifest>
export const batchTargetKey = z.strictObject({ itemId: id, accountId: id })
