import {
  GetQueueUrlCommand,
  SendMessageCommand,
  SQSClient,
} from "@aws-sdk/client-sqs";

export function createWorkerQueue() {
  const endpoint = process.env.SQS_ENDPOINT_URL || undefined;
  return new SQSClient({
    region: process.env.AWS_REGION || "us-east-1",
    endpoint,
    ...(endpoint && {
      credentials: { accessKeyId: "test", secretAccessKey: "test" },
    }),
  });
}

export async function deliverWorkerJob(
  queue: SQSClient,
  job: {
    kind: "menu_import" | "pos_sales";
    job_id: string;
    tenant_id: string;
  },
) {
  const options = { abortSignal: AbortSignal.timeout(5000) };
  const QueueUrl =
    process.env.WORKER_QUEUE_URL ||
    (
      await queue.send(
        new GetQueueUrlCommand({
          QueueName: process.env.WORKER_QUEUE_NAME || "tastemate-dev-jobs",
        }),
        options,
      )
    ).QueueUrl;
  await queue.send(
    new SendMessageCommand({
      QueueUrl,
      MessageBody: JSON.stringify(job),
    }),
    options,
  );
}
