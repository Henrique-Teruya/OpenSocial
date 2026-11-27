ALTER TABLE social_accounts ADD COLUMN publishing_windows text[] NOT NULL DEFAULT '{}';
CREATE INDEX publications_account_schedule ON publications(account_id,due_at) WHERE status IN ('scheduled','sending','processing','confirmed')
