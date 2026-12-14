import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
export const mediaLimit = 15 * 1024 * 1024;
export type MediaKind = "photo" | "video";

function detectFormat(bytes: Buffer) {
  if (bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255])))
    return "jpeg_pipe";
  if (bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")))
    return "png_pipe";
  if (
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP"
  )
    return "webp_pipe";
  if (bytes.toString("ascii", 4, 8) === "ftyp") return "mov";
}

interface Probe {
  streams?: { width?: number; height?: number; codec_type?: string }[];
  format?: { duration?: string };
}

@Injectable()
export class MediaProcessor {
  async render(bytes: Buffer) {
    const format = detectFormat(bytes);
    if (bytes.length > mediaLimit || !format)
      throw new BadRequestException(
        "Choose a JPEG, PNG, WebP or MP4/MOV file.",
      );
    const kind: MediaKind = format === "mov" ? "video" : "photo";
    const directory = await mkdtemp(join(tmpdir(), "tastemate-media-"));
    try {
      const input = join(directory, "source");
      const rendition = join(
        directory,
        kind === "photo" ? "display.webp" : "display.mp4",
      );
      const poster = join(directory, "poster.webp");
      await writeFile(input, bytes);
      const { stdout } = await run(
        "ffprobe",
        [
          "-v",
          "error",
          "-protocol_whitelist",
          "file",
          "-f",
          format,
          "-show_entries",
          "stream=width,height,codec_type:format=duration",
          "-of",
          "json",
          input,
        ],
        { timeout: 5000, maxBuffer: 65536 },
      );
      const probe = JSON.parse(stdout) as Probe;
      const stream = probe.streams?.find(
        (entry) => entry.codec_type === "video",
      );
      if (
        !stream?.width ||
        !stream.height ||
        Math.max(stream.width, stream.height) > 6000 ||
        stream.width * stream.height > 24_000_000
      )
        throw new BadRequestException(
          "Use an image or video up to 6,000 pixels per side and 24 megapixels.",
        );
      const duration = Number(probe.format?.duration);
      if (
        kind === "video" &&
        (!Number.isFinite(duration) || duration < 5 || duration > 15)
      )
        throw new BadRequestException("Use a video between 5 and 15 seconds.");

      const base = [
        "-nostdin",
        "-v",
        "error",
        "-protocol_whitelist",
        "file",
        "-threads",
        "1",
        "-f",
        format,
        "-i",
        input,
        "-map",
        "0:v:0",
        "-map_metadata",
        "-1",
        "-map_chapters",
        "-1",
        "-filter_threads",
        "1",
        "-an",
        "-sn",
        "-dn",
      ];
      const options = { timeout: 20000, maxBuffer: 65536 };
      const image = [
        "-vf",
        "scale=min(800\\,iw):min(800\\,ih):force_original_aspect_ratio=decrease",
        "-frames:v",
        "1",
        "-c:v",
        "libwebp",
        "-quality",
        "78",
      ];
      if (kind === "photo") {
        await run("ffmpeg", [...base, ...image, rendition], options);
        return { kind, rendition: await readFile(rendition) };
      }

      await run("ffmpeg", [...base, ...image, poster], options);
      await run(
        "ffmpeg",
        [
          ...base,
          "-vf",
          "scale='min(720,iw)':'min(720,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
          "-t",
          "15",
          "-r",
          "24",
          "-c:v",
          "libx264",
          "-threads",
          "1",
          "-preset",
          "veryfast",
          "-pix_fmt",
          "yuv420p",
          "-crf",
          "26",
          "-maxrate",
          "1M",
          "-bufsize",
          "2M",
          "-movflags",
          "+faststart",
          rendition,
        ],
        options,
      );
      return {
        kind,
        rendition: await readFile(rendition),
        poster: await readFile(poster),
      };
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      if ((error as NodeJS.ErrnoException).code === "ENOENT")
        throw new ServiceUnavailableException(
          "The media processor is unavailable.",
        );
      throw new BadRequestException(
        "This file could not be processed. Try another photo or clip.",
      );
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
}
