import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { QUEUES } from '../queues.constants';
import { DatasetsService } from '../../datasets/datasets.service';

/**
 * Processes dataset-profiling jobs. Profiling can be expensive for large
 * datasets, so it runs off the request path.
 */
@Processor(QUEUES.ML_PROFILING)
export class ProfilingProcessor extends WorkerHost {
  private readonly logger = new Logger(ProfilingProcessor.name);

  constructor(private readonly datasets: DatasetsService) {
    super();
  }

  async process(job: Job): Promise<unknown> {
    const payload = job.data as { datasetId: string; actor?: { userId: string; email: string } };
    this.logger.log(`Profiling dataset ${payload.datasetId}`);
    return this.datasets.profile(payload.datasetId, payload.actor ?? { userId: 'system', email: 'system' });
  }
}
