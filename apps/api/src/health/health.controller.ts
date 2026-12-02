import { Controller, Get } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { ConfigService } from '@nestjs/config';

@Controller('health')
export class HealthController {
  constructor(
    private readonly db: DatabaseService,
    private readonly config: ConfigService,
  ) {}

  @Get()
  async check() {
    const dbOk = await this.db.ping();
    return {
      status: dbOk ? 'healthy' : 'degraded',
      service: 'modelforge-api',
      version: '1.0.0',
      timestamp: new Date().toISOString(),
      dependencies: {
        database: dbOk ? 'ok' : 'error',
        mlService: this.config.get<string>('ML_SERVICE_URL'),
        storage: this.config.get<string>('STORAGE_ENDPOINT'),
      },
    };
  }
}
