# Analytics e exportação

Cada confirmação cria quatro tarefas duráveis para aproximadamente 1h, 24h, 7d e 30d depois. O worker consulta a conta que publicou e registra plataforma, métrica, versão, unidade, período retornado e horário da coleta. Uma repetição tem a mesma chave de snapshot. O painel e o agente consultam a mesma série.

| Resposta | Interpretação na interface e no CSV |
|---|---|
| `available`, valor numérico 0 | Zero medido pelo provedor. |
| `pending`, valor nulo | Ainda falta a coleta ou o relatório correspondente ao período. |
| `unavailable`, valor nulo | A fonte ou o acesso da conta não fornece a métrica. O simulador devolve esse estado para contadores sociais. |

YouTube consulta visualizações, curtidas, comentários, compartilhamentos e minutos estimados assistidos por vídeo. Instagram consulta os insights registrados para Reels. A definição do período do relatório do YouTube difere de um contador vitalício do Instagram. Cada célula deve ser lida com sua origem e período. Consultas com filtros de projeto, plataforma, conta e período servem tanto a `analytics_list` quanto a `analytics_csv`. O cliente percorre páginas para exportar o resultado completo. O CSV neutraliza fórmulas introduzidas por nomes e legendas.

O painel agrupa o ranking de visualizações por rede e usa o último valor medido para cada vídeo. Tempo de retenção, séries de seguidores e recomendação de melhores horários dependem de dados suficientes, compatibilidade semântica e usos autorizados. Não há pontuação global entre redes. Para política de armazenamento e encerramento de acesso, consultar [segurança](09-security-deployment.md) e as [políticas do YouTube](https://developers.google.com/youtube/terms/developer-policies).
