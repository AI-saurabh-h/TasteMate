import { UnauthorizedException } from "@nestjs/common";

export function bearer(authorization?: string): string {
  const match = /^Bearer (tm_admin_[A-Za-z0-9_-]{43})$/i.exec(
    authorization ?? "",
  );
  if (!match) throw new UnauthorizedException("Sign-in is required.");
  return match[1];
}
