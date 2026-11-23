# Verificação e evidências

A integração contínua instala dependências e FFmpeg, verifica TypeScript, executa os testes, compila o painel e valida a configuração Compose. Os testes usam usuários temporários, PostgreSQL embutido e um MP4 gerado localmente. Nenhuma credencial social é necessária.

| Trilha | Casos e aceite |
|---|---|
| Contrato e paridade | Comparar nomes do catálogo REST/OpenAPI com tools/list retornado a um cliente MCP real. Consultar identidade via tools/call. Mesma intenção repetida devolve o mesmo recurso; payload diferente sob a mesma chave resulta em conflito. |
| Dados e autorização | Credencial com uma conta não acessa a segunda. Outro workspace não consegue obter a prévia do arquivo. Revogar antes do envio impede o worker de publicar. |
| Publicação | Ingerir vídeo com FFprobe, validar legenda específica, agendar dois destinos, cancelar apenas um, observar processamento antes de confirmação e preservar a referência remota. |
| Upload e analytics | Reproduzir intervalo de bytes, rejeitar link inválido, distinguir pendência e indisponibilidade, exportar CSV. |
| OAuth MCP | Registrar cliente público, obter consentimento, verificar S256 e URI de retorno, recusar verificador incorreto e reuso do código, conferir limitação por conta. |
| Falhas e rede real | Exercitar resposta perdida, expiração, 429 e reinício com fixtures. Confirmar separadamente conexão OAuth, upload, processamento, link público se disponível e insight autorizado no console de cada rede. |
| Interface e disponibilidade | Navegar com teclado e testar login, criação de projeto, upload, agenda, consentimento e revogação no navegador. Revisar variantes mobile, desktop e tema escuro. |

## Critérios quantitativos de aceitação operacional

No ambiente de referência da instalação, sem throttling externo, agendar 100 destinos e medir a diferença entre vencimento e início da tentativa. Meta de p95 até 60 segundos. Registrar hardware, concorrência e versão antes de publicar resultados. Repetir com interrupção e restauração do worker. Medir carregamento do painel e lentidão das consultas separadamente de transferência de vídeo e latência de cada rede.

Uma validação simulada não autoriza marcar um adaptador como homologado. Registrar a data do teste, escopos e evidência sanitizada em cada instalação que for usar contas reais.


O teste de recuperação copia uma base PGlite após o primeiro checkpoint, inicia o worker em uma cópia restaurada e exige 100 IDs remotos simulados distintos. O teste de navegador usa um processo real do conector local por stdio, abre outra sessão por MCP HTTP e verifica o mesmo arquivo e rascunho no Chrome em desktop e mobile.

Para exercitar PostgreSQL, SeaweedFS e Redis juntos, construa a imagem com `docker compose build api` e execute `BROWSER_CHANNEL=chrome bash scripts/verify-compose.sh`. O exercício cria um projeto Compose descartável com nome único, realiza o percurso no navegador, exporta banco e objetos, substitui apenas os volumes desse projeto, restaura e confere o tamanho do vídeo e a confirmação da publicação. A instalação principal conserva seus volumes.

## Execução local em 19/11/2026

A suíte com dez casos passou, incluindo autorização e PKCE, aprovação humana, convites, upload real com FFprobe, fixtures de Instagram e YouTube e recuperação. Na execução com uma base PGlite restaurada e workers locais, 100 destinos de simulação atingiram confirmação com 100 IDs distintos. O p95 entre reinício do processamento e despacho foi de 4,728 s nessa execução. Esse número representa o ambiente de teste local e exclui as APIs externas.

No exercício Docker da mesma data, o Chrome e os clientes MCP stdio e HTTP operaram sobre PostgreSQL, Redis/BullMQ e SeaweedFS. Após substituir os volumes da instalação de ensaio e restaurar o dump e os objetos, a conta voltou a autenticar, o post conservou o ID remoto simulado e o vídeo restaurado pôde ser baixado com o tamanho original. A instalação principal respondeu a `/health` e publicou 40 operações com esquemas de resposta no OpenAPI. A homologação nas redes reais continua dependente das credenciais e dos acessos do operador.

## Chat e conexões

A suíte ampliada tem 14 testes. Cobre upload de vídeo, áudio e imagem, versões de conversa, cancelamento, retomada, revogação da ponte, isolamento de modelos por provedor e retorno OAuth com respostas de ensaio das três redes. No Chrome, o teste percorre Configurações, conexão de teste, seleção de modelo, inclusão e inspeção do Markdown, envio e reabertura da conversa.

O ensaio opcional `node --import tsx tests/studio-live.mts` usa uma conta local autenticada do Codex, Docker e mídia sintética. Ele aciona o pareamento em um workspace temporário, envia um vídeo, pede tipografia animada e uma segunda versão e compara os quadros decodificados com o original. Use `STUDIO_TEST_PROVIDER=antigravity` ou `claude` para trocar de provedor. O ensaio usa a cota do provedor selecionado.
