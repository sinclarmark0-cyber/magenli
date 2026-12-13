# Security

## Report a vulnerability

On the upstream GitHub repository, open **Security → Advisories → Report a vulnerability** to submit a private report. If that option is unavailable, ask a maintainer privately for a secure reporting channel. For an incident involving a specific installation, contact that instance's operator as well. [GitHub private vulnerability reporting](https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/report-privately)

Include the affected version or commit, the feature and configuration involved, the impact, and steps to reproduce the issue using synthetic data. Keep WhatsApp messages, media, pairing codes, session files, API keys, and database exports out of reports and attachments. Give maintainers time to investigate before sharing details publicly.

## Operating an instance

Use HTTPS, keep Magenli and its dependencies up to date, and restrict access to database, media, session, and backup files. Treat Baileys session files as WhatsApp credentials. Use the [privacy guide](docs/privacy.md) to review the data flow and disconnect or remove a linked account.
