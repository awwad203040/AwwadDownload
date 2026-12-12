# AwwadDownload: GitHub-only download path

The Android branch supports **direct, authorized MP4 files** from the MDN CC0 demo directory and Wikimedia Commons uploads, capped at 16 MiB. It does not extract a playable stream from a social-media post. The application downloads straight to the device, without cookies, login, redirects, signed links, or a download backend. The user remains responsible for permission to save the file; individual Commons file licenses vary. A verified MP4 header is not a guarantee of playback for every codec.

| Source | What works under the stated limits |
|---|---|
| YouTube | Official Android "Save to device" for one's own uploads, or Studio/Takeout, then import. No app-side downloader for post URLs. YouTube's API policies prohibit making copies without prior written approval. |
| Instagram | Use the official download option for a Reel when it is offered. Otherwise open the post; no reliable anonymous extractor was established. |
| TikTok | The official "Save video" option works when the creator allows saving. The developer Display API is for displaying and embedding, not a generic download interface. |
| Facebook | Open the post and use an official file download or export if available. Meta's oEmbed reference is for embedding; it does not establish anonymous file downloads. |
| X | Open the post and use a native download option if shown. No general anonymous extraction or download behavior verified. |

Expo's Hermes engine runs React Native JavaScript, not a full desktop Python/Node runtime. Media download APIs receive file URLs; they do not turn post URLs into those files. Social playback may rely on expiring media URLs and separate audio/video streams; neither public visibility nor ability to play establishes permission to copy. YouTube tools report player JavaScript challenges, and extractor issue reports document YouTube bot sign-in and Instagram login/rate limits. Moving the requests to a phone or another host does not remove those constraints.

The repository's Dockerfile runs the release/update service; its post endpoints return HTTP 410. GitHub Pages is static, and the GitHub workflow builds and publishes artifacts, not an always-running API. If a source grants an explicit documented download interface, hosting an integration would still require a chosen runtime host, permission/scoped source access, egress/privacy controls, and smoke tests against authorized fixtures from that host. Render Free documents a 15-minute idle shutdown and roughly one-minute wakeup. Do not deploy this merely to restore a button: the current container would only serve the same retired routes.

Verification: local automated tests, Android bundle export, and an MDN public fixture saved by the same core streaming function through a Node adapter, with matching SHA-256 and readable H.264/AAC. A physical Android install, UI, native filesystem integration and media-library flow have not yet been verified. No APK release or deployment is part of this branch.

- Expo filesystem: https://docs.expo.dev/versions/latest/sdk/filesystem/
- GitHub Pages: https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages
- YouTube API policy: https://developers.google.com/youtube/terms/developer-policies
- YouTube Android help: https://support.google.com/youtube/answer/56100?co=GENIE.Platform%3DAndroid&hl=en
- Instagram public Reel saving report: https://www.theverge.com/2023/11/22/23973209/now-everyone-can-download-instagram-reels-from-public-accounts
- TikTok help: https://support.tiktok.com/en/account-and-privacy/account-privacy-settings/video-downloads?lang=th
- TikTok developer Display API: https://developers.tiktok.com/docs/en/content-display-landing
- Meta oEmbed: https://developers.facebook.com/docs/graph-api/reference/oembed-video/
- yt-dlp compatibility evidence: https://github.com/yt-dlp/yt-dlp/wiki/EJS, https://github.com/yt-dlp/yt-dlp/issues/15865, https://github.com/yt-dlp/yt-dlp/issues/7221
- Render: https://render.com/docs/free
- MDN fixture: https://interactive-examples.mdn.mozilla.net/pages/tabbed/video.html
