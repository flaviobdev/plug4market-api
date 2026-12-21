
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
      await this.tenantService.withWorkerClient(tenantId, async prisma => {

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
            const userId = store.usuario_id;
            if (!userId) {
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

      });
    } catch (error) {
      this.logger.error(`[${tenantId}] Erro no processamento de token interno: ${error.message}`);
      throw error;
    }
  }
}
