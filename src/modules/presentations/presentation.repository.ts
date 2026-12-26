import type { Types } from "mongoose";
import {
  PresentationStatus,
  PresentationType,
  PresentationVisibility,
} from "./presentation.enums.js";
import { Presentation } from "./presentation.model.js";
import type {
  IPresentation,
  PresentationListFilters,
  UpdatePresentationInput,
} from "./presentation.types.js";

export class PresentationRepository {
  // Create a new presentation
  async create(data: Partial<IPresentation>) {
    return Presentation.create(data);
  }

  // Find a presentation by its ID
  async findById(presentationId: Types.ObjectId) {
    return Presentation.findById(presentationId);
  }

  // Find all presentations belonging to a presenter
  async findByPresenter(presenterId: Types.ObjectId) {
    return Presentation.find({ presenterId }).sort({
      createdAt: -1,
    });
  }

  // Update a presentation by its ID
  async updateById(presentationId: Types.ObjectId, updates: UpdatePresentationInput) {
    const { scheduledAt, ...otherUpdates } = updates;

    const updateQuery: {
      $set: Partial<IPresentation>;
      $unset?: { scheduledAt: 1 };
    } = {
      $set: otherUpdates,
    };

    if (scheduledAt === null) {
      updateQuery.$unset = { scheduledAt: 1 };
    } else if (scheduledAt !== undefined) {
      updateQuery.$set.scheduledAt =
        scheduledAt instanceof Date ? scheduledAt : new Date(scheduledAt);
    }

    return Presentation.findByIdAndUpdate(presentationId, updateQuery, {
      returnDocument: "after",
      runValidators: true,
    });
  }

  // Delete a presentation by its ID
  async deleteById(presentationId: Types.ObjectId) {
    return Presentation.findByIdAndDelete(presentationId);
  }

  // Retrieve presentations with filtering, searching and pagination
  async findMany(filters: PresentationListFilters, page: number, limit: number) {
    const query: Record<string, unknown> = {};
    const andConditions: Record<string, unknown>[] = [];

    // 1. Visibility filtering (fail-closed)
    const visibilityConditions: Record<string, unknown>[] = [];

    if (filters.visibility?.includes(PresentationVisibility.PUBLIC)) {
      visibilityConditions.push({
        visibility: PresentationVisibility.PUBLIC,
      });
    }

    if (
      filters.visibility?.includes(PresentationVisibility.CONNECTIONS) &&
      filters.presenterIds?.length
    ) {
      visibilityConditions.push({
        visibility: PresentationVisibility.CONNECTIONS,
        presenterId: { $in: filters.presenterIds },
      });
    }

    // Never return records when no valid visibility condition exists.
    if (visibilityConditions.length === 0) {
      query._id = { $exists: false };
    } else {
      andConditions.push({
        $or: visibilityConditions,
      });
    }

    // 2. Feed filtering
    if (filters.feedMode) {
      andConditions.push({
        $or: [
          {
            presentationType: PresentationType.RECORDED,
            status: PresentationStatus.PUBLISHED,
          },
          {
            presentationType: PresentationType.LIVE,
            status: PresentationStatus.SCHEDULED,
            scheduledAt: { $gte: new Date() },
          },
        ],
      });
    } else {
      if (filters.status) {
        query.status = filters.status;
      }

      if (filters.presentationType) {
        query.presentationType = filters.presentationType;
      }

      if (filters.scheduledAfter) {
        query.scheduledAt = {
          $gte: filters.scheduledAfter,
        };
      }
    }

    // 3. Category filter
    if (filters.category) {
      query.category = filters.category;
    }

    // 4. Search by title, topic or description
    if (filters.search) {
      const escapedSearch = filters.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

      const searchRegex = new RegExp(escapedSearch, "i");

      andConditions.push({
        $or: [{ title: searchRegex }, { topic: searchRegex }, { description: searchRegex }],
      });
    }

    // 5. Combine query conditions
    if (andConditions.length > 0) {
      query.$and = andConditions;
    }

    // 6. Calculate pagination offset
    const skip = (page - 1) * limit;

    // 7. Fetch records and total count concurrently
    const [presentations, total] = await Promise.all([
      Presentation.find(query)
        .sort(filters.scheduledAfter ? { scheduledAt: 1, createdAt: -1 } : { createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),

      Presentation.countDocuments(query),
    ]);

    // 8. Return paginated results
    return {
      presentations,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }
}

export const presentationRepository = new PresentationRepository();
