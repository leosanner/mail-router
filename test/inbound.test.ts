import { createExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import worker from "../worker/index";

describe("inbound mail", () => {
  it("rejects every message because this Instance is not storing mail yet", async () => {
    let reason: string | undefined;
    const message = {
      setReject(value: string) {
        reason = value;
      },
    };

    await worker.email(message as ForwardableEmailMessage, env, createExecutionContext());

    expect(reason).toBe("This address is not accepting mail yet.");
  });
});
