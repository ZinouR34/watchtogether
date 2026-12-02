import assert from "node:assert/strict";
import { test } from "node:test";
import { chooseServer, originOf, parseServerInput } from "./server";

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

test("bare host names default to https and open the app", () => {
  assert.deepEqual(target("party.trycloudflare.com"), {
    origin: "https://party.trycloudflare.com",
    url: "https://party.trycloudflare.com/app",
  });
  assert.equal(target("  https://watch.example.com/  ").url, "https://watch.example.com/app");
});

test("links into the app keep their path", () => {
  assert.equal(target("https://party.trycloudflare.com/app/g1/c1?x=1#frag").url, "https://party.trycloudflare.com/app/g1/c1?x=1");
  assert.equal(target("https://watch.example.com/app").url, "https://watch.example.com/app");
  assert.equal(target("https://watch.example.com/pricing").url, "https://watch.example.com/app");
});

test("localhost may use plain http", () => {
  assert.deepEqual(target("localhost:3000"), { origin: "http://localhost:3000", url: "http://localhost:3000/app" });
  assert.equal(target("http://127.0.0.1:3300/app").origin, "http://127.0.0.1:3300");
});

test("rejects insecure remote, odd schemes, credentials and junk", () => {
  assert.match(error("http://party.example.com"), /https/);
  assert.match(error("file:///C:/movie.mp4"), /https/);
  assert.match(error("javascript:alert(1)"), /web address|https/);
  assert.match(error("https://user:pw@example.com"), /user name/);
  assert.match(error(""), /No server address/);
  assert.match(error("not a url"), /web address/);
});

test("originOf only accepts http(s)", () => {
  assert.equal(originOf("https://a.example.com/x"), "https://a.example.com");
  assert.equal(originOf("file:///C:/x"), null);
  assert.equal(originOf("nope"), null);
});

test("the built-in address opens the app; it must be https", () => {
  const built = chooseServer("https://watch.example.com", null, false);
  assert.ok(built.ok);
  assert.deepEqual(built.target, { origin: "https://watch.example.com", url: "https://watch.example.com/app" });
  assert.equal(built.source, "built-in");
  assert.ok(!chooseServer("http://watch.example.com", null, false).ok);
  assert.ok(!chooseServer("", null, false).ok);
});

test("--wt-server overrides the built-in address only when allowed", () => {
  const dev = chooseServer("https://watch.example.com", "http://localhost:3000", true);
  assert.ok(dev.ok);
  assert.equal(dev.target.origin, "http://localhost:3000");
  assert.equal(dev.source, "override");

  const packaged = chooseServer("https://watch.example.com", "https://evil.example", false);
  assert.ok(packaged.ok);
  assert.equal(packaged.target.origin, "https://watch.example.com");

  assert.ok(!chooseServer("", "https://evil.example", false).ok);
});
