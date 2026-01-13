import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import { Observable } from "rxjs";

@Injectable()

export class WebHookIdGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean | Promise<boolean> {
    const response = context.switchToHttp().getRequest();
    const body = response.body;


    console.log('BODY ID:', body.id);
    console.log('ENV ID:', process.env.WEBHOOK_ID);


    if (body.id !== process.env.WEBHOOK_ID) {
      console.log('Acesso negado: você não tem a permissão necessária.');
      throw new ForbiddenException('Acesso negado: você não tem a permissão necessária.');
    }

    return true;
  }
}