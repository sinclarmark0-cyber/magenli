/**
 * Shared formatting utilities for the frontend application.
 * Consolidates duplicated formatting functions from multiple components.
 */

/**
 * Check if a string looks like a phone number (raw digits or formatted phone).
 * Used to distinguish between real names and phone numbers stored as names.
 */
export function looksLikePhoneNumber(value: string): boolean {
  if (!value) return false;

  // Remove common phone formatting characters
  const cleaned = value.replace(/[\s\-\(\)\+\.]/g, '');

  // If it's mostly digits (allow some non-digit chars for formatting)
  const digitCount = (cleaned.match(/\d/g) || []).length;
  const totalLength = cleaned.length;

  // Consider it a phone number if:
  // - It's all digits and at least 7 digits long
  // - Or starts with + and is mostly digits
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
  // Always show Israeli local format for consistency

  // Check for Israeli country code (972)
  if (digits.startsWith('972') && digits.length >= 12) {
    // Convert to local Israeli format: 0XX-XXX-XXXX
    const localNumber = digits.slice(3);
    if (localNumber.startsWith('5') && localNumber.length === 9) {
      // Israeli mobile: 05X-XXX-XXXX
      return `0${localNumber.slice(0, 1)}-${localNumber.slice(1, 4)}-${localNumber.slice(4)}`;
    }
    // Other Israeli number (landline)
    return `0${localNumber.slice(0, 1)}-${localNumber.slice(1, 4)}-${localNumber.slice(4)}`;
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

  // US number with country code: +1 (XXX) XXX-XXXX (11 digits starting with 1)
  if (digits.length === 11 && digits.startsWith('1')) {
    return `+1 (${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7)}`;
  }

  // Generic international format for 11+ digit numbers
  if (digits.length >= 11) {
    // Format as: +CC XXX XXX-XXXX (country code + 10-digit local number)
    const countryCodeLen = digits.length - 10;
    const formatted = `+${digits.slice(0, countryCodeLen)} ${digits.slice(countryCodeLen, countryCodeLen + 3)} ${digits.slice(countryCodeLen + 3, countryCodeLen + 6)}-${digits.slice(countryCodeLen + 6)}`;
    return formatted;
  }

  // Fallback: add dashes every 3-4 digits for readability
  if (digits.length <= 10) {
    // Short number: XXX-XXXX or XXX-XXX-XXXX
    if (digits.length <= 7) {
      return `${digits.slice(0, 3)}-${digits.slice(3)}`;
    }
    return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  }

  // Very long numbers: just add + prefix if it had one
  return hasPlus ? `+${digits}` : digits;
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
 * Check if a sender name is a generic placeholder indicating incomplete sender info.
 * Generic placeholders include: "Group Member", "Unknown", etc.
 */
export function isGenericSenderName(name: string | undefined | null): boolean {
  if (!name) return true;

  const genericPlaceholders = [
    'group member',
    'unknown',
    'unknown sender',
    'anonymous',
    'whatsapp user',
  ];

  return genericPlaceholders.some(placeholder =>
    name.toLowerCase().trim() === placeholder
  );
}

/**
 * Format a sender or chat name for display.
 * If the name looks like a raw phone number, format it nicely.
 * If it's a real name, return as-is.
 * If it's a WhatsApp group JID (very long number), show "Group Chat".
 *
 * @param name - The name or phone number to format
 * @param senderId - Optional senderId to extract phone from if name is missing
 * @param chatName - Optional chat/group name to use for unknown senders
 * @param fallback - Fallback text if nothing is available
 */
export function formatDisplayName(
  name: string | undefined | null,
  senderId?: string | null,
  chatName?: string | null,
  fallback: string = 'Unknown'
): string {
  // Check if it's a group JID (very long number) - show as "Group Chat"
  if (name && isLikelyGroupId(name)) {
    return 'Group Chat';
  }

  // If we have a generic placeholder sender name and we're in a group chat
  // Show "Unknown Sender - {GroupName}" instead
  if (isGenericSenderName(name) && chatName) {
    return `Unknown Sender - ${chatName}`;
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

    // Check for LID (Linked ID) — anonymous WhatsApp identifier, not a phone number
    if (senderId.endsWith('@lid')) {
      return 'WhatsApp User';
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

/**
 * Format a date for display using locale-aware formatting.
 * @param date - Date string or Date object
 * @param locale - Locale string (default: browser locale)
 * @param options - Intl.DateTimeFormatOptions
 */
export function formatDate(
  date: string | Date,
  locale?: string,
  options?: Intl.DateTimeFormatOptions,
): string {
  const dateObj = typeof date === 'string' ? new Date(date) : date;
  return dateObj.toLocaleString(locale, options);
}

/**
 * Format a date as date only (no time).
 */
export function formatDateOnly(
  date: string | Date,
  locale?: string,
  options?: Intl.DateTimeFormatOptions,
): string {
  const dateObj = typeof date === 'string' ? new Date(date) : date;
  return dateObj.toLocaleDateString(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    ...options,
  });
}

/** Map an i18next language code to an Intl BCP-47 locale tag. */
export function localeForI18n(lang: string): string {
  if (lang === 'he') return 'he-IL';
  if (lang === 'ru') return 'ru-RU';
  return 'en-US';
}

/**
 * Format a date as time only.
 */
export function formatTimeOnly(
  date: string | Date,
  locale?: string,
  options?: Intl.DateTimeFormatOptions,
): string {
  const dateObj = typeof date === 'string' ? new Date(date) : date;
  return dateObj.toLocaleTimeString(locale, {
    hour: '2-digit',
    minute: '2-digit',
    ...options,
  });
}

/**
 * Format a confidence percentage for display.
 */
export function formatConfidence(confidence: number): string {
  return `${Math.round(confidence)}%`;
}

/**
 * Format a number with locale-aware thousands separators.
 */
export function formatNumber(value: number, locale?: string): string {
  return Math.round(value).toLocaleString(locale);
}

/**
 * Truncate text with ellipsis.
 */
export function truncateText(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return text.slice(0, maxLength - 3) + '...';
}

/**
 * Extract initials from a name for avatar display.
 * Handles various formats: names, phone numbers, generic placeholders.
 * 
 * @param name - Display name to extract initials from
 * @returns 1-2 character initials or emoji for special cases
 * 
 * @example
 * extractInitials("John Doe") // "JD"
 * extractInitials("+1234567890") // "📞"
 * extractInitials("Group Member") // "GM"
 * extractInitials("Unknown") // "?"
 */
export function extractInitials(name: string | undefined | null): string {
  if (!name || name.trim() === '') {
    return '?';
  }

  const trimmed = name.trim();

  // Handle phone numbers - return phone emoji
  if (looksLikePhoneNumber(trimmed)) {
    return '📞';
  }

  // Handle generic placeholders
  if (isGenericSenderName(trimmed)) {
    // Return first letter of each word for generic names
    const words = trimmed.split(/\s+/).filter(w => w.length > 0);
    if (words.length >= 2) {
      return (words[0][0] + words[1][0]).toUpperCase();
    }
    return words[0]?.[0]?.toUpperCase() || '?';
  }

  // Handle group JIDs (very long numbers)
  if (isLikelyGroupId(trimmed)) {
    return '👥'; // Group emoji
  }

  // Handle normal names - extract first letter of first two words
  const words = trimmed.split(/\s+/).filter(w => w.length > 0);
  
  if (words.length === 0) {
    return '?';
  }
  
  if (words.length === 1) {
    // Single word - take first 2 characters
    const word = words[0];
    if (word.length === 1) {
      return word.toUpperCase();
    }
    return (word[0] + word[1]).toUpperCase();
  }
  
  // Multiple words - take first letter of first two words
  return (words[0][0] + words[1][0]).toUpperCase();
}
