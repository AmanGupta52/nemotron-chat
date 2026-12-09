const APP_NAME = process.env.APP_NAME || "Nemotron Workbench";

// First word of the user's name, safe to put in a greeting.
export function firstName(value) {
  return String(value || "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/[<>&"]/g, "").trim().split(/\s+/)[0].slice(0, 30);
}

// Text shown in the e-mail. Works with the template in /emailjs/otp-email-template.html.
// The subject never contains the code: a subject that starts with digits is a classic spam signal.
export function emailCopy(purpose, name = "") {
  const first = firstName(name);
  const greeting = first ? `Hi ${first},` : "Hi there,";
  if (/reset/i.test(purpose)) {
    return {
      subject: `Reset your ${APP_NAME} password`,
      greeting,
      heading: "Reset your password",
      message: "We got a request to reset your password. Enter the code below in the app to choose a new one. If this wasn't you, just ignore this email and your password will stay the same.",
    };
  }
  return {
    subject: `Confirm your email address for ${APP_NAME}`,
    greeting,
    heading: "Confirm your email",
    message: "Thanks for signing up! Enter the code below in the app to confirm this is your email address and finish setting up your account.",
  };
}

export async function sendOtpEmail(email, otp, expiresInMinutes, purpose, extra = {}) {
  const serviceId = process.env.EMAILJS_SERVICE_ID;
  const templateId = process.env.EMAILJS_TEMPLATE_ID;
  const publicKey = process.env.EMAILJS_PUBLIC_KEY;
  if (!serviceId || !templateId || !publicKey) {
    throw new Error("EmailJS is not configured.");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  try {
    const response = await fetch("https://api.emailjs.com/api/v1.0/email/send", {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        service_id: serviceId,
        template_id: templateId,
        user_id: publicKey,
        // Needed when "Use Private Key (recommended)" is on in EmailJS > Account > Security.
        ...(process.env.EMAILJS_PRIVATE_KEY ? { accessToken: process.env.EMAILJS_PRIVATE_KEY } : {}),
        template_params: {
          to_email: email,
          otp_code: otp,
          expires_in_minutes: String(expiresInMinutes),
          purpose,
          app_name: APP_NAME,
          from_name: process.env.EMAIL_SENDER_NAME || `${APP_NAME} Team`,
          ...(process.env.SUPPORT_EMAIL ? { reply_to: process.env.SUPPORT_EMAIL } : {}),
          ...emailCopy(purpose, extra.name),
          ...(extra.message ? { message: extra.message } : {}),
        },
      }),
    });
    if (!response.ok) {
      // EmailJS explains itself in the body (e.g. "API calls are disabled for non-browser applications").
      const detail = (await response.text().catch(() => "")).slice(0, 200);
      console.error("EmailJS rejected the request.", response.status, detail);
      throw new Error(`EmailJS could not deliver the email (HTTP ${response.status}).`);
    }
  } catch (error) {
    if (error?.name === "AbortError") throw new Error("EmailJS delivery timed out.");
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
