import { describe, expect, it } from "vitest";
import { esc } from "../src/shared/esc.js";

describe("esc", () => {
  it("escapes HTML-significant characters", () => {
    expect(esc(`<script>alert('x')</script> & "quoted"`)).toBe(
      "&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt; &amp; &quot;quoted&quot;",
    );
  });

  it("treats null/undefined as empty", () => {
    expect(esc(null)).toBe("");
    expect(esc(undefined)).toBe("");
  });
});
