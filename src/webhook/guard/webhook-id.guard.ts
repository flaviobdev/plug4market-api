import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import { Observable } from "rxjs";

@Injectable()

export class WebHookIdGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean | Promise<boolean> {
    const id = context.switchToHttp().getRequest().body?.id;
    if (!process.env.WEBHOOK_ID || id !== process.env.WEBHOOK_ID) {
      throw new ForbiddenException('Webhook não autorizado.');
    }
    return true;
  }
}
