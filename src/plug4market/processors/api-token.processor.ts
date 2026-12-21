
import { Process, Processor } from '@nestjs/bull';
import { Logger } from '@nestjs/common';
import { Job } from 'bull';
import { TenantService } from '../../prisma/tenants.service';
import { AuthService } from '../../auth/auth.service';
import { Role } from '../../common/enums/role.enum';
import { JwtService } from '@nestjs/jwt';

@Processor('token-refresh')
export class ApiTokenProcessor {
  private readonly logger = new Logger(ApiTokenProcessor.name);

  constructor(
    private readonly tenantService: TenantService,
    private readonly authService: AuthService,
    private readonly jwtService: JwtService,
  ) { }

  @Process('api-token-check-job')
  async handleApiTokenCheck(job: Job<{ tenantId: string }>) {
    const { tenantId } = job.data;

    try {
      const isConnected = await this.tenantService.testConnection(tenantId);
      if (!isConnected) {
        this.logger.warn(`[${tenantId}] Falha na conexão com o MySQL. Pulando...`);
        return;
      }

      const prisma = await this.tenantService.getTenantClient(tenantId);

      // Find Stores
      const stores = await prisma.plugmarket_loja_config.findMany({
        where: {
          active: 1,
        },
      });

      if (!stores || stores.length === 0) return;

      for (const store of stores) {
        let needsRefresh = false;

        if (!store.token_api) {
          needsRefresh = true;
          this.logger.log(`[${tenantId}] Loja ${store.id} sem token_api. Gerando novo...`);
        } else {
          // Check expiration
          try {
            const decoded: any = this.jwtService.decode(store.token_api);
            if (!decoded || !decoded.exp) {
              needsRefresh = true;
            } else {
              const now = Math.floor(Date.now() / 1000);
              // Refresh if expires in less than 6 hours
              if (decoded.exp - now < 21600) {
                needsRefresh = true;
                this.logger.log(`[${tenantId}] Token da loja ${store.id} próximo de expirar. Renovando...`);
              }
            }
          } catch (e) {
            needsRefresh = true;
            this.logger.warn(`[${tenantId}] Erro ao decodificar token da loja ${store.id}. Gerando novo...`);
          }
        }

        if (needsRefresh) {
          // Need a user ID to associate with the token.
          // If store has usuario_id, use it. Otherwise, look for an admin?
          // The createNewStore uses createStoreDto.usuarioId.
          // The schema for plugmarket_loja_config has usuario_id FK.

          let userId = store.usuario_id;

          if (!userId) {
            // Fallback: This shouldn't happen usually for active stores created via API, 
            // but if manual insert, maybe. 
            // Let's try to find the first user of the tenant? Or skip?
            // For safety, let's log warn and skip if we can't identify a user, 
            // or maybe use a known system user if applicable.

            // Trying to find the user associated with the store logic if possible.
            // For now, if no user_id, we can't safely generate a user-bound token.
            this.logger.warn(`[${tenantId}] Loja ${store.id} não possui usuario_id vinculado. Impossível gerar token.`);
            continue;
          }

          const newToken = await this.authService.generateToken({
            id: userId,
            role: Role.USER, // Assuming standard USER role for API access
          });

          await prisma.plugmarket_loja_config.update({
            where: { id: store.id },
            data: {
              token_api: newToken,
              // updatedAt registra a renovação do HUB, não a do JWT interno.
            },
          });

          this.logger.log(`[${tenantId}] Token API atualizado para Loja ${store.id}.`);
        }
      }

    } catch (error) {
      this.logger.error(`[${tenantId}] Erro no processamento de token interno: ${error.message}`);
      throw error;
    }
  }
}
