import "dotenv/config";
import mongoose, { Types } from "mongoose";

import { Presentation } from "../modules/presentations/presentation.model.js";
import {
  PresentationStatus,
  PresentationType,
  PresentationVisibility,
} from "../modules/presentations/presentation.enums.js";

async function runDiagnostics() {
  const uri = process.env.MONGODB_TEST_URI;

  if (!uri) {
    throw new Error("MONGODB_TEST_URI is required.");
  }

  await mongoose.connect(uri);

  const databaseName = mongoose.connection.db?.databaseName;

  if (databaseName !== "mbk_test") {
    throw new Error(`Safety check failed. Expected mbk_test, received ${databaseName}.`);
  }

  console.log("Connected safely to:", databaseName);

  const query = {
    $and: [
      {
        $or: [
          { visibility: PresentationVisibility.PUBLIC },
          {
            visibility: PresentationVisibility.CONNECTIONS,
            presenterId: {
              $in: [new Types.ObjectId()],
            },
          },
        ],
      },
      {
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
      },
    ],
  };

  const executionPlan = await Presentation.find(query)
    .sort({ createdAt: -1 })
    .skip(0)
    .limit(10)
    .explain("executionStats");

  console.dir(executionPlan, { depth: null });

  await mongoose.disconnect();
}

runDiagnostics().catch(async (error) => {
  console.error("Diagnostics failed:", error);

  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }

  process.exitCode = 1;
});
