import mongoose from "mongoose";

const jobLevelSchema = new mongoose.Schema(
  {
    company: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      required: true,
      index: true,
    },

    code: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },

    name: {
      type: String,
      required: true,
      trim: true,
    },

    rank: {
      type: Number,
      required: true,
      min: 1,
    },

    description: {
      type: String,
      trim: true,
      default: "",
    },

    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  { timestamps: true }
);

jobLevelSchema.index(
  { company: 1, code: 1 },
  { unique: true, name: "unique_job_level_code_per_company" }
);

jobLevelSchema.index(
  { company: 1, rank: 1 },
  { unique: true, name: "unique_job_level_rank_per_company" }
);

const JobLevel =
  mongoose.models.JobLevel ||
  mongoose.model("JobLevel", jobLevelSchema);

export default JobLevel;
