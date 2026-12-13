/**
 * Phone number formatting utilities for the worker app.
 * Handles display name formatting for sender and chat names.
 */

/**
 * Check if a string looks like a phone number (raw digits or formatted phone).
 */
export function looksLikePhoneNumber(value: string): boolean {
  if (!value) return false;

  // Remove common phone formatting characters
  const cleaned = value.replace(/[\s\-\(\)\+\.]/g, '');

  // If it's mostly digits (allow some non-digit chars for formatting)
  const digitCount = (cleaned.match(/\d/g) || []).length;
  const totalLength = cleaned.length;

  // Consider it a phone number if it's all digits and at least 7 digits long
  if (digitCount >= 7 && digitCount / totalLength >= 0.9) {
    return true;
  }

  // Check for common phone patterns
  const phonePatterns = [
    /^\+?\d{7,15}$/,           // Plain digits with optional +
    /^\d{2,4}[\-\s]\d{3,4}[\-\s]\d{3,4}$/, // Formatted with separators
    /^\(\d{2,4}\)\s?\d{3,4}[\-\s]?\d{3,4}$/, // With parentheses
  ];

  return phonePatterns.some(pattern => pattern.test(value));
}

/**
 * Check if a number is likely a WhatsApp group JID (very long number, not a real phone).
 * WhatsApp group JIDs are typically 18+ digit random numbers.
 */
function isLikelyGroupId(value: string): boolean {
  const digits = value.replace(/\D/g, '');
  // Phone numbers are typically 7-15 digits. Group JIDs are 18+.
  return digits.length > 15;
}

/**
 * Format a phone number for display.
 * Handles Israeli and international formats.
 */
export function formatPhoneNumber(phoneNumber: string): string {
  if (!phoneNumber) return '';

  // Remove non-digit characters except leading +
  const hasPlus = phoneNumber.startsWith('+');
  const digits = phoneNumber.replace(/\D/g, '');

  if (!digits || digits.length < 7) {
    // Too short to be a phone number, return as-is
    return phoneNumber;
  }

  // Handle Israeli numbers (with or without country code 972)
  // Israeli mobile: 05X-XXX-XXXX (10 digits starting with 05)
  // Israeli with country code: 9725XXXXXXXXX (12 digits starting with 972)

  // Check for Israeli country code (972)
  if (digits.startsWith('972') && digits.length >= 12) {
    // Remove 972, format as local Israeli number with + prefix
    const localNumber = digits.slice(3);
    if (localNumber.startsWith('5') && localNumber.length === 9) {
      // Israeli mobile: +972-5X-XXX-XXXX
      return `+972-${localNumber.slice(0, 2)}-${localNumber.slice(2, 5)}-${localNumber.slice(5)}`;
    }
    // Other Israeli number
    return `+972-${localNumber.slice(0, 1)}-${localNumber.slice(1, 4)}-${localNumber.slice(4)}`;
  }

  // Israeli mobile without country code: 05X-XXX-XXXX
  if (digits.startsWith('05') && digits.length === 10) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  }

  // Israeli landline: 0X-XXX-XXXX (9 digits starting with 0)
  if (digits.startsWith('0') && digits.length === 9) {
    return `${digits.slice(0, 2)}-${digits.slice(2, 5)}-${digits.slice(5)}`;
  }

  // US format: (XXX) XXX-XXXX (10 digits)
  if (digits.length === 10 && !digits.startsWith('0')) {
    return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
  }

  // Generic international format for 11+ digit numbers
  if (digits.length >= 11 && digits.length <= 15) {
    // Try to identify country code (1-3 digits) and format rest
    const formatted = `+${digits.slice(0, digits.length - 10)} ${digits.slice(-10, -7)} ${digits.slice(-7, -4)}-${digits.slice(-4)}`;
    return formatted;
  }

  // Fallback: add dashes every 3-4 digits for readability
  if (digits.length <= 10) {
    if (digits.length <= 7) {
      return `${digits.slice(0, 3)}-${digits.slice(3)}`;
    }
    return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  }

  // Very long numbers: just add + prefix if it had one
  return hasPlus ? `+${digits}` : digits;
}

/**
 * Format a sender or chat name for display.
 * If the name looks like a raw phone number, format it nicely.
 * If it's a real name, return as-is.
 * If it's a WhatsApp group JID (very long number), show "Group Chat".
 *
 * @param name - The name or phone number to format
 * @param senderId - Optional senderId to extract phone from if name is missing
 * @param fallback - Fallback text if nothing is available
 */
export function formatDisplayName(
  name: string | undefined | null,
  senderId?: string | null,
  fallback: string = 'Unknown'
): string {
  // Check if it's a group JID (very long number) - show as "Group Chat"
  if (name && isLikelyGroupId(name)) {
    return 'Group Chat';
  }

  // If we have a name that doesn't look like a phone number, use it
  if (name && !looksLikePhoneNumber(name)) {
    return name;
  }

  // If name looks like a phone number, format it
  if (name && looksLikePhoneNumber(name)) {
    return formatPhoneNumber(name);
  }

  // If we have a senderId, extract and format the phone number
  if (senderId) {
    // Check for group JID suffix
    if (senderId.includes('@g.us')) {
      return 'Group Chat';
    }

    // Remove WhatsApp JID suffix (@s.whatsapp.net or @g.us)
    const phone = senderId.split('@')[0];

    // Check if extracted phone is a group ID (very long)
    if (phone && isLikelyGroupId(phone)) {
      return 'Group Chat';
    }

    if (phone && /^\d+$/.test(phone)) {
      return formatPhoneNumber(phone);
    }
    return phone || fallback;
  }

  return fallback;
}
