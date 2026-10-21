import { UserModel, UserDoc, normalizeIdNumber } from '../models/User';

// All Mongo access for users lives here — services never import Mongoose directly.
export const UserRepository = {
  findByIdNumber(idNumber: string) {
    return UserModel.findOne({ idNumber: normalizeIdNumber(idNumber) }).select('+passwordHash').exec();
  },
  findByEmail(email: string) {
    return UserModel.findOne({ email: email.toLowerCase().trim() }).select('+passwordHash').exec();
  },
  findByEmailWithReset(email: string) {
    return UserModel.findOne({ email: email.toLowerCase().trim() }).select('+passwordResetCodeHash').exec();
  },
  findByPublicId(publicId: string) {
    return UserModel.findOne({ publicId }).exec();
  },
  // Password verification is the only caller that needs the hash; keep the
  // default projection free of it so profile reads cannot leak it by accident.
  findByPublicIdWithPassword(publicId: string) {
    return UserModel.findOne({ publicId }).select('+passwordHash').exec();
  },
  countActiveAdmins(exceptPublicId?: string) {
    return UserModel.countDocuments({
      role: 'ADMIN', active: true,
      ...(exceptPublicId ? { publicId: { $ne: exceptPublicId } } : {}),
    }).exec();
  },
  list(page = 1, limit = 20) {
    return UserModel.find().sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).exec();
  },
  count() {
    return UserModel.countDocuments().exec();
  },
  create(data: Partial<UserDoc>) {
    return UserModel.create(data);
  },
  updateByPublicId(publicId: string, patch: Partial<UserDoc>) {
    return UserModel.findOneAndUpdate({ publicId }, patch, { new: true }).exec();
  },
};
