# EmailJS setup (one template for both emails)

The backend sends the verification code **and** the password-reset code through the **same** EmailJS template.
The wording changes automatically through the variables below.

## 1. Create the template
EmailJS > **Email Templates** > **Create New Template**, then fill in:

| Field | Value |
| --- | --- |
| Subject | `{{subject}}` |
| To Email | `{{to_email}}` |
| From Name | `{{from_name}}` |
| Reply To | `{{reply_to}}` (only if you set `SUPPORT_EMAIL`), otherwise leave empty |
| Content | **Edit Content > Code Editor**, paste all of `otp-email-template.html` |

Save, then copy the **Template ID**.

## 2. Variables the server sends
`to_email`, `otp_code`, `expires_in_minutes`, `purpose`, `app_name`, `from_name`, `subject`, `greeting`, `heading`, `message`, and `reply_to` (only when `SUPPORT_EMAIL` is set).
Use exactly these names. A typo shows an empty space in the email.

## 3. Account settings (required for a server)
EmailJS > **Account > Security**:
- Turn on **Allow EmailJS API for non-browser applications** (otherwise EmailJS answers 403).
- If **Use Private Key** is on, put the private key in `EMAILJS_PRIVATE_KEY` on the backend.

## 4. Backend environment variables (Render)
`EMAILJS_SERVICE_ID`, `EMAILJS_TEMPLATE_ID`, `EMAILJS_PUBLIC_KEY`, optional `EMAILJS_PRIVATE_KEY`, optional `APP_NAME`, optional `EMAIL_SENDER_NAME` (default "<APP_NAME> Team"), optional `SUPPORT_EMAIL`.

## 5. Test
Create an account (verification mail) and use **Forgot password** with that address (reset mail).
If nothing arrives, check the **spam** folder and the Render logs: a rejected request prints
`EmailJS rejected the request. <status> <reason>`.
Free EmailJS plans allow a limited number of emails per month.

## 6. Keeping the emails out of spam
- **The subject never contains the code** (for example "Confirm your email address for Nemotron Workbench"). A subject that
  starts with digits is a strong spam signal. After updating the backend, make sure the template Subject field is exactly `{{subject}}`.
- Paste the new `otp-email-template.html`: it greets the person by first name and reads like a normal email.
- In EmailJS > **Email Services**, connect the mailbox you really use (Gmail, Outlook or your own SMTP). Mail sent from a real,
  established address lands in the inbox far more often than mail from a shared sender.
- If you send from your own domain, set up **SPF, DKIM and DMARC** for it at your domain provider.
- Set `EMAIL_SENDER_NAME` to a friendly name and `SUPPORT_EMAIL` to an address that can receive replies.
- Early on, open one email in your spam folder and press **Not spam**. This teaches your mailbox to trust the sender.
- No setup can promise inbox delivery every time, but these steps remove the most common reasons for spam filtering.
