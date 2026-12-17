import { createHash, timingSafeEqual } from "node:crypto";

export function isCronAuthorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;

  const authorization = request.headers.get("authorization");
  if (!authorization) return false;

  const expected = `Bearer ${secret}`;
  const expectedDigest = createHash("sha256").update(expected, "utf8").digest();
  const actualDigest = createHash("sha256").update(authorization, "utf8").digest();
  return timingSafeEqual(expectedDigest, actualDigest);
}