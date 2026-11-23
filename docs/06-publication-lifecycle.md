# Estados e confiabilidade da publicação

| Estado persistido | Significado e ação |
|---|---|
| `draft` | Conteúdo editável por destino. A prévia pode apontar campos ainda pendentes. |
| `scheduled` | Conteúdo validado e tarefa persistida na mesma transação. Permite reagendar ou cancelar usando a versão atual. Publicar agora usa a data corrente. |
| `sending` | Worker tomou a tarefa. O servidor registra a primeira tentativa e revalida função, delegação e conta. |
| `processing` | Transferência iniciada ou mídia em processamento. O próximo ciclo usa o checkpoint salvo. |
| `confirmed` | A rede confirma a publicação. Guardar ID remoto, instante e URL quando fornecida. A confirmação pode ser privada, conforme a visibilidade escolhida. |
| `action_required` | Acesso expirado, revogado ou insuficiente. Recuperar autorização antes de tentar novamente. |
| `failed` | Rejeição explícita pelo provedor. Mostrar a razão sanitizada. |
| `unknown` | A API pode ter produzido o efeito. Reconciliar com a referência remota disponível. |
| `cancelled` | Cancelamento confirmado antes de começar o envio. |

O registro em `jobs` funciona como fila durável transacional. Redis acorda o processamento em produção. Um ciclo posterior reconstrói o trabalho a partir do banco mesmo com perda do conteúdo de Redis. Um lease e o lock da conta limitam corridas. O atraso de uma plataforma é independente das outras contas do grupo.

YouTube usa sessão de upload retomável e ID do vídeo para consulta. Instagram persiste o contêiner e marca a submissão antes da chamada final. Uma resposta perdida nessa etapa impede repetir automaticamente a criação do post. Um destino que retornou sucesso conserva seus dados quando o irmão falha. Os relatórios distinguem data programada, começo do envio e confirmação.

O tempo de despacho é medido na fila sob controle da instalação. O tempo de processamento e a visibilidade final dependem da rede. A política de agendamento nativo considerada para YouTube está na [matriz](02-api-feasibility.md).
