# Contrato de integração

Cada integração anuncia as capacidades que oferece. YouTube e Instagram incluem autorização, troca e renovação de token, validação da mídia, envio e insights. TikTok usa Login Kit para identificar a conta. Direct Post, leitura de vídeos públicos e seguidores exigem escopos e configuração próprios. O núcleo trabalha com conta, arquivo pronto e payload por destino. As diferenças de plataforma ficam em `packages/integrations`.

1. `accounts_connect` cria um fluxo curto, vinculado ao workspace e ao titular. A resposta contém ID, URL oficial e estado `action_required`.
2. O titular conclui o OAuth. O callback valida o estado e a sessão, reavalia o acesso, troca o código e confere a identidade remota. Reconectar conserva o ID da conta local e valida o destino original.
3. A descoberta retorna conexão, publicação, analytics, agendamento nativo conhecido e indicação de simulação. Um recurso depende da configuração da instalação, dos escopos concedidos e do estado atual da conta.
4. A prévia produz erros por destino. O worker consulta a autorização novamente antes de executar. A renovação é serializada por credencial; tokens e URLs de sessão de transporte ficam cifrados.
5. O adaptador devolve processamento ou confirmação, com checkpoint quando necessário. O histórico registra uma rejeição ou incerteza sanitizada. O simulador só pode ser criado quando habilitado pelo operador.

## Adicionar outra rede

Registrar suas configurações e escopos, implementar os passos oficiais, adicionar validações ao contrato e fixtures de sucesso, 429, expiração e perda de resposta. Documentar os requisitos em [viabilidade](02-api-feasibility.md). Uma rede só entra no grupo homologado após um percurso real e autorizado. O domínio usa o identificador local da conta para manter o histórico mesmo após desconexão.
