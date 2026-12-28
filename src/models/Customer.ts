import mongoose from 'mongoose';

const AccountSchema = new mongoose.Schema({
  revision: { type: Number, required: true, min: 1 },
  balance: { type: Number, required: true, min: 0 },
  due: String,
  entries: [new mongoose.Schema({
    kind: { type: String, enum: ['advance', 'receipt', 'followUp', 'reverse'], required: true },
    mode: String, reference: String, clientRequestId: String,
    paise: Number, date: String, due: String, note: String, recordedAt: String, reverses: Number,
  }, { _id: false })],
}, { _id: false });

const CustomerSchema = new mongoose.Schema({
  customerAccount: { type: AccountSchema, default: undefined },
  agentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Agent',
    required: true,
    index: true,
  },
  type: {
    type: String,
    enum: ['motor', 'medical', 'fire', 'life', 'personal-accident', 'marine', 'workman-compensation', 'travel'],
    required: true,
  },

  // ── Common fields ──────────────────────────────────────────────────────────
  customerName: { type: String, required: true, trim: true },
  phone: { type: String, required: true, trim: true },
  additionalPhones: { type: [String], default: [] },
  email: { type: String, trim: true, default: '' },
  address: { type: String, trim: true, default: '' },
  policyNumber: { type: String, required: true, trim: true },
  companyId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Company',
    default: null,
    index: true,
  },
  premiumAmount: { type: String, required: true },
  premiumWithoutGst: { type: String, default: '' },
  sumInsured: { type: String, default: '' },
  startDate: { type: String, required: true },
  endDate: { type: String, required: true },

  familyGroupId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'FamilyGroup',
    default: null,
    index: true,
  },
  familyMemberName: { type: String, trim: true, default: '' },
  familyRelationship: { type: String, trim: true, default: '' },

  referredById: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'ReferralMember',
    default: null,
    index: true,
  },
  referralAgentCode: { type: String, trim: true, default: '' },
  commissionType: {
    type: String,
    enum: ['percentage', 'flat', ''],
    default: '',
  },
  commissionValue: { type: String, default: '' },
  // @deprecated — no longer used in calculations; kept for legacy data.
  // Settlement is now tracked via the ReferralPayment ledger model.
  commissionStatus: {
    type: String,
    enum: ['Pending', 'Paid'],
    default: 'Pending',
  },
  premiumPaidByAgency: { type: String, default: '' },
  // @deprecated — payments are now recorded in the ReferralPayment ledger.
  // These fields are kept for legacy data and migration purposes only.
  paymentReceivedFromReferral: { type: String, default: '' },
  paymentSentToReferral: { type: String, default: '' },

  // ── Type-specific fields (flexible per-type sub-document) ──────────────────
  // Motor:   { vehicleMake, vehicleModel, vehicleYear, registrationNumber,
  //            engineCC, fuelType, idvValue, ncbPercent, addOns, policyType,
  //            thirdPartyPremium, ownDamagePremium }
  // Medical: { dateOfBirth, age, gender, bloodGroup, preExistingConditions,
  //            smoker, numberOfMembers, members, cashlessHospitalNetwork }
  // Fire:    { propertyType, propertyAddress, builtUpArea, constructionType,
  //            propertyValue, stockValue, riskLocation }
  // Life:    { dateOfBirth, age, gender, occupation, annualIncome, smoker,
  //            nomineeName, nomineeRelation, lifePolicyType, sumAssured,
  //            premiumFrequency, maturityDate, policyTerm }
  // Personal Accident: { occupation, nomineeName, nomineeRelation, coverageType,
  //            disabilityCover, riskClass }
  // Marine:  { marineInsuranceType, cargoType, voyageFrom, voyageTo,
  //            transitMode, vesselName }
  // Workman Compensation: { employeeCount, industryType, totalWages,
  //            riskCategory, coverageLocation, employerLiabilityLimit }
  details: {
    type: mongoose.Schema.Types.Mixed,
    default: {},
  },

  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});



CustomerSchema.index({ agentId: 1, 'customerAccount.due': 1 }, {
  partialFilterExpression: { 'customerAccount.balance': { $gt: 0 } },
});

// Compound indexes for fast, scoped queries
CustomerSchema.index({ agentId: 1, type: 1 });
CustomerSchema.index({ agentId: 1, endDate: 1 });
CustomerSchema.index({ agentId: 1, startDate: 1 });
CustomerSchema.index({ agentId: 1, companyId: 1 });
CustomerSchema.index({ agentId: 1, createdAt: -1 });
CustomerSchema.index({ agentId: 1, policyNumber: 1 }, { unique: true });
CustomerSchema.index({ agentId: 1, familyGroupId: 1 });
CustomerSchema.index({ agentId: 1, referredById: 1 });

CustomerSchema.index({ agentId: 1, familyGroupId: 1, endDate: 1 });
CustomerSchema.index({ agentId: 1, referredById: 1, startDate: -1 });

// Next.js can reload this file while Mongoose still holds a pre-ledger model.
// A stale strict schema silently discards customerAccount during inserts and updates.
const cached = mongoose.models.Customer;
if (cached && !cached.schema.path('customerAccount.entries.clientRequestId')) {
  mongoose.deleteModel('Customer');
}

export default mongoose.models.Customer ||
  mongoose.model('Customer', CustomerSchema);
