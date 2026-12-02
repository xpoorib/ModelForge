/**
 * Queue name constants for the event-driven job pipeline.
 */
export const QUEUES = {
  TRAINING: 'training',
  EVALUATION: 'evaluation',
  DEPLOYMENT: 'deployment',
  BATCH_PREDICTION: 'batch-prediction',
  ML_PROFILING: 'ml-profiling',
  ML_PLANNING: 'ml-planning',
} as const;

export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];
