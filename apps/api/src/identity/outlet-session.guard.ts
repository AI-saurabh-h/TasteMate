import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import type { Pool } from "pg";
import { bearer } from "./bearer";
import { IdentityStore } from "./identity.store";
import type { TenantScope } from "./tenant-transaction";

export type OutletScope = TenantScope & { outletId: string };

export interface OutletRequest {
  headers: { authorization?: string };
  outletAccess: { pool: Pool; scope: OutletScope & { outletName: string } };
}

@Injectable()
export class OutletSessionGuard implements CanActivate {
  constructor(private readonly identity: IdentityStore) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<OutletRequest>();
    const scope = await this.identity.resolveSession(
      bearer(request.headers.authorization),
    );
    if (!scope) throw new UnauthorizedException("Sign-in is required.");
    request.outletAccess = { pool: await this.identity.database(), scope };
    return true;
  }
}
