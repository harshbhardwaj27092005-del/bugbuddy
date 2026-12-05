"""Simple sliding-window per-IP rate limiter (default 20 requests/minute)."""

import time
from collections import defaultdict, deque
from typing import Deque, Dict, Tuple


class IPRateLimiter:
    """Tracks request timestamps per client IP within a rolling time window."""

    def __init__(self, max_requests: int = 20, window_seconds: int = 60) -> None:
        self.max_requests = max(1, int(max_requests))
        self.window_seconds = max(1, int(window_seconds))
        self._hits: Dict[str, Deque[float]] = defaultdict(deque)

    def check(self, client_ip: str, now: float | None = None) -> Tuple[bool, int]:
        """Return (allowed, retry_after_seconds) for the given IP."""
        current = time.monotonic() if now is None else now
        cutoff = current - self.window_seconds
        bucket = self._hits[client_ip]

        while bucket and bucket[0] <= cutoff:
            bucket.popleft()

        if len(bucket) >= self.max_requests:
            retry_after = max(1, int(self.window_seconds - (current - bucket[0])) + 1)
            return False, retry_after

        bucket.append(current)
        return True, 0

    def reset(self) -> None:
        """Clear all tracked IP windows (useful for tests)."""
        self._hits.clear()
