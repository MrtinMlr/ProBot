# Security Policy

Report vulnerabilities privately to the maintainer via Telegram support
(@prmpli). Please do not open public issues for security problems, and do
not include tokens, passwords, or other users' data in a report.

No bot token or deploy token is stored in this repository; deploy
credentials live only in GitHub Actions secrets.


## Local deploy snapshot
`tgcloud fetch` writes a plaintext copy of the deployed config (including
the live CardGozar key) under `.tgcloud/remote/`. It is gitignored, but
treat it as a secret: delete `.tgcloud/remote/` after every deploy/fetch
and rotate the CardGozar key and tgcloud token if the workspace was shared.
