import type { Types } from "mongoose";

import type {
  PresentationStatus,
  PresentationType,
  PresentationVisibility,
  RecordingPreference,
} from "./presentation.enums.js";

import type { UploadedMedia } from "../../shared/media/media.types.js";

export interface IPresentation {
  presenterId: Types.ObjectId;

  title: string;
  description: string;

  category: string;
  topic: string;

  coverImage?: UploadedMedia;

  presentationType: PresentationType;
  status: PresentationStatus;
  visibility: PresentationVisibility;
  recordingPreference: RecordingPreference;

  scheduledAt?: Date;
  durationMinutes?: number;

  createdAt: Date;
  updatedAt: Date;
}

export interface PresentationListFilters {
  visibility?: PresentationVisibility[];
  presenterIds?: Types.ObjectId[];
  status?: PresentationStatus;
  presentationType?: PresentationType;
  feedMode?: boolean;
  category?: string;
  search?: string;
  scheduledAfter?: Date;
}

export type UpdatePresentationInput = {
  title?: string;
  description?: string;
  category?: string;
  topic?: string;
  visibility?: PresentationVisibility;
  recordingPreference?: RecordingPreference;
  scheduledAt?: Date | string | null;
  durationMinutes?: number;
  status?: PresentationStatus;
  coverImage?: UploadedMedia;
};
