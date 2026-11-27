# Criar, publicar ou agendar um vídeo

Prepare texto e opções para cada destino e revise a prévia.

![Criar, publicar ou agendar um vídeo](../media/publish.webp)

## No estúdio

1. Abra **Nova publicação**, selecione um vídeo, informe legenda e hashtags e marque as contas. No YouTube confira título, visibilidade e público infantil. No Instagram confira os requisitos do Reel. Para TikTok, revise o perfil, a privacidade permitida e os controles de interação.
2. **Agendar no melhor horário** mostra uma sugestão por conta no fuso escolhido. Você pode configurar horários preferidos da conta, escolher uma data, publicar agora ou salvar um rascunho. Revise o texto, a conta e o horário antes de confirmar. No TikTok, o titular escolhe a privacidade e confirma cada vídeo.

## Como o horário é escolhido

O OpenSocial consulta o calendário da conta e evita horários já ocupados. Instagram e TikTok podem usar o histórico autorizado da própria conta. O cálculo compara janelas com pelo menos três vídeos publicados nos últimos 90 dias, usando visualizações coletadas aproximadamente 24 horas após cada confirmação. Para YouTube, a sugestão usa o calendário e os horários preferidos. Quando não há dados comparáveis nem preferências cadastradas, a primeira estimativa é o próximo dia livre às 18h no fuso escolhido.

Se a máquina estiver desligada e o horário passar por mais de cinco minutos antes de começar o envio, a publicação pede revisão. Abra a publicação para reagendar ou publicar agora. Uma tentativa que já chegou à rede continua pelo acompanhamento do envio original.

## Publicar pelo terminal

Use um vídeo da biblioteca e a conta devolvida por `opensocial accounts list`. Salve este conteúdo como `pedido.json`, substituindo os IDs.

```json
{
  "mediaId": "MEDIA_ID",
  "target": { "accountId": "ACCOUNT_ID" },
  "caption": "Trilha ao amanhecer",
  "hashtags": ["trilha"],
  "timezone": "America/Sao_Paulo",
  "mode": "best"
}
```

Execute `opensocial publications post pedido.json --dry-run`. Revise a prévia e copie os campos `requestKey` e `at` da resposta para `opensocial publications post pedido.json --confirm --key CHAVE --at HORARIO_ISO`. Reutilize a mesma chave e o mesmo horário para retomar esse pedido. Para publicar imediatamente, use `"mode": "now"` e confirme com a chave. Para uma data específica, use `"mode": "schedule"` e inclua `at` com o deslocamento do fuso no JSON. O TikTok abre uma revisão do titular pelo endereço retornado.

Use `opensocial schedule windows --account ACCOUNT_ID --windows 12:00,18:00` para salvar horários diários e `opensocial schedule suggest --account ACCOUNT_ID --timezone America/Sao_Paulo` para consultar a próxima janela. Após a publicação, `opensocial analytics list --account ACCOUNT_ID` retorna as medições disponíveis.

## Conferir o resultado

Confira cada destino em **Publicações**. Uma falha pode afetar apenas uma conta. Abra a linha correspondente e guarde seu ID antes de repetir qualquer ação.

Abra uma publicação confirmada em **Publicações** ou no **Calendário** para ver os totais de visualizações, curtidas e comentários fornecidos pela rede. Um traço indica que o contador está indisponível. No TikTok, a consulta requer um vídeo público e acesso de leitura na conta.
