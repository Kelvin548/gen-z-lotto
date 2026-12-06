import argon2 from 'argon2';
import bcrypt from 'bcryptjs';

/**
 * Hashes a plaintext password using Argon2id with recommended parameters.
 */
export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 2 ** 16, // 64 MB
    timeCost: 3,
    parallelism: 1,
  });
}

/**
 * Verifies a plaintext password against an Argon2id hash (with bcrypt fallback for legacy/reset hashes).
 */
export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  try {
    if (hash.startsWith('$2a$') || hash.startsWith('$2b$') || hash.startsWith('$2y$')) {
      return await bcrypt.compare(password, hash);
    }
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}
