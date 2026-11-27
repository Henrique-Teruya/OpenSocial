# Organizar a biblioteca de mídias

Reutilize um arquivo pronto em várias publicações.

![Organizar a biblioteca de mídias](../media/library.webp)

## No estúdio

1. Em **Biblioteca**, filtre pelo projeto e use **Enviar mídia**. Selecione um vídeo pronto e aguarde a miniatura. Para localizar um vídeo, pesquise pelo nome.
2. Abra o cartão para reproduzir ou inspecionar o arquivo e seus metadados. Para removê-lo, escolha **Excluir mídia** e confirme. Em **Nova publicação**, escolha o vídeo pronto. Agentes usam `media_list` e `media_preview` e guardam o ID, pois os links de reprodução expiram.

## Conferir o resultado

Se o arquivo excede o limite, consulte `maxUploadBytes` em `/api/v1/info`. Uma mídia usada por publicações pode ter sua exclusão bloqueada. Confira os vínculos antes de excluir.
