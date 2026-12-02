import assert from "node:assert/strict";
import { createSocket, type Socket } from "node:dgram";
import { after, before, describe, it } from "node:test";
import { buildBindingRequest, discoverPublicAddress, parseBindingResponse, queryPublicAddress, watchPublicAddress } from "../src/stun.ts";

const COOKIE = 0x2112a442;

/** A Binding success response for `request` reporting `ip` (XOR-MAPPED-ADDRESS). */
function bindingResponse(request: Buffer, ip: string, port = 40000): Buffer {
  const message = Buffer.alloc(32);
  message.writeUInt16BE(0x0101, 0);
  message.writeUInt16BE(12, 2);
  request.copy(message, 4, 4, 20); // cookie + transaction id
  message.writeUInt16BE(0x0020, 20);
  message.writeUInt16BE(8, 22);
  message.writeUInt8(0x01, 25); // IPv4
  message.writeUInt16BE(port ^ (COOKIE >>> 16), 26);
  const address = ip.split(".").reduce((acc, part) => (acc << 8) + Number(part), 0) >>> 0;
  message.writeUInt32BE((address ^ COOKIE) >>> 0, 28);
  return message;
}

describe("STUN binding", () => {
  it("builds a 20-byte request and parses XOR-MAPPED-ADDRESS", () => {
    const tid = Buffer.alloc(12, 7);
    const request = buildBindingRequest(tid);
    assert.equal(request.length, 20);
    assert.equal(request.readUInt32BE(4), COOKIE);
    assert.equal(parseBindingResponse(bindingResponse(request, "203.0.113.9"), tid), "203.0.113.9");
  });

  it("ignores answers to other transactions and garbage", () => {
    const request = buildBindingRequest(Buffer.alloc(12, 1));
    assert.equal(parseBindingResponse(bindingResponse(request, "203.0.113.9"), Buffer.alloc(12, 2)), null);
    assert.equal(parseBindingResponse(Buffer.alloc(8), Buffer.alloc(12, 1)), null);
  });

  describe("against a local STUN server", () => {
    let server: Socket;
    let port = 0;
    before(async () => {
      server = createSocket("udp4");
      server.on("message", (msg, rinfo) => server.send(bindingResponse(msg, "198.51.100.7"), rinfo.port, rinfo.address));
      await new Promise<void>((resolve) => server.bind(0, "127.0.0.1", resolve));
      port = server.address().port;
    });
    after(() => server.close());

    it("discovers the public address", async () => {
      assert.equal(await queryPublicAddress("127.0.0.1", port), "198.51.100.7");
    });

    it("falls back to the next server when one is silent", async () => {
      const silent = createSocket("udp4");
      await new Promise<void>((resolve) => silent.bind(0, "127.0.0.1", resolve));
      try {
        const ip = await discoverPublicAddress([
          { host: "127.0.0.1", port: silent.address().port },
          { host: "127.0.0.1", port },
        ]);
        assert.equal(ip, "198.51.100.7");
      } finally {
        silent.close();
      }
    });
  });

  describe("watching for a new public address", () => {
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

    it("reports a change once, after failed and unchanged checks", async () => {
      const answers: Array<string | Error> = [new Error("offline"), "203.0.113.9", "198.51.100.20", "198.51.100.30"];
      const changes: string[] = [];
      const stop = watchPublicAddress({
        current: "203.0.113.9",
        intervalMs: 5,
        discover: async () => {
          const next = answers.shift() ?? "198.51.100.40";
          if (next instanceof Error) throw next;
          return next;
        },
        onChange: (address) => changes.push(address),
      });
      await wait(80);
      stop();
      assert.deepEqual(changes, ["198.51.100.20"]);
    });

    it("stops checking when stopped", async () => {
      let checks = 0;
      const stop = watchPublicAddress({
        current: "203.0.113.9",
        intervalMs: 5,
        discover: async () => {
          checks += 1;
          return "203.0.113.9";
        },
        onChange: () => assert.fail("no change expected"),
      });
      await wait(30);
      stop();
      const seen = checks;
      await wait(30);
      assert.ok(seen > 0);
      assert.equal(checks, seen);
    });
  });
});
