# Analytics e exportação

Cada confirmação cria quatro tarefas duráveis para aproximadamente 1h, 24h, 7d e 30d depois. O worker consulta a conta que publicou e registra plataforma, métrica, versão, unidade, período retornado e horário da coleta. Uma repetição tem a mesma chave de snapshot. O painel e o agente consultam a mesma série.

O publicador também coleta os contadores atuais de publicações confirmadas nos últimos 30 dias que ainda não têm visualizações medidas. Essa coleta usa a API da rede e registra a data em que a resposta chegou. Em **Publicações** e no **Calendário**, os detalhes tentam consultar os contadores atuais e identificam os valores recuperados de uma coleta anterior quando necessário.

| Resposta | Interpretação na interface e no CSV |
|---|---|
| `available`, valor numérico 0 | Zero medido pelo provedor. |
| `pending`, valor nulo | Ainda falta a coleta ou o relatório correspondente ao período. |
| `unavailable`, valor nulo | A fonte ou o acesso da conta não fornece a métrica. O simulador devolve esse estado para contadores sociais. |

YouTube consulta visualizações, curtidas, comentários, compartilhamentos e minutos estimados assistidos por vídeo. Instagram consulta os insights registrados para Reels. A definição do período do relatório do YouTube difere de um contador vitalício do Instagram. Cada célula deve ser lida com sua origem e período. Consultas com filtros de projeto, plataforma, conta e período servem tanto a `analytics_list` quanto a `analytics_csv`. O cliente percorre páginas para exportar o resultado completo. O CSV neutraliza fórmulas introduzidas por nomes e legendas.

O painel apresenta os últimos 30 dias por padrão. `analytics_overview` conserva a última medição de cada vídeo, métrica e dia no fuso solicitado. Cada ponto soma os valores conhecidos no intervalo até aquela data. O ranking usa a última medição de visualizações de cada vídeo dentro do intervalo. Os valores representam contagens acumuladas medidas nesse período.

A coleta de audiência registra até uma leitura diária por conta conectada. No YouTube, o gráfico mostra inscritos. O TikTok usa `video.list` para contadores de vídeos públicos e `user.info.stats` para seguidores. Os escopos são solicitados quando habilitados na instalação. O histórico de audiência começa com a primeira leitura disponível. Para armazenamento e encerramento de acesso, consultar [segurança](09-security-deployment.md) e as [políticas do YouTube](https://developers.google.com/youtube/terms/developer-policies).
