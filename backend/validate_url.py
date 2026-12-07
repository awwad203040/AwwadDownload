#!/usr/bin/env python3
"""Return the specific yt-dlp extractor for a public HTTPS URL, if any."""

from __future__ import annotations

import ipaddress
import json
import sys
from urllib.parse import urlsplit


def unsupported() -> int:
    print("{}")
    return 1


def main() -> int:
    if len(sys.argv) != 2:
        return unsupported()

    raw_url = sys.argv[1]
    try:
        parts = urlsplit(raw_url)
        host = (parts.hostname or "").rstrip(".").lower()
        port = parts.port
    except ValueError:
        return unsupported()

    if (
        parts.scheme.lower() != "https"
        or not host
        or parts.username is not None
        or parts.password is not None
        or port not in (None, 443)
    ):
        return unsupported()

    try:
        ipaddress.ip_address(host.strip("[]"))
    except ValueError:
        pass
    else:
        return unsupported()

    blocked_suffixes = (".localhost", ".local", ".internal", ".lan", ".home", ".test")
    if host == "localhost" or host.endswith(blocked_suffixes):
        return unsupported()

    try:
        from yt_dlp.extractor import gen_extractor_classes
    except ImportError as exc:
        print(f"yt-dlp is unavailable: {exc}", file=sys.stderr)
        return 2

    for extractor in gen_extractor_classes():
        key = extractor.ie_key()
        if key.lower() in {"generic", "genericie"}:
            continue
        try:
            if extractor.suitable(raw_url):
                print(json.dumps({"extractor_key": key}))
                return 0
        except Exception:
            continue

    return unsupported()


if __name__ == "__main__":
    raise SystemExit(main())
