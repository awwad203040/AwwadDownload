const MAX_REDIRECTS = 5;
const REQUEST_TIMEOUT_MS = 8_000;

function isFacebookHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return host === "facebook.com" || host.endsWith(".facebook.com") || host === "fb.watch";
}

function isSafeFacebookRedirect(url: URL): boolean {
  return (
    url.protocol === "https:" &&
    !url.username &&
    !url.password &&
    (!url.port || url.port === "443") &&
    isFacebookHost(url.hostname)
  );
}

function isFacebookShareUrl(url: URL): boolean {
  return isFacebookHost(url.hostname) && /^\/share\/(?:r|v)\//i.test(url.pathname);
}

async function discardBody(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // The response may already have been closed by the remote server.
  }
}

async function requestWithoutFollowingRedirects(
  url: URL,
  method: "HEAD" | "GET",
  fetcher: typeof fetch,
): Promise<Response> {
  return fetcher(url, {
    method,
    redirect: "manual",
    headers: {
      accept: "text/html,application/xhtml+xml,*/*;q=0.8",
      "user-agent": "Mozilla/5.0 (compatible; AwwadDownload/1.0)",
      ...(method === "GET" ? { range: "bytes=0-0" } : {}),
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
}

/**
 * Facebook's share/r and share/v links are redirects, not yt-dlp extractor URLs.
 * Resolve only these known first-party redirects; never follow an external host.
 */
export async function resolveFacebookShareUrl(
  input: URL,
  fetcher: typeof fetch = fetch,
): Promise<URL> {
  if (!isFacebookShareUrl(input)) return input;

  let current = new URL(input);
  for (let redirects = 0; redirects < MAX_REDIRECTS; redirects += 1) {
    let response = await requestWithoutFollowingRedirects(current, "HEAD", fetcher);
    if (
      response.status === 405 ||
      response.status === 501 ||
      (response.ok && isFacebookShareUrl(current))
    ) {
      await discardBody(response);
      response = await requestWithoutFollowingRedirects(current, "GET", fetcher);
    }

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      await discardBody(response);
      if (!location) throw new Error("Facebook share redirect did not include a location.");

      const next = new URL(location, current);
      if (!isSafeFacebookRedirect(next)) {
        throw new Error("Facebook share redirect left the approved platform domain.");
      }
      current = next;
      continue;
    }

    await discardBody(response);
    if (!response.ok) {
      throw new Error(`Facebook share URL returned HTTP ${response.status}.`);
    }
    if (isFacebookShareUrl(current)) {
      throw new Error("Facebook did not resolve the share link to a video URL.");
    }
    return current;
  }

  throw new Error("Facebook share URL exceeded the redirect limit.");
}
