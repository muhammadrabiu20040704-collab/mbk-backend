import mongoose from "mongoose";
import { env } from "../config/env.js";

export async function connectDatabase(uri: string = env.MONGODB_URI): Promise<void> {
  await mongoose.connect(uri);

  console.log("✅ MongoDB connected successfully");
}
