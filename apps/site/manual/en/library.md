# Organize the media library

Reuse a ready asset across publications.

![Organize the media library](../media/library.webp)

## In the studio

1. In **Biblioteca**, filter by project and choose **Enviar mídia**. Select a finished video and wait for its thumbnail. Search by filename to locate it again.
2. Open the card to preview the file and inspect its metadata. To remove it, choose **Excluir mídia** and confirm. In **Nova publicação**, select a ready video. Agents use `media_list` and `media_preview` and retain the ID because preview links expire.

## Check the result

If a file exceeds the limit, check `maxUploadBytes` at `/api/v1/info`. A scheduled or published post can prevent deletion of its video. Check references before deleting.
