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
  lastWorkspaceId: text('last_workspace_id').references(() => organization.id, {
    onDelete: 'set null',
  }),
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
  activeOrganizationId: text('active_organization_id').references(() => organization.id, {
    onDelete: 'set null',
  }),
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
export const organization = pgTable('workspaces', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  logo: text('logo'),
  createdAt: date('created_at').notNull().defaultNow(),
  metadata: text('metadata'),
})
export const member = pgTable('members', {
  id: text('id').notNull().unique(),
  organizationId: text('workspace_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull(),
  role: text('role').notNull(),
  createdAt: date('created_at').notNull().defaultNow(),
})
export const invitation = pgTable('auth_invitation', {
  id: text('id').primaryKey(),
  organizationId: text('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'cascade' }),
  email: text('email').notNull(),
  role: text('role').notNull(),
  status: text('status').notNull(),
  expiresAt: date('expires_at').notNull(),
  createdAt: date('created_at').notNull().defaultNow(),
  inviterId: text('inviter_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
})
