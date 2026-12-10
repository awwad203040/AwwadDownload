import { describe, expect, it, vi } from "vitest";
import { resolveFacebookShareUrl } from "../server/facebook-share-url";

const shareUrl = new URL("https://www.facebook.com/share/r/1MgTgXUSCN/");

function redirect(location: string): Response {
  return new Response(null, { status: 302, headers: { location } });
}

function ok(): Response {
  return new Response(null, { status: 200 });
}

describe("resolveFacebookShareUrl", () => {
  it("converts a public share/r link to its canonical Reel URL", async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(redirect("https://www.facebook.com/reel/2467775464059666/"))
      .mockResolvedValueOnce(ok());

    const resolved = await resolveFacebookShareUrl(shareUrl, fetcher);

    expect(resolved.toString()).toBe("https://www.facebook.com/reel/2467775464059666/");
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ method: "HEAD", redirect: "manual" });
  });

  it("retries a share link when HEAD returns 200 but the page GET redirects", async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(ok())
      .mockResolvedValueOnce(redirect("/reel/2467775464059666/"))
      .mockResolvedValueOnce(ok());

    const resolved = await resolveFacebookShareUrl(shareUrl, fetcher);

    expect(resolved.pathname).toBe("/reel/2467775464059666/");
    expect(fetcher.mock.calls[1]?.[1]).toMatchObject({ method: "GET", redirect: "manual" });
  });

  it("supports servers that reject HEAD by retrying with a ranged GET", async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 405 }))
      .mockResolvedValueOnce(redirect("/reel/2467775464059666/"))
      .mockResolvedValueOnce(ok());

    const resolved = await resolveFacebookShareUrl(shareUrl, fetcher);

    expect(resolved.pathname).toBe("/reel/2467775464059666/");
    expect(fetcher.mock.calls[1]?.[1]).toMatchObject({ method: "GET", redirect: "manual" });
    expect((fetcher.mock.calls[1]?.[1]?.headers as Record<string, string>).range).toBe("bytes=0-0");
  });

  it("rejects redirects away from Facebook without requesting the destination", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(redirect("https://attacker.example/video"));

    await expect(resolveFacebookShareUrl(shareUrl, fetcher)).rejects.toThrow(
      "Facebook share redirect left the approved platform domain.",
    );
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("does not make a network request for direct video URLs", async () => {
    const directUrl = new URL("https://www.facebook.com/reel/2467775464059666/");
    const fetcher = vi.fn<typeof fetch>();

    await expect(resolveFacebookShareUrl(directUrl, fetcher)).resolves.toBe(directUrl);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
