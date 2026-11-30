/**
 * Simple per-IP rate limiter (~20 lines, no dependencies).
 */

const windowMs = 60_000; // 1 minute
const maxRequests = 60;   // requests per window per IP
const store = new Map();

// Cleanup expired entries every 2 minutes
setInterval(() => {
  const now = Date.now();
  for (const [ip, entry] of store) {
    if (now - entry.start > windowMs) store.delete(ip);
  }
}, 120_000).unref();

/**
 * Express middleware: rate limit by IP.
 */
export function rateLimit(req, res, next) {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  let entry = store.get(ip);

  if (!entry || now - entry.start > windowMs) {
    entry = { start: now, count: 0 };
    store.set(ip, entry);
  }

  entry.count++;

  if (entry.count > maxRequests) {
    return res.status(429).json({ error: 'Too many requests. Please try again later.' });
  }

  next();
}
