# Connect WhatsApp and configure alerts

Start with the URL of a running Magenli installation and a phone whose WhatsApp account you own or have explicit permission to monitor. Review what Magenli stores and sends to analysis providers with the account holder before connecting. [Privacy and data handling](privacy.md)

## Create a Magenli login

1. Open Magenli and choose **Sign up**.
2. Enter a username, email address, and password. Use at least eight characters for the password, including uppercase and lowercase letters and a number.
3. Choose **Sign Up**. Magenli signs you in and opens the form to add your first WhatsApp account.

Your Magenli login can have up to three linked WhatsApp accounts. Use the account menu to switch between them.

## Link WhatsApp

1. Enter a name for the WhatsApp account and choose **Get Started**. Magenli opens **WhatsApp Setup** and starts preparing a QR code.
2. On the phone, open WhatsApp, go to **Linked Devices**, and choose **Link a Device**. Scan the QR code shown in Magenli.
3. Wait for **WhatsApp Connected!**, then open the dashboard. New messages appear in **Messages** as they arrive. A recent history import may also run, depending on how your installation is configured.

Use the account menu to add another account or open **Manage Accounts**.

## Set up alerts

- **Email alerts.** Select the WhatsApp account and open **Settings → Notifications**. Enable email alerts and enter the recipient address in **Send alerts to**. Under **Gmail sender account**, enter your Gmail or Google Workspace address and a Google App Password. Enable 2-Step Verification in your Google account before creating the app password. Choose **Save Gmail settings**, then choose **Send test email**.
- **Push alerts.** On the **Dashboard**, choose **Enable push notifications** and allow notifications when the browser prompts you. Repeat on each device where you want alerts. Your installation must have Web Push configured.

## Reconnect or remove an account

- If the session expires, select the affected account and reopen **WhatsApp Setup**. If the setup remains stuck, choose **Settings → System → Regenerate QR Code**. Regeneration clears the stored WhatsApp credentials for that account. Scan the new code from the phone.
- To stop message intake, choose **Disconnect WhatsApp** on the setup screen or remove the linked device from WhatsApp on your phone. To remove the account from the dashboard, unlink it on the phone first, then choose **Manage Accounts → Delete Account**.
- To remove your Magenli login, unlink each WhatsApp account on its phone, then choose **Settings → System → Delete Account**. See what the app removes and what can remain on disk. [Deletion and retention details](privacy.md#retention-and-removal)

Report a suspected vulnerability using the [security reporting instructions](../SECURITY.md).
