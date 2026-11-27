# Approve batches and investigate failures

The owner reviews destinations scheduled beyond the delegation's expiry.

![Approve batches and investigate failures](../media/review.webp)

## In the studio

1. Follow the approval link to open the batch in **Revisão de agendamentos**. Check the preview, account, caption, visibility and time. Confirm your review and approve the reviewed items or decline pending ones. TikTok requires individual confirmation.
2. In **Publicações**, open the destination and inspect its history. Scheduled means the studio recorded the job. Confirmed means the provider acknowledged it. For an uncertain result, inspect the network and choose **Reconciliar resultado** when a recoverable reference exists.

## Check the result

In `batches_status`, use `problems[].code`, `message`, `operation` and `action` to address the affected destination. Retain `publicationId` and `remoteId` and avoid resending an uncertain item.
