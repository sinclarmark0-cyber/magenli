/**
 * Hebrew text normalization utilities for contact/group name matching
 * Supports partial name matching with Hebrew final letter normalization
 */

/**
 * Normalize Hebrew text for consistent matching
 * - Converts final Hebrew letters to their regular forms (ך→כ, ם→מ, ן→נ, ף→פ, ץ→צ)
 * - Converts to lowercase for Latin script compatibility
 * - Trims and collapses multiple spaces
 * 
 * @param text - Text to normalize
 * @returns Normalized text string
 */
export function normalizeHebrewText(text: string): string {
  if (!text) return '';
  
  const normalized = text
    .replace(/ך/g, 'כ')
    .replace(/ם/g, 'מ')
    .replace(/ן/g, 'נ')
    .replace(/ף/g, 'פ')
    .replace(/ץ/g, 'צ')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
  
  return normalized;
}

/**
 * Check if search text matches target text with partial matching
 * Supports both Hebrew and Latin scripts
 * - Requires minimum 3 non-whitespace characters in normalized search text
 * - Uses contains matching (not starts with)
 * - Case-insensitive for Latin scripts
 * - Final letter normalization for Hebrew
 *
 * @param searchText - The exclusion pattern to search for (e.g., "דוד", "John")
 * @param targetText - The full name to check against (e.g., "דודי כהן", "John Doe")
 * @returns True if search text matches target text, false otherwise
 */
export function isMatch(searchText: string, targetText: string): boolean {
  if (!searchText || !targetText) return false;

  const normalizedSearch = normalizeHebrewText(searchText);
  const normalizedTarget = normalizeHebrewText(targetText);

  // Minimum 3 non-whitespace characters required to avoid overly broad matches
  const nonWhitespaceCount = normalizedSearch.replace(/\s/g, '').length;
  if (nonWhitespaceCount < 3) {
    return false;
  }

  // Use contains matching (partial)
  return normalizedTarget.includes(normalizedSearch);
}
