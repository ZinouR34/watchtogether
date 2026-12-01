import assert from "node:assert/strict";
import { test } from "node:test";
import { originOf, parseServerInput } from "./server";

function target(input: string) {
  const result = parseServerInput(input);
  assert.ok(result.ok, `expected ${input} to parse: ${!result.ok ? result.error : ""}`);
  return result.target;
}

function error(input: string) {
  const result = parseServerInput(input);
  assert.ok(!result.ok, `expected ${input} to be rejected`);
  return result.error;
}

test("bare host names default to https and open the dashboard", () => {
  assert.deepEqual(target("party.trycloudflare.com"), {
    origin: "https://party.trycloudflare.com",
    url: "https://party.trycloudflare.com/dashboard",
  });
  assert.equal(target("  https://watch.example.com/  ").url, "https://watch.example.com/dashboard");
});

test("invite and room links keep their path", () => {
  assert.equal(
    target("https://party.trycloudflare.com/join/AbC123?x=1#frag").url,
    "https://party.trycloudflare.com/join/AbC123?x=1",
  );
  assert.equal(target("https://watch.example.com/room/r1").url, "https://watch.example.com/room/r1");
  assert.equal(target("https://watch.example.com/pricing").url, "https://watch.example.com/dashboard");
});

test("localhost may use plain http", () => {
  assert.deepEqual(target("localhost:3000"), { origin: "http://localhost:3000", url: "http://localhost:3000/dashboard" });
  assert.equal(target("http://127.0.0.1:3300/join/x").origin, "http://127.0.0.1:3300");
});

test("rejects insecure remote, odd schemes, credentials and junk", () => {
  assert.match(error("http://party.example.com"), /https/);
  assert.match(error("file:///C:/movie.mp4"), /https/);
  assert.match(error("javascript:alert(1)"), /web address|https/);
  assert.match(error("https://user:pw@example.com"), /user name/);
  assert.match(error(""), /Paste/);
  assert.match(error("not a url"), /web address/);
});

test("originOf only accepts http(s)", () => {
  assert.equal(originOf("https://a.example.com/x"), "https://a.example.com");
  assert.equal(originOf("file:///C:/x"), null);
  assert.equal(originOf("nope"), null);
});
