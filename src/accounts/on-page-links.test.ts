import assert from "node:assert/strict";
import { test } from "node:test";
import { allowsOnPageSignInLinks } from "./on-page-links.ts";

const headers = (values: Record<string, string>) => new Headers(values);
const SHOW = { SIGN_IN_LINK_DELIVERY: "show" };

test("sign-in links are shown on the page only on your own computer", () => {
  for (const host of ["localhost:3000", "127.0.0.1:3000", "[::1]:3000", "localhost"]) {
    assert.equal(allowsOnPageSignInLinks(SHOW, headers({ host })), true, host);
  }
  // Not asked for.
  assert.equal(allowsOnPageSignInLinks({}, headers({ host: "localhost:3000" })), false);
  // A real address, or a request that came through a proxy, hosting or a tunnel.
  assert.equal(allowsOnPageSignInLinks(SHOW, headers({ host: "archive.example.com" })), false);
  assert.equal(allowsOnPageSignInLinks(SHOW, headers({ host: "192.168.1.82:3000" })), false);
  assert.equal(allowsOnPageSignInLinks(SHOW, headers({ host: "localhost:3000", "x-forwarded-for": "203.0.113.9" })), false);
  assert.equal(allowsOnPageSignInLinks(SHOW, headers({ host: "localhost:3000", "x-forwarded-host": "archive.example.com" })), false);
  assert.equal(allowsOnPageSignInLinks(SHOW, headers({ host: "localhost:3000", "x-forwarded-for": "203.0.113.9, 127.0.0.1" })), false);
  assert.equal(allowsOnPageSignInLinks(SHOW, headers({})), false);
  // What Next.js itself adds for a request from this computer is fine.
  for (const address of ["127.0.0.1", "::1", "::ffff:127.0.0.1"]) {
    assert.equal(allowsOnPageSignInLinks(SHOW, headers({ host: "localhost:3000", "x-forwarded-host": "localhost:3000", "x-forwarded-for": address })), true, address);
  }
  // On Vercel, never, even if the setting was copied there by mistake.
  assert.equal(allowsOnPageSignInLinks({ ...SHOW, VERCEL: "1" }, headers({ host: "localhost:3000" })), false);
});
