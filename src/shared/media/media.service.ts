import { cloudinary } from "./cloudinary.config.js";
import type { UploadedMedia, MediaResourceType } from "./media.types.js";

export class MediaService {
  async upload(
    buffer: Buffer,
    folder: string,
    resourceType: MediaResourceType = "image",
  ): Promise<UploadedMedia> {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
      throw new Error("A valid non-empty media buffer is required.");
    }

    if (!folder || !folder.trim()) {
      throw new Error("A valid upload folder is required.");
    }

    if (resourceType !== "image" && resourceType !== "video") {
      throw new Error("Invalid media resource type.");
    }

    return new Promise((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream(
        {
          folder: folder.trim(),
          resource_type: resourceType,
        },
        (error, result) => {
          if (error || !result) {
            reject(error ?? new Error("Media upload failed."));
            return;
          }

          if (result.resource_type !== resourceType || !result.secure_url || !result.public_id) {
            reject(new Error("Cloudinary returned invalid media metadata."));
            return;
          }

          resolve({
            url: result.secure_url,
            publicId: result.public_id,
            resourceType,
            width: result.width,
            height: result.height,
            format: result.format,
            bytes: result.bytes,
          });
        },
      );

      uploadStream.end(buffer);
    });
  }

  async delete(publicId: string, resourceType: MediaResourceType = "image"): Promise<void> {
    await cloudinary.uploader.destroy(publicId, {
      resource_type: resourceType,
    });
  }
}

export const mediaService = new MediaService();
