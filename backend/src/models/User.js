import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

export const USER_ROLES = {
  ADMIN: 'ADMIN',
  SALES_EXECUTIVE: 'SALES_EXECUTIVE',
};

/**
 * Normalizes role strings (supports frontend 'WORKER' alias for 'SALES_EXECUTIVE').
 */
export function normalizeRole(role) {
  if (!role || typeof role !== 'string') return null;
  const cleaned = role.trim().toUpperCase().replace(/[\s-]+/g, '_');

  if (cleaned === 'ADMIN') return USER_ROLES.ADMIN;
  if (cleaned === 'SALES_EXECUTIVE' || cleaned === 'WORKER' || cleaned === 'SALES_MANAGER') {
    return USER_ROLES.SALES_EXECUTIVE;
  }
  return null;
}

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Full name is required'],
      trim: true,
      minlength: [2, 'Name must be at least 2 characters'],
      maxlength: [100, 'Name cannot exceed 100 characters'],
    },
    email: {
      type: String,
      required: [true, 'Email address is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, 'Please provide a valid email address'],
    },
    username: {
      type: String,
      unique: true,
      sparse: true,
      lowercase: true,
      trim: true,
    },
    password: {
      type: String,
      required: [true, 'Password is required'],
      minlength: [6, 'Password must be at least 6 characters'],
      select: false,
    },
    role: {
      type: String,
      enum: {
        values: Object.values(USER_ROLES),
        message: 'Role must be ADMIN or SALES_EXECUTIVE',
      },
      default: USER_ROLES.SALES_EXECUTIVE,
      required: true,
    },
    title: {
      type: String,
      trim: true,
      default: '',
    },
    phone: {
      type: String,
      trim: true,
      default: '',
    },
    department: {
      type: String,
      trim: true,
      default: '',
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        ret.id = ret._id;
        delete ret.password;
        delete ret.__v;
        return ret;
      },
    },
    toObject: {
      transform(_doc, ret) {
        ret.id = ret._id;
        delete ret.password;
        delete ret.__v;
        return ret;
      },
    },
  }
);

userSchema.pre('save', async function () {
  if (!this.isModified('password')) return;
  const salt = await bcrypt.genSalt(12);
  this.password = await bcrypt.hash(this.password, salt);
});

userSchema.methods.comparePassword = async function (candidatePassword) {
  return bcrypt.compare(candidatePassword, this.password);
};

const User = mongoose.model('User', userSchema);

export default User;
