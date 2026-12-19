import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { EMPTY_PAYLOAD_SHA256, presignUrl, signHeaders, uriEncode } from "./s3-signing.ts";

// Amazon's own worked examples (S3 API reference, "Signature Calculations for the Authorization
// Header" and "Query String Authentication"), with its published example keys.
const credentials = { accessKeyId: "AKIAIOSFODNN7EXAMPLE", secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY" };
const scope = { region: "us-east-1" };
const date = new Date("2013-05-24T00:00:00Z");

describe("S3 request signing (SigV4)", () => {
  test("matches Amazon's example: GET an object with a Range header", () => {
    const headers = signHeaders({
      method: "GET",
      url: new URL("https://examplebucket.s3.amazonaws.com/test.txt"),
      headers: { Range: "bytes=0-9" },
      payloadSha256: EMPTY_PAYLOAD_SHA256,
      credentials,
      scope,
      date,
    });
    assert.equal(
      headers.authorization,
      "AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request,SignedHeaders=host;range;x-amz-content-sha256;x-amz-date,Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41",
    );
  });

  test("matches Amazon's example: a presigned GET link valid for a day", () => {
    const url = presignUrl({ url: new URL("https://examplebucket.s3.amazonaws.com/test.txt"), expiresInSeconds: 86400, credentials, scope, date });
    assert.equal(new URL(url).searchParams.get("X-Amz-Signature"), "aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404");
  });

  test("encodes keys the way S3 expects", () => {
    assert.equal(uriEncode("ab/cd ef~é", true), "ab/cd%20ef~%C3%A9");
    assert.equal(uriEncode("a/b"), "a%2Fb");
  });
});
