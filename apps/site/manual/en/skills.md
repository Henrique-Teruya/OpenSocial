# Use the TikTok skills

The installer includes eight guides for caption writing, content planning, audience research, trends, hooks, profile review, repurposing and copy review.

Run `opensocial skills list` to see skill names and `opensocial skills read opensocial-tt-caption-writer` to open a guide offline. Give the assistant a finished video’s topic, audience and target account. Ask for a caption and hashtags, then adjust the copy in the preview. The assistant can query data the account has authorized in OpenSocial. MCP clients can read the same bundled instructions as resources at `opensocial://skills/{name}`, for example `opensocial://skills/opensocial-tt-caption-writer`.

For an external client, run `opensocial agents setup codex`, `opensocial agents setup claude` or `opensocial agents setup antigravity`. Start a new agent session and call `agents_connection`. Review the video, account, caption and scheduled time before publishing.
