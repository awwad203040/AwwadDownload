import { describe, expect, it } from "vitest";
import { readSharedVideoLink } from "../lib/shared-video-link";

const facebookLink = "https://www.facebook.com/share/v/example/";
describe("shared video links", () => {
  it("uses the complete URL in an Android text share", () => {
    expect(readSharedVideoLink({ text: `شاهد الفيديو (${facebookLink})`, webUrl: "https://www.facebook.com/" })).toBe(facebookLink);
  });
  it("falls back to webUrl and accepts the same URL on a later share", () => {
    expect(readSharedVideoLink({ webUrl: facebookLink })).toBe(facebookLink);
    expect(readSharedVideoLink({ webUrl: facebookLink })).toBe(facebookLink);
  });
  it.each([null, undefined, {}, { text: 123 }, { webUrl: [] }, { text: "no link" }, { text: "http://facebook.com/reel/example" }])("rejects malformed shares: %j", (value) => {
    expect(readSharedVideoLink(value)).toBeNull();
  });
});
