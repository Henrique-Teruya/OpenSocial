# Aprovar lotes e investigar falhas

O titular revisa os destinos cujo horário ultrapassa a validade da delegação.

![Aprovar lotes e investigar falhas](../media/review.webp)

## No estúdio

1. Siga o link de aprovação para abrir o lote em **Revisão de agendamentos**. Confira a prévia, o destino, a legenda, a visibilidade e o horário. Marque a confirmação e aprove os itens revisados ou recuse os pendentes. O TikTok tem confirmação individual.
2. Em **Publicações**, abra o destino e confira o histórico. Agendada significa que o estúdio registrou o trabalho. Confirmada indica confirmação do provedor. Se aparecer resultado incerto, confira a rede e use **Reconciliar resultado** quando houver uma referência recuperável.

## Conferir o resultado

Em `batches_status`, use `problems[].code`, `message`, `operation` e `action` para agir no destino afetado. Guarde `publicationId` e `remoteId` e evite reenviar um item incerto.
