import multer from "multer";
import type { FileFilterCallback } from "multer";
import type { Request } from "express";
import { MEDIA_LIMITS } from "./media.constants.js";

const storage = multer.memoryStorage();

const imageFileFilter = (
  _req: Request,
  file: Express.Multer.File,
  callback: FileFilterCallback,
): void => {
  if (!file.mimetype.startsWith("image/")) {
    callback(new Error("Only image files are allowed."));
    return;
  }

  callback(null, true);
};

export const profileImageUpload = multer({
  storage,
  fileFilter: imageFileFilter,
  limits: {
    fileSize: MEDIA_LIMITS.PROFILE_PICTURE_MAX_SIZE,
    files: 1,
  },
});

export const messageMediaUpload = multer({
  storage,
  limits: {
    fileSize: 100 * 1024 * 1024,
    files: 1,
  },
});

export const presentationCoverUpload = multer({
  storage,
  fileFilter: imageFileFilter,
  limits: {
    fileSize: MEDIA_LIMITS.COVER_PHOTO_MAX_SIZE,
    files: 1,
  },
});
