import { z } from 'zod'
import { id, zone } from './catalog.ts'

export const proposal = z
  .object({
    mediaId: id,
    caption: z.string().max(12000),
    hashtags: z.array(z.string().max(100)).max(100),
    targets: z
      .array(
        z.object({
          accountId: id,
          title: z.string().max(100).optional(),
          visibility: z.enum(['private', 'unlisted', 'public']).optional(),
          madeForKids: z.boolean().optional(),
        }),
      )
      .min(1)
      .max(20)
      .refine(
        (targets) => new Set(targets.map((t) => t.accountId)).size === targets.length,
        'Conta repetida na proposta.',
      ),
    mode: z.enum(['best', 'schedule', 'now']).default('best'),
    localTime: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
      .optional(),
    timezone: zone.optional(),
  })
  .refine(
    (p) => p.mode !== 'schedule' || !!(p.localTime && p.timezone),
    'Informe o horário e o fuso da publicação.',
  )
