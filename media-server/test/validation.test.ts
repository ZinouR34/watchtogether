import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadConfig, parseStunServers } from "../src/config.ts";
import { maxWantedLayer } from "../src/layers.ts";
import { parseClientMessage } from "../src/validation.ts";

describe("client messages", () => {
  it("accepts well-formed requests", () => {
    const parsed = parseClientMessage(JSON.stringify({ id: 3, method: "setConsumerLayer", params: { consumerId: "c1", spatialLayer: 1 } }));
    assert.deepEqual(parsed, { ok: true, request: { id: 3, method: "setConsumerLayer", params: { consumerId: "c1", spatialLayer: 1 } } });
  });

  it("rejects bad JSON, unknown methods and bad params", () => {
    assert.deepEqual(parseClientMessage("{"), { ok: false, id: null, error: "invalid_json" });
    assert.deepEqual(parseClientMessage(JSON.stringify({ id: 1, method: "dropTables", params: {} })), { ok: false, id: 1, error: "invalid_request" });
    assert.deepEqual(parseClientMessage(JSON.stringify({ id: 2, method: "produce", params: { source: "camera" } })), {
      ok: false,
      id: 2,
      error: "invalid_params",
    });
    const tooHigh = parseClientMessage(JSON.stringify({ id: 4, method: "setConsumerLayer", params: { consumerId: "c", spatialLayer: 9 } }));
    assert.equal(tooHigh.ok, false);
  });
});

describe("layers wanted (dynacast)", () => {
  it("is the highest layer any visible viewer needs, capped to what exists", () => {
    assert.equal(maxWantedLayer([{ active: true, spatialLayer: 0 }, { active: true, spatialLayer: 1 }], 2), 1);
    assert.equal(maxWantedLayer([{ active: true, spatialLayer: 3 }], 2), 1);
    assert.equal(maxWantedLayer([{ active: false, spatialLayer: 1 }, { active: true, spatialLayer: 0 }], 2), 0);
  });

  it("is null when nobody is watching", () => {
    assert.equal(maxWantedLayer([], 2), null);
    assert.equal(maxWantedLayer([{ active: false, spatialLayer: 1 }], 2), null);
  });
});

describe("config", () => {
  it("needs a long secret and distinct ports", () => {
    assert.throws(() => loadConfig({ MEDIA_SECRET: "short" }), /MEDIA_SECRET/);
    assert.throws(() => loadConfig({ MEDIA_SECRET: "s".repeat(40), MEDIA_API_PORT: "7880" }), /ports must differ/);
    const config = loadConfig({ MEDIA_SECRET: "s".repeat(40), MEDIA_ANNOUNCED_ADDRESS: " 127.0.0.1 " });
    assert.equal(config.announcedAddress, "127.0.0.1");
    assert.equal(config.roomCapacity, 25);
    assert.equal(config.webhookUrl, null);
  });

  it("parses STUN server lists", () => {
    assert.deepEqual(parseStunServers("stun.example.com:3478, 10.0.0.1"), [
      { host: "stun.example.com", port: 3478 },
      { host: "10.0.0.1", port: 3478 },
    ]);
    assert.throws(() => parseStunServers("host:99999"));
  });
});
