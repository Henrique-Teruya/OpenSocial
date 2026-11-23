CREATE TABLE auth_user(id text primary key,name text not null,email text unique not null,verified boolean not null default false,image text,created timestamptz not null,updated timestamptz not null);
CREATE TABLE auth_session(id text primary key,expires timestamptz not null,token text unique not null,created timestamptz not null,updated timestamptz not null,ip text,ua text,user_id text not null references auth_user on delete cascade);
CREATE TABLE auth_account(id text primary key,account_id text not null,provider text not null,user_id text not null references auth_user on delete cascade,access_token text,refresh_token text,id_token text,access_expires timestamptz,refresh_expires timestamptz,scope text,password text,created timestamptz not null,updated timestamptz not null,unique(provider,account_id));
CREATE TABLE auth_verification(id text primary key,identifier text not null,value text not null,expires timestamptz not null,created timestamptz,updated timestamptz);
CREATE TABLE agent_clients(id text primary key,name text not null,redirects text[] not null);
CREATE TABLE agent_codes(digest text primary key,client_id text references agent_clients,redirect_uri text not null,challenge text not null,grant_id text references grants,expires_at timestamptz not null);

