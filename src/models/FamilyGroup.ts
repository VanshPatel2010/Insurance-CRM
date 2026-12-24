import mongoose from 'mongoose';

const FamilyGroupSchema = new mongoose.Schema({
  agentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Agent',
    required: true,
    index: true,
  },
  familyName: { type: String, required: true, trim: true, maxlength: 200 },
  normalizedName: { type: String, required: true, trim: true },
  primaryPolicyholderName: { type: String, required: true, trim: true, maxlength: 200 },
  primaryPhone: { type: String, trim: true, default: '', maxlength: 25 },
  notes: { type: String, trim: true, default: '', maxlength: 1000 },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

// Enforce case-insensitive, whitespace-normalized uniqueness per agent.
// Partial filter avoids colliding legacy docs that lack normalizedName until
// scripts/merge-duplicate-family-groups.ts backfills them.
FamilyGroupSchema.index(
  { agentId: 1, normalizedName: 1 },
  {
    unique: true,
    partialFilterExpression: { normalizedName: { $type: 'string' } },
  },
);

export function normalizeFamilyName(name: string) {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

export default mongoose.models.FamilyGroup ||
  mongoose.model('FamilyGroup', FamilyGroupSchema);
