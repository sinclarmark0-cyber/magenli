/**
 * Shared types for Settings tab components.
 */
import { UpdateConfigDto } from '../../services/api';

/**
 * Props shared by all settings tab components.
 */
export interface SettingsTabProps {
  /** Current form data merged with config defaults */
  formData: UpdateConfigDto;
  /** Function to update form data */
  onFormChange: (updates: Partial<UpdateConfigDto>, options?: { save?: boolean }) => void;
}

/**
 * Props for NotificationsTab - includes connection disconnect notification toggle.
 */
export interface NotificationsTabProps extends SettingsTabProps {
  /** Handler for toggling WhatsApp disconnect notification */
  onDisconnectNotifyChange: (enabled: boolean) => void;
}

/**
 * Props for DetectionTab - includes privacy mode and exclusion list handlers.
 */
export interface DetectionTabProps extends SettingsTabProps {
  /** Handler for privacy mode toggle (shows confirmation dialog) */
  onPrivacyModeToggle: (enabled: boolean) => void;
  /** Handler for adding excluded contact */
  onAddExcludedContact: (contact: string) => void;
  /** Handler for removing excluded contact */
  onRemoveExcludedContact: (contact: string) => void;
  /** Handler for adding excluded group */
  onAddExcludedGroup: (group: string) => void;
  /** Handler for removing excluded group */
  onRemoveExcludedGroup: (group: string) => void;
}

/**
 * Props for AdvancedTab (Danger Zone) - includes delete functionality.
 */
export interface AdvancedTabProps extends SettingsTabProps {
  /** Handler for deleting all messages */
  onDeleteAllMessages: () => void;
  /** Whether delete operation is in progress */
  isDeleting: boolean;
}
