// Operational scopes available when a tool connects to the owner's studio.
export const studioAccess = {
  read: 'Consultar o estúdio',
  projects: 'Gerenciar projetos',
  media: 'Gerenciar mídias',
  accounts: 'Conectar e gerenciar contas',
  publish: 'Publicar e agendar',
  analytics: 'Consultar métricas',
} as const
export const studioScopes = Object.keys(studioAccess) as (keyof typeof studioAccess)[]
