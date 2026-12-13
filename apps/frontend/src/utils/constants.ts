/**
 * Shared constants for the frontend application.
 * Consolidates duplicated constants from multiple components.
 */

/**
 * Harm category values - the enum-like string values used throughout the app.
 */
export const CATEGORY_KEYS = [
  'THREATS_VIOLENCE',
  'HARASSMENT',
  'HATE_SPEECH',
  'SEXUAL_CONTENT',
  'SELF_HARM',
  'PROFANITY',
  'RUDE_DISRESPECTFUL',
  'POLL',
] as const;

export type HarmCategory = (typeof CATEGORY_KEYS)[number];

/**
 * Harm categories with translation keys for settings/filtering UIs.
 */
export const HARM_CATEGORIES = [
  { value: 'THREATS_VIOLENCE', labelKey: 'detection.categories.THREATS_VIOLENCE' },
  { value: 'HARASSMENT', labelKey: 'detection.categories.HARASSMENT' },
  { value: 'HATE_SPEECH', labelKey: 'detection.categories.HATE_SPEECH' },
  { value: 'SEXUAL_CONTENT', labelKey: 'detection.categories.SEXUAL_CONTENT' },
  { value: 'SELF_HARM', labelKey: 'detection.categories.SELF_HARM' },
  { value: 'PROFANITY', labelKey: 'detection.categories.PROFANITY' },
  { value: 'RUDE_DISRESPECTFUL', labelKey: 'detection.categories.RUDE_DISRESPECTFUL' },
  { value: 'POLL', labelKey: 'detection.categories.POLL' },
] as const;

/**
 * MUI color names for each category (used with Chip color prop).
 */
export const CATEGORY_COLORS: Record<HarmCategory, 'error' | 'warning' | 'info'> = {
  THREATS_VIOLENCE: 'error',
  HARASSMENT: 'warning',
  HATE_SPEECH: 'error',
  SEXUAL_CONTENT: 'warning',
  SELF_HARM: 'error',
  PROFANITY: 'warning',
  RUDE_DISRESPECTFUL: 'warning',
  POLL: 'info',
};

/**
 * Get MUI color for a category, with fallback for unknown categories.
 */
export function getCategoryColor(category: string): 'error' | 'warning' | 'info' | 'default' {
  return CATEGORY_COLORS[category as HarmCategory] || 'default';
}

/**
 * Rich color definitions for custom styling (bg/text pairs).
 * Import designTokens where needed for the actual color values.
 */
export const CATEGORY_SEVERITY: Record<HarmCategory, 'high' | 'medium' | 'low'> = {
  THREATS_VIOLENCE: 'high',
  HARASSMENT: 'medium',
  HATE_SPEECH: 'high',
  SEXUAL_CONTENT: 'medium',
  SELF_HARM: 'high',
  PROFANITY: 'medium',
  RUDE_DISRESPECTFUL: 'medium',
  POLL: 'low',
};

/**
 * Default confidence threshold percentage.
 */
export const DEFAULT_CONFIDENCE_THRESHOLD = 70;

/**
 * Pagination defaults.
 */
export const DEFAULT_PAGE_SIZE = 20;
export const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];
