import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectQueue } from '@nestjs/bull';
import { Queue } from 'bull';
import { TenantService } from '../../prisma/tenants.service';

@Injectable()
export class ApiTokenRefreshTasks implements OnModuleInit {
  private readonly logger = new Logger(ApiTokenRefreshTasks.name);

  constructor(
    private readonly tenantService: TenantService,
    @InjectQueue('token-refresh') private readonly tokenQueue: Queue, // Reusing the same queue 'token-refresh' but with a different job name
  ) { }

  async onModuleInit() {
    this.logger.log('Inicializando verificação de tokens API internos...');
    // Run verification on startup
    await this.handleTokenVerification();
  }

  @Cron(CronExpression.EVERY_10_MINUTES)
  async handleTokenVerification() {
    try {
      this.logger.log('Iniciando ciclo de verificação de tokens API internos...');

      const allTenantIds = await this.tenantService.getAllActiveTenantIds();

      for (const tenantId of allTenantIds) {
        await this.tokenQueue.add(
          'api-token-check-job', // Distinct job name
          { tenantId },
          {
            jobId: 'api-token-' + tenantId,
            removeOnComplete: true,
            removeOnFail: true,
            attempts: 3,
            backoff: 5000
          }
        );
      }

      this.logger.log(`${allTenantIds.length} tarefas de verificação de token API adicionadas à fila.`);
    } catch (error) {
      this.logger.error('Erro ao executar job de verificação de token API:', error);
    }
  }
}
