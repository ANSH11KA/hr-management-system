// "Send wishes" / "Congratulate": one per sender, per person, per day (IST),
// enforced by the unique index. No free text is ever stored.
import mongoose from "mongoose";

const celebrationWishSchema = new mongoose.Schema(
  {
    from: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    to: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", required: true },
    kind: { type: String, enum: ["birthday", "anniversary"], required: true },
    date: { type: String, required: true }, // YYYY-MM-DD, IST
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: "celebrationwishes" }
);

celebrationWishSchema.index({ from: 1, to: 1, date: 1 }, { unique: true, name: "one_wish_per_sender_person_day" });

export default mongoose.models.CelebrationWish || mongoose.model("CelebrationWish", celebrationWishSchema);
