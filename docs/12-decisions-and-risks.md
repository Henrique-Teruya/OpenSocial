# Decisões e riscos de lançamento

| Decisão | Motivo e consequência |
|---|---|
| Agente externo, com Codex local primeiro | O modelo é escolhido pelo usuário. MCP e REST fornecem acesso tipado e rastreável ao domínio. A implementação pode ser usada sem contrato com um provedor de LLM. |
| Delegação revogável por workspace | Operação por conta suporta autonomia explícita. Ampliação da própria delegação e consentimentos externos exigem o titular. O worker reavalia a autorização. |
| API dedicada e worker | A interface web, os clientes de agentes e o processamento em segundo plano podem evoluir e reiniciar independentemente. |
| Agendamento pelo servidor | Oferece comportamento consistente em YouTube e Instagram e mantém registro local de vencimento, cancelamento e entrega real. |
| S3 e SeaweedFS | Instalação independente de nuvem com endpoints S3. Instalações existentes podem fornecer armazenamento compatível. O repositório comunitário MinIO foi arquivado em abril de 2026. [SeaweedFS](https://github.com/seaweedfs/seaweedfs) · [MinIO](https://github.com/minio/minio) |
| Edição comercial | A Seele 7th opera o serviço por assinatura e os aplicativos das redes sociais. Consulte a [licença desta edição](../LICENSE). |

## Referências de produto verificadas em 19/11/2026

Postiz usa AGPL e publicou release em 13 de novembro. É referência para scheduling e uso por agentes. OpenPost usa AGPL-3.0-only e publicou release em 16 de novembro; ilustra integração com clientes externos e empacotamento auto-hospedado. openPublish usa AGPL e foi arquivado em 14/09/2026; sua fila e composer servem como referência histórica. As decisões do OpenSocial vêm dos requisitos próprios e das APIs oficiais. [Postiz](https://github.com/gitroomhq/postiz-app/releases) · [OpenPost](https://github.com/getopenpost/openpost/releases) · [openPublish](https://github.com/azeemkafridi/openpublish)

## Checklist da instalação

- [ ] Guardar chaves de instalação e backup antes da entrada de conteúdo real.
- [ ] Validar origem HTTPS, callbacks exatos e entrega externa de mídia do Instagram.
- [ ] Configurar apenas provedores que o operador está autorizado a usar e testar as permissões concedidas.
- [ ] Reproduzir envio e consulta pelo Codex com uma delegação de escopo limitado.
- [ ] Registrar evidência de processamento e confirmação em conta real para cada rede anunciada.
- [ ] Exercitar perda de resposta, revogação, restauração e expurgo conforme a política da plataforma.
- [ ] Medir despacho e verificar acessibilidade no hardware e navegador de referência.

Os bloqueios externos para homologação são o projeto Google, um canal autorizado, o aplicativo Meta, a conta profissional e as revisões requeridas para o público atendido. TikTok e X dependem ainda da adequação de uso ou dos créditos contratados pelo operador.

A descoberta de modelos usa os recursos publicados pelo CLI instalado. Versões antigas do Antigravity podem expor apenas o modelo padrão. Login, plano e cotas de cada provedor determinam a disponibilidade da execução. As contas do workspace compartilham o catálogo que o proprietário conectou.
