import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { QUEUES } from './queues.constants';
import { TrainingProcessor } from './processors/training.processor';
import { ProfilingProcessor } from './processors/profiling.processor';
import { TrainingModule } from '../training/training.module';
import { DatasetsModule } from '../datasets/datasets.module';

/**
 * Event-driven job pipeline. Queues decouple the heavy, long-running work
 * (dataset profiling, AI planning, training, evaluation, deployment, batch
 * prediction) from the request path. Processors are thin adapters that
 * delegate to the domain services.
 *
 * Redis (from REDIS_URL) is the broker. The training service also supports a
 * direct fire-and-forget path so the system remains usable without Redis in
 * local development.
 */
@Module({
  imports: [
    TrainingModule,
    DatasetsModule,
    BullModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const redisUrl = config.get<string>('REDIS_URL') || 'redis://localhost:6379';
        return {
          connection: {
            url: redisUrl,
            // Be resilient to Redis being temporarily unavailable.
            maxRetriesPerRequest: null,
            enableReadyCheck: true,
            retryStrategy: (times: number) => Math.min(times * 500, 5000),
          },
          defaultJobOptions: {
            removeOnComplete: 100,
            removeOnFail: 200,
            attempts: 3,
            backoff: { type: 'exponential', delay: 2000 },
          },
        };
      },
    }),
    BullModule.registerQueue(
      { name: QUEUES.TRAINING },
      { name: QUEUES.EVALUATION },
      { name: QUEUES.DEPLOYMENT },
      { name: QUEUES.BATCH_PREDICTION },
      { name: QUEUES.ML_PROFILING },
      { name: QUEUES.ML_PLANNING },
    ),
  ],
  providers: [TrainingProcessor, ProfilingProcessor],
})
export class QueuesModule {}
