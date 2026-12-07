/** Builds small raw emails for tests that do not need a hand-written `.eml` fixture. */
export function email(options: {
  subject?: string;
  /** null leaves the header out. */
  messageId?: string | null;
  from?: string;
  to?: string;
  text?: string;
  authenticationResults?: string[];
}): string {
  const lines = [
    ...(options.authenticationResults ?? []).map((value) => `Authentication-Results: ${value}`),
    `From: ${options.from ?? "Alice Sender <alice@example.org>"}`,
    `To: ${options.to ?? "contact@example.com"}`,
    `Subject: ${options.subject ?? "Hello"}`,
    "Date: Mon, 07 Dec 2026 10:00:00 +0000",
    ...(options.messageId === null ? [] : [`Message-ID: ${options.messageId ?? `<${crypto.randomUUID()}@example.org>`}`]),
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "",
    options.text ?? "Hello there.",
    "",
  ];
  return lines.join("\r\n");
}

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
