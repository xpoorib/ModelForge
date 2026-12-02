import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { DatabaseModule } from './database/database.module';
import { CryptoModule } from './common/crypto/crypto.module';
import { AuditModule } from './audit/audit.module';
import { StorageModule } from './storage/storage.module';
import { MlModule } from './ml/ml.module';
import { AuthModule } from './auth/auth.module';
import { WorkspacesModule } from './workspaces/workspaces.module';
import { ProvidersModule } from './providers/providers.module';
import { DatasetsModule } from './datasets/datasets.module';
import { BuildModule } from './build/build.module';
import { TrainingModule } from './training/training.module';
import { RegistryModule } from './registry/registry.module';
import { DeploymentsModule } from './deployments/deployments.module';
import { QueuesModule } from './queues/queues.module';
import { HealthController } from './health/health.controller';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: ['.env', '../../.env'] }),
    ScheduleModule.forRoot(),
    DatabaseModule,
    CryptoModule,
    StorageModule,
    MlModule,
    AuditModule,
    AuthModule,
    WorkspacesModule,
    ProvidersModule,
    DatasetsModule,
    BuildModule,
    TrainingModule,
    RegistryModule,
    DeploymentsModule,
    QueuesModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
