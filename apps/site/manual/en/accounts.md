# Connect a social account

Check identity and publishing permission before choosing a video.

![Connect a social account](../media/accounts.webp)

## In the studio

1. Open **Contas** and choose an enabled network. In the official OpenSocial flow, copy the displayed authorization code, open the provided link and confirm the code. After granting access at the provider, return and choose **Concluí a autorização**. A self-hosted operator can configure a separate developer application with the callback shown in settings.
2. Sign in at the provider. Choose the YouTube channel by @handle even if the display name uses another language. Select the professional Instagram profile authorized by Meta. For TikTok, authorize the profile and check that both the installation and the account support Direct Post at the chosen visibility.

## Check the result

On return, check the photo, name and handle on the card. Run `opensocial accounts list --json` and inspect `diagnosis.blocked`, `mode` and `confirmation`. Reconnect the indicated profile when permissions are missing. Disconnecting removes local access and stored metrics for that account.
