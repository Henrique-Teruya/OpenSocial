import { pgTable, text, timestamp, boolean } from 'drizzle-orm/pg-core'
const date = (name: string) => timestamp(name, { withTimezone: true })
export const user = pgTable('auth_user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('verified').notNull(),
  image: text('image'),
  createdAt: date('created').notNull(),
  updatedAt: date('updated').notNull(),
})
export const session = pgTable('auth_session', {
  id: text('id').primaryKey(),
  expiresAt: date('expires').notNull(),
  token: text('token').notNull().unique(),
  createdAt: date('created').notNull(),
  updatedAt: date('updated').notNull(),
  ipAddress: text('ip'),
  userAgent: text('ua'),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
})
export const account = pgTable('auth_account', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider').notNull(),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: date('access_expires'),
  refreshTokenExpiresAt: date('refresh_expires'),
  scope: text('scope'),
  password: text('password'),
  createdAt: date('created').notNull(),
  updatedAt: date('updated').notNull(),
})
export const verification = pgTable('auth_verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: date('expires').notNull(),
  createdAt: date('created'),
  updatedAt: date('updated'),
})
