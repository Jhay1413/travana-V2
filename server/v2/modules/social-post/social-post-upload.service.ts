import { AppError } from "../../utils/error-handler";
import { buildImageKey, buildImageProxyUrl, getPresignedPutUrl, ALLOWED_IMAGE_MIME_TYPES } from "../../utils/image-storage";
import { assertCanCreateGeneralPost } from "./social-post.service";
import { GENERAL_POST_MAX_IMAGE_BYTES, GENERAL_POST_MAX_UPLOAD_FILES } from "./social-post.types";
import type { Scope } from "../../utils/scope";
import type { PresignGeneralPostImageInput, PresignGeneralPostImageResult } from "./social-post.types";

/** Every general-post upload lives under this prefix, then the agency id taken from the caller's scope. */
export const GENERAL_POST_IMAGE_KEY_PREFIX = "social-media";

export const socialPostUploadService = {
  /**
   * Presigned direct-to-S3 PUTs (same single-PUT pattern as quote and training uploads) so a general post's
   * photos are stored durably and survive "Save draft". The server builds every key, always as
   * `social-media/<orgId>/<timestamp>-<uuid>.<ext-from-mime>`: the agency comes from the caller's scope and the
   * extension from the mime type, never from the client. Touches no DB row; the client stores the returned
   * `proxyUrl` in the post's `post_images`.
   */
  async presignUploads(files: PresignGeneralPostImageInput[], scope: Scope | { orgId: null }): Promise<PresignGeneralPostImageResult[]> {
    const s = assertCanCreateGeneralPost(scope);
    if (!files.length || files.length > GENERAL_POST_MAX_UPLOAD_FILES) {
      throw new AppError(`Choose between 1 and ${GENERAL_POST_MAX_UPLOAD_FILES} images`, 400);
    }
    const prefix = `${GENERAL_POST_IMAGE_KEY_PREFIX}/${s.orgId}`;
    return Promise.all(
      files.map(async ({ contentType, size }) => {
        if (!(ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(contentType)) {
          throw new AppError("Only JPEG, PNG, WebP and GIF images can be uploaded", 400);
        }
        if (!Number.isFinite(size) || size <= 0 || size > GENERAL_POST_MAX_IMAGE_BYTES) {
          throw new AppError("Each image must be 20 MB or smaller", 400);
        }
        // Empty filename: the extension is derived from the mime type only.
        const key = buildImageKey(prefix, "", contentType);
        const uploadUrl = await getPresignedPutUrl(key, contentType, size);
        return { uploadUrl, key, proxyUrl: buildImageProxyUrl(key) };
      }),
    );
  },
};
