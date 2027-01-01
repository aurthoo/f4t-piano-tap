import assert from "node:assert/strict";
import { test } from "node:test";
import { profileUrl } from "../src/utils/profile.ts";

test("builds a profile URL with documented styling and encoding", () => {
  const url = new URL(
    profileUrl("name", "participant 1/😀", {
      color: "#ffffff",
      fontSize: "14px",
      fontWeight: "bold",
    }),
  );

  assert.equal(url.origin, "https://www.free4talk.com");
  assert.equal(url.pathname, "/external-app-client.html");
  assert.equal(url.searchParams.get("type"), "name");
  assert.equal(url.searchParams.get("id"), "participant 1/😀");
  assert.equal(url.searchParams.get("color"), "#ffffff");
  assert.equal(url.searchParams.get("fontSize"), "14px");
  assert.equal(url.searchParams.get("fontWeight"), "bold");
});
