import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { QUEUES } from '../queues.constants';
import { TrainingService } from '../../training/training.service';

/**
 * Processes queued training jobs. The job payload mirrors the
 * TrainingService.startTraining signature so the processor is a thin adapter.
 */
@Processor(QUEUES.TRAINING)
export class TrainingProcessor extends WorkerHost {
  private readonly logger = new Logger(TrainingProcessor.name);

  constructor(private readonly training: TrainingService) {
    super();
  }

  async process(job: Job): Promise<unknown> {
    const payload = job.data as { requestId: string; tuning?: { method: 'grid' | 'random' | 'bayesian'; iterations: number }; actor?: { userId: string; email: string } };
    this.logger.log(`Processing training job for request ${payload.requestId}`);
    return this.training.startTraining(payload.requestId, payload.actor ?? { userId: 'system', email: 'system' }, {
      method: payload.tuning?.method ?? 'grid',
      iterations: payload.tuning?.iterations ?? 20,
    });
  }
}
