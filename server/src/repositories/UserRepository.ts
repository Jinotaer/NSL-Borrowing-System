import { ClientSession } from 'mongoose';
import { UserModel, UserDoc, normalizeIdNumber } from '../models/User';

// All Mongo access for users lives here — services never import Mongoose directly.
export const UserRepository = {
  findByIdNumber(idNumber: string) {
    return UserModel.findOne({ idNumber: normalizeIdNumber(idNumber) }).select('+passwordHash').exec();
  },
  findByEmail(email: string) {
    return UserModel.findOne({ email: email.toLowerCase().trim() }).select('+passwordHash').exec();
  },
  findByPublicId(publicId: string) {
    return UserModel.findOne({ publicId }).exec();
  },
  findByPublicIds(publicIds: string[]) {
    return UserModel.find({ publicId: { $in: publicIds } }).exec();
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
  // First-run setup reads and writes inside one transaction so the zero-user
  // check cannot race another bootstrap request.
  countInSession(session: ClientSession) {
    return UserModel.countDocuments().session(session).exec();
  },
  createInSession(data: Partial<UserDoc>, session: ClientSession) {
    return UserModel.create([data], { session }).then(([user]) => user);
  },
  create(data: Partial<UserDoc>) {
    return UserModel.create(data);
  },
  resetPassword(publicId: string, passwordHash: string) {
    // Bump the token version so every session issued before the reset is refused.
    return UserModel.findOneAndUpdate(
      { publicId },
      { passwordHash, $inc: { tokenVersion: 1 } },
      { new: true },
    ).exec();
  },
  updateByPublicId(publicId: string, patch: Partial<UserDoc>) {
    return UserModel.findOneAndUpdate({ publicId }, patch, { new: true }).exec();
  },
};
