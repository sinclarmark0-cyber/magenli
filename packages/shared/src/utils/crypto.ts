import * as crypto from 'crypto';

/**
 * AES-256-GCM encryption/decryption utility for sensitive config data
 * Requires CONFIG_ENCRYPTION_KEY environment variable (32-byte base64 string)
 */

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 16; // 16 bytes for GCM
const AUTH_TAG_LENGTH = 16; // 16 bytes authentication tag
const SALT_LENGTH = 32; // 32 bytes salt

/**
 * Get encryption key from environment variable
 * @throws Error if CONFIG_ENCRYPTION_KEY is not set or invalid
 */
function getEncryptionKey(): Buffer {
  const keyBase64 = process.env.CONFIG_ENCRYPTION_KEY;
  
  if (!keyBase64) {
    throw new Error('CONFIG_ENCRYPTION_KEY environment variable is not set');
  }
  
  try {
    const key = Buffer.from(keyBase64, 'base64');
    if (key.length !== 32) {
      throw new Error('CONFIG_ENCRYPTION_KEY must be 32 bytes (256 bits) when decoded from base64');
    }
    return key;
  } catch (error: any) {
    throw new Error(`Invalid CONFIG_ENCRYPTION_KEY: ${error.message}`);
  }
}

/**
 * Encrypt a string using AES-256-GCM
 * @param plaintext The string to encrypt
 * @returns Base64-encoded encrypted string with IV, auth tag, and salt
 */
export function encrypt(plaintext: string): string {
  if (!plaintext) {
    throw new Error('Cannot encrypt empty string');
  }
  
  const key = getEncryptionKey();
  
  // Generate random IV and salt
  const iv = crypto.randomBytes(IV_LENGTH);
  const salt = crypto.randomBytes(SALT_LENGTH);
  
  // Create cipher
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  
  // Encrypt
  let encrypted = cipher.update(plaintext, 'utf8');
  encrypted = Buffer.concat([encrypted, cipher.final()]);
  
  // Get authentication tag
  const authTag = cipher.getAuthTag();
  
  // Combine: salt + iv + authTag + encrypted
  const combined = Buffer.concat([salt, iv, authTag, encrypted]);
  
  // Return as base64
  return combined.toString('base64');
}

/**
 * Decrypt a string encrypted with encrypt()
 * @param encryptedBase64 Base64-encoded encrypted string
 * @returns Decrypted plaintext string
 */
export function decrypt(encryptedBase64: string): string {
  if (!encryptedBase64) {
    throw new Error('Cannot decrypt empty string');
  }

  const key = getEncryptionKey();

  try {
    // Decode from base64
    const combined = Buffer.from(encryptedBase64, 'base64');

    // Extract components
    const salt = combined.subarray(0, SALT_LENGTH);
    const iv = combined.subarray(SALT_LENGTH, SALT_LENGTH + IV_LENGTH);
    const authTag = combined.subarray(
      SALT_LENGTH + IV_LENGTH,
      SALT_LENGTH + IV_LENGTH + AUTH_TAG_LENGTH
    );
    const encrypted = combined.subarray(SALT_LENGTH + IV_LENGTH + AUTH_TAG_LENGTH);

    // Create decipher
    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(authTag);

    // Decrypt
    let decrypted = decipher.update(encrypted);
    decrypted = Buffer.concat([decrypted, decipher.final()]);

    const decryptedStr = decrypted.toString('utf8');

    // Debug logging in development
    if (process.env.NODE_ENV === 'development' && process.env.DEBUG_DECRYPT === 'true') {
      console.log(`[crypto] Decrypted value (first 10 chars): ${decryptedStr.substring(0, 10)}, last 4: ${decryptedStr.substring(decryptedStr.length - 4)}, length: ${decryptedStr.length}`);
    }

    return decryptedStr;
  } catch (error: any) {
    throw new Error(`Decryption failed: ${error.message}`);
  }
}

/**
 * Generate a random 32-byte encryption key encoded as base64
 * Use this to generate CONFIG_ENCRYPTION_KEY for your environment
 */
export function generateEncryptionKey(): string {
  return crypto.randomBytes(32).toString('base64');
}

/**
 * Check if a value is encrypted (basic heuristic check)
 * @param value The value to check
 * @returns true if the value appears to be encrypted
 */
export function isEncrypted(value: string | null | undefined): boolean {
  if (!value) return false;
  
  try {
    const decoded = Buffer.from(value, 'base64');
    // Encrypted value should be at least: salt(32) + iv(16) + authTag(16) + data(1+) = 65 bytes
    return decoded.length >= 65;
  } catch {
    return false;
  }
}

