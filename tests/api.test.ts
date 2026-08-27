/**
 * Tests for the outbound-delivery failure paths in the iLink API client.
 *
 * A send that times out or is rejected by the gateway must surface as an
 * error so callers (deliverReply's retry loop) can act on it — a swallowed
 * failure means the bridge logs "reply sent" while the user receives nothing.
 */

import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { sendMessage, getUpdates } from "../src/weixin/api.js";

const realFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = realFetch;
});

function abortError(): Error {
  const err = new Error("This operation was aborted");
  err.name = "AbortError";
  return err;
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

const sendParams = {
  baseUrl: "http://fake",
  token: "tok",
  body: { msg: { to_user_id: "u", client_id: "c", item_list: [] } },
};

test("sendMessage rejects on timeout instead of reporting success", async () => {
  globalThis.fetch = async () => {
    throw abortError();
  };

  await assert.rejects(() => sendMessage(sendParams), /Timeout after \d+ms: POST ilink\/bot\/sendmessage/);
});

test("sendMessage rejects when HTTP 200 carries a business error code", async () => {
  globalThis.fetch = async () =>
    jsonResponse({ ret: -13, errmsg: "context_token expired" });

  await assert.rejects(
    () => sendMessage(sendParams),
    /ilink\/bot\/sendmessage rejected: ret=-13 .*context_token expired/,
  );
});

test("sendMessage rejects when HTTP 200 carries a non-zero errcode", async () => {
  globalThis.fetch = async () => jsonResponse({ errcode: 45009, errmsg: "rate limited" });

  await assert.rejects(
    () => sendMessage(sendParams),
    /ilink\/bot\/sendmessage rejected: .*errcode=45009.*rate limited/,
  );
});

test("sendMessage resolves on a clean success response", async () => {
  globalThis.fetch = async () => jsonResponse({ ret: 0 });

  await sendMessage(sendParams);
});

test("sendMessage resolves when the response body has no status fields", async () => {
  globalThis.fetch = async () => jsonResponse({});

  await sendMessage(sendParams);
});

test("getUpdates still treats a long-poll timeout as an empty update batch", async () => {
  globalThis.fetch = async () => {
    throw abortError();
  };

  const resp = await getUpdates({ baseUrl: "http://fake", get_updates_buf: "", timeoutMs: 50 });
  assert.deepEqual(resp, { ret: 0, msgs: [] });
});
