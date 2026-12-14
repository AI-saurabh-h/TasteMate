import {
  DeleteObjectsCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import {
  Injectable,
  Logger,
  OnModuleDestroy,
  ServiceUnavailableException,
} from "@nestjs/common";

export type MediaPart = "original" | "display" | "poster";

@Injectable()
export class MediaStorage implements OnModuleDestroy {
  private readonly logger = new Logger(MediaStorage.name);
  private readonly client = new S3Client({
    region: process.env.AWS_REGION || "us-east-1",
    endpoint: process.env.MEDIA_S3_ENDPOINT || undefined,
    forcePathStyle: Boolean(process.env.MEDIA_S3_ENDPOINT),
  });

  onModuleDestroy() {
    this.client.destroy();
  }

  assertConfigured() {
    const bucket = process.env.MEDIA_S3_BUCKET;
    if (!bucket)
      throw new ServiceUnavailableException(
        "Dish media storage is not configured.",
      );
    return bucket;
  }

  async put(key: string, body: Buffer, contentType: string) {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.assertConfigured(),
        Key: key,
        Body: body,
        ContentType: contentType,
        CacheControl: "private, no-store",
      }),
      { abortSignal: AbortSignal.timeout(10000) },
    );
  }

  async get(key: string) {
    const object = await this.client.send(
      new GetObjectCommand({
        Bucket: this.assertConfigured(),
        Key: key,
      }),
      { abortSignal: AbortSignal.timeout(10000) },
    );
    if (!object.Body)
      throw new ServiceUnavailableException("Media rendition is unavailable.");
    return Buffer.from(await object.Body.transformToByteArray());
  }

  async remove(prefix: string) {
    try {
      const result = await this.client.send(
        new DeleteObjectsCommand({
          Bucket: this.assertConfigured(),
          Delete: {
            Objects: ["original", "display", "poster"].map((part) => ({
              Key: `${prefix}/${part}`,
            })),
            Quiet: true,
          },
        }),
        { abortSignal: AbortSignal.timeout(10000) },
      );
      if (result.Errors?.length)
        this.logger.warn("Some private media objects could not be cleaned up.");
    } catch {
      this.logger.warn("Private media objects could not be cleaned up.");
    }
  }
}
