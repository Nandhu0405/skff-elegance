import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { TEXT_LIMITS, legacySafeMaxLengthValidator } from '../utils/textValidation.js';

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

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_UTF8_BYTES = 72;

/**
 * Validates a plain-text password for creation and password updates/resets.
 */
export function validatePassword(password) {
  if (typeof password !== 'string' || password.length === 0 || password.trim().length === 0) {
    return {
      valid: false,
      message: 'Password is required and cannot be empty or contain only whitespace.',
    };
  }
  if (password.length < PASSWORD_MIN_LENGTH) {
    return {
      valid: false,
      message: `Password must be at least ${PASSWORD_MIN_LENGTH} characters long.`,
    };
  }
  if (Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_UTF8_BYTES) {
    return {
      valid: false,
      message: `Password must not exceed ${PASSWORD_MAX_UTF8_BYTES} UTF-8 bytes.`,
    };
  }
  return { valid: true };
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
      validate: legacySafeMaxLengthValidator('email', TEXT_LIMITS.EMAIL, {
        label: 'Email address',
      }),
    },
    username: {
      type: String,
      unique: true,
      sparse: true,
      lowercase: true,
      trim: true,
      validate: legacySafeMaxLengthValidator('username', TEXT_LIMITS.USERNAME, {
        label: 'Username',
      }),
    },
    password: {
      type: String,
      required: [true, 'Password is required'],
      minlength: [PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters long`],
      validate: {
        validator: (value) => validatePassword(value).valid,
        message: (props) => validatePassword(props.value).message,
      },
      select: false,
    },
    role: {
      type: String,
      set: (value) => normalizeRole(value) || value,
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
      validate: legacySafeMaxLengthValidator('title', TEXT_LIMITS.USER_TITLE, {
        label: 'Title',
      }),
    },
    phone: {
      type: String,
      trim: true,
      default: '',
      validate: legacySafeMaxLengthValidator('phone', TEXT_LIMITS.PHONE, {
        label: 'Phone',
      }),
    },
    department: {
      type: String,
      trim: true,
      default: '',
      validate: legacySafeMaxLengthValidator('department', TEXT_LIMITS.DEPARTMENT, {
        label: 'Department',
      }),
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    tokenVersion: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        ret.id = ret._id;
        delete ret.password;
        delete ret.tokenVersion;
        delete ret.__v;
        return ret;
      },
    },
    toObject: {
      transform(_doc, ret) {
        ret.id = ret._id;
        delete ret.password;
        delete ret.tokenVersion;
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
