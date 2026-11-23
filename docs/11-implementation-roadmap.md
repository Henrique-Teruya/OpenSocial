# Roteiro e dependências

Cada tarefa termina quando o comportamento passa pelo ponto de entrada normal, sua política de acesso foi exercitada, existe evidência reproduzível e sua documentação corresponde à versão. Esse critério de pronto aplica-se a todas as linhas.

| Ordem e objetivo | Dependência | Módulos | Critério de aceite e teste |
|---|---|---|---|
| 1. Inicializar uma instalação | Node 24 ou Docker | scripts, Compose, configuração | Instalação limpa gera segredos locais, inicia os serviços e responde ao health check. |
| 2. Autenticar e isolar equipes | 1 | database, api/auth | Usuários entram em seus workspaces; um ID de outro workspace não permite acesso. |
| 3. Centralizar operações e delegações | 2 | core, api, connector | A mesma operação funciona via REST e MCP; escopos e revogação impedem execução indevida. |
| 4. Receber mídia | 2–3, FFprobe | storage, biblioteca, conector | MP4 local tem metadados inspecionados e prévia autenticada ou assinada; arquivo inválido apresenta erro. |
| 5. Compor por destino | 4 | core, composer | Uma intenção cria rascunhos independentes; legenda e visibilidade finais são verificáveis antes do envio. |
| 6. Despachar e reconciliar | 5 | worker, jobs, histórico | Publicar agora, agendar, reagendar e cancelar. Reenvio da mesma intenção não duplica o post. |
| 7. Ligar YouTube | 6, cliente Google e canal | integrations, OAuth | Confirmar processamento, visibilidade e identidade remota em canal autorizado; tratar retomada e perda de resposta. |
| 8. Ligar Instagram | 6, aplicativo Meta, conta profissional e HTTPS | integrations, OAuth, entrega de mídia | Confirmar ciclo do contêiner e Reel na conta correta. Esperar App Review quando necessário. |
| 9. Medir | 6–8 | snapshots, analytics, CSV | Abrir um destino confirmado e conferir origem, período, valor e disponibilidade na UI e via MCP. |
| 10. Distribuir e recuperar | 1–9 | README, Docker, CI, backup | Operador reproduz o percurso do arquivo local ao histórico e restaura banco e mídia em instalação isolada. |
| 11. Viabilizar publicação no TikTok | elegibilidade, revisão e UX do criador | futuro adaptador Direct Post | Aprovação e consentimento demonstrados no cenário do operador; validar limites e políticas de retenção. |
| 12. Viabilizar X | app, créditos e orçamento | futuro adaptador X | Teste de publicação e consulta com limites de custo explícitos. |

Para a primeira entrega pública, YouTube pode ser anunciado separadamente quando estiver homologado. Instagram fica condicionado ao acesso obtido. A oferta de um conector é distinta da autorização de cada instalação para publicar em produção.

O percurso de edição inclui conexão de IA por provedor, seleção de modelo, upload multimídia, composição com Markdown, execução local e devolução da mídia versionada. A biblioteca aceita as mídias novas junto aos vídeos anteriores à migração.
