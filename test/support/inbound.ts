import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import worker from "../../worker/index";

export type Delivery = {
  /** The `setReject` reason, when the handler refused the mail permanently. */
  rejected: string | null;
  /** Destinations `forward()` succeeded for, in call order. */
  forwarded: string[];
  /** Every `forward()` call, failed ones included. */
  forwardAttempts: string[];
  /** The error the handler threw (a temporary failure for the sender), if any. */
  threw: unknown;
};

type DeliverOptions = {
  /** Envelope recipient (`message.to`). */
  to: string;
  from?: string;
  /** Destinations whose `forward()` rejects, with the error message Cloudflare would give. */
  failForwards?: Record<string, string>;
  /** Overrides bindings, for example a failing R2 bucket. */
  env?: Partial<Env>;
};

/**
 * Hands one envelope recipient's copy of a raw email to the Worker's `email()` export,
 * the way Cloudflare Email Routing does, and records what the handler did with it.
 */
export async function deliver(raw: string | Uint8Array, options: DeliverOptions): Promise<Delivery> {
  const bytes = typeof raw === "string" ? new TextEncoder().encode(raw) : raw;
  const delivery: Delivery = { rejected: null, forwarded: [], forwardAttempts: [], threw: null };
  const message = {
    from: options.from ?? "alice@example.org",
    to: options.to,
    raw: new Response(bytes).body!,
    rawSize: bytes.byteLength,
    headers: new Headers(),
    canBeForwarded: true,
    setReject(reason: string) {
      delivery.rejected = reason;
    },
    async forward(rcptTo: string) {
      delivery.forwardAttempts.push(rcptTo);
      const failure = options.failForwards?.[rcptTo];
      if (failure) throw new Error(failure);
      delivery.forwarded.push(rcptTo);
      return { messageId: `<forward-${crypto.randomUUID()}@example.com>` };
    },
    async reply() {
      throw new Error("reply() is not used by Mail Router");
    },
  } as unknown as ForwardableEmailMessage;

  const ctx = createExecutionContext();
  try {
    await worker.email(message, { ...env, ...options.env } as Env, ctx);
  } catch (error) {
    delivery.threw = error;
  }
  await waitOnExecutionContext(ctx);
  return delivery;
}

/** Every key in the Instance's R2 bucket, optionally under a prefix. */
export async function bucketKeys(prefix?: string): Promise<string[]> {
  const keys: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await env.MAIL_BUCKET.list({ prefix, cursor });
    keys.push(...page.objects.map((object) => object.key));
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return keys;
}

/** An R2 bucket whose writes all fail, like an R2 outage. */
export const failingBucket = new Proxy(env.MAIL_BUCKET, {
  get(target, property, receiver) {
    if (property === "put") return async () => {
      throw new Error("R2 is unavailable");
    };
    const value = Reflect.get(target, property, receiver);
    return typeof value === "function" ? value.bind(target) : value;
  },
});

/** An R2 bucket whose deletes fail, while writes and reads work. */
export const bucketWithoutDeletes = new Proxy(env.MAIL_BUCKET, {
  get(target, property, receiver) {
    if (property === "delete") return async () => {
      throw new Error("R2 delete failed");
    };
    const value = Reflect.get(target, property, receiver);
    return typeof value === "function" ? value.bind(target) : value;
  },
});
