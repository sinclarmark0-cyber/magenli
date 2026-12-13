/**
 * Detection settings tab - privacy mode, categories, thresholds, and exclusions.
 */
import { useState } from 'react';
import {
  Box,
  Typography,
  TextField,
  Slider,
  FormGroup,
  FormControlLabel,
  Checkbox,
  Alert,
  AlertTitle,
  Grid,
  Switch,
  Chip,
  Stack,
  IconButton,
} from '@mui/material';
import { Shield, Settings, Close, Add } from '@mui/icons-material';
import { useTranslation } from 'react-i18next';
import { AnimatedCard } from '../ui/AnimatedCard';
import { SettingsTabProps } from './types';
import { HARM_CATEGORIES } from '../../utils/constants';

interface DetectionTabProps extends SettingsTabProps {
  /** Handler for privacy mode toggle (shows confirmation dialog in parent) */
  onPrivacyModeToggle: (enabled: boolean) => void;
}

export function DetectionTab({ formData, onFormChange, onPrivacyModeToggle }: DetectionTabProps) {
  const { t } = useTranslation('settings');
  const [newContact, setNewContact] = useState('');
  const [newGroup, setNewGroup] = useState('');
  const [contactError, setContactError] = useState('');
  const [groupError, setGroupError] = useState('');

  const handleCategoryChange = (category: string) => {
    const current = formData.enabledCategories || [];
    const updated = current.includes(category)
      ? current.filter((c) => c !== category)
      : [...current, category];
    onFormChange({ enabledCategories: updated });
  };

  const isValidMinChars = (text: string): boolean => {
    const trimmed = text.trim();
    const nonWhitespace = trimmed.replace(/\s/g, '');
    return nonWhitespace.length >= 3;
  };

  const handleAddContact = () => {
    setContactError('');
    const trimmed = newContact.trim();
    if (!trimmed) return;

    if (!isValidMinChars(trimmed)) {
      setContactError(t('detection.minCharsError'));
      return;
    }

    const current = formData.excludedContacts || [];
    if (!current.includes(trimmed)) {
      onFormChange({ excludedContacts: [...current, trimmed] });
      setNewContact('');
    }
  };

  const handleContactChange = (value: string) => {
    setNewContact(value);
    if (contactError) setContactError('');
  };

  const handleRemoveContact = (contact: string) => {
    const current = formData.excludedContacts || [];
    onFormChange({ excludedContacts: current.filter((c) => c !== contact) });
  };

  const handleAddGroup = () => {
    setGroupError('');
    const trimmed = newGroup.trim();
    if (!trimmed) return;

    if (!isValidMinChars(trimmed)) {
      setGroupError(t('detection.minCharsError'));
      return;
    }

    const current = formData.excludedGroups || [];
    if (!current.includes(trimmed)) {
      onFormChange({ excludedGroups: [...current, trimmed] });
      setNewGroup('');
    }
  };

  const handleGroupChange = (value: string) => {
    setNewGroup(value);
    if (groupError) setGroupError('');
  };

  const handleRemoveGroup = (group: string) => {
    const current = formData.excludedGroups || [];
    onFormChange({ excludedGroups: current.filter((g) => g !== group) });
  };

  return (
    <Stack spacing={3} sx={{ px: 3, pb: 3 }}>
      {/* Privacy Mode */}
      <AnimatedCard hoverEffect={false}>
        <Box sx={{ p: 3 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', mb: 2 }}>
            <Shield sx={{ mr: 1.5, color: 'primary.main' }} />
            <Typography variant="h6">{t('detection.privacyMode')}</Typography>
          </Box>
          <Typography
            variant="body2"
            sx={{
              color: "text.secondary",
              mb: 2
            }}>
            {t('detection.privacyModeDescription')}
          </Typography>

          <FormControlLabel
            control={
              <Switch
                checked={formData.privacyMode ?? false}
                onChange={(e) => onPrivacyModeToggle(e.target.checked)}
              />
            }
            label={t('detection.enablePrivacyMode')}
          />

          {formData.privacyMode && (
            <Alert severity="warning" sx={{ mt: 2 }}>
              <AlertTitle>{t('detection.privacyModeActive')}</AlertTitle>
              {t('detection.privacyModeActiveDescription')}
            </Alert>
          )}
        </Box>
      </AnimatedCard>

      {/* Detection Settings */}
      <AnimatedCard hoverEffect={false}>
        <Box sx={{ p: 3 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', mb: 3 }}>
            <Settings sx={{ mr: 1.5, color: 'secondary.main' }} />
            <Typography variant="h6">{t('detection.detectionSettings')}</Typography>
          </Box>

          <Box sx={{ mb: 3 }}>
            <Typography gutterBottom>
              {t('detection.confidenceThreshold', { value: formData.confidenceThreshold ?? 70 })}
            </Typography>
            <Slider
              value={formData.confidenceThreshold ?? 70}
              onChange={(_, value) => onFormChange({ confidenceThreshold: value as number })}
              min={0}
              max={100}
              marks={[
                { value: 0, label: '0%' },
                { value: 50, label: '50%' },
                { value: 100, label: '100%' },
              ]}
              valueLabelDisplay="auto"
              sx={{ px: 3 }}
            />
            <Typography variant="caption" sx={{
              color: "text.secondary"
            }}>
              {t('detection.confidenceThresholdHelp')}
            </Typography>
          </Box>

          <Box>
            <Typography gutterBottom>{t('detection.enabledCategories')}</Typography>
            <FormGroup>
              <Grid container>
                {HARM_CATEGORIES.map((category) => (
                  <Grid
                    key={category.value}
                    size={{
                      xs: 12,
                      sm: 6
                    }}>
                    <FormControlLabel
                      control={
                        <Checkbox
                          checked={(formData.enabledCategories || []).includes(category.value)}
                          onChange={() => handleCategoryChange(category.value)}
                        />
                      }
                      label={t(category.labelKey)}
                    />
                  </Grid>
                ))}
              </Grid>
            </FormGroup>
          </Box>
        </Box>
      </AnimatedCard>

      {/* Exclusion Settings */}
      <AnimatedCard hoverEffect={false}>
        <Box sx={{ p: 3 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', mb: 2 }}>
            <Close sx={{ mr: 1.5, color: 'secondary.main' }} />
            <Typography variant="h6">{t('detection.exclusionSettings')}</Typography>
          </Box>
          <Typography
            variant="body2"
            sx={{
              color: "text.secondary",
              mb: 3
            }}>
            {t('detection.exclusionSettingsDescription')}
          </Typography>

          {/* Skip WhatsApp Channels */}
          <Box sx={{ mb: 3 }}>
            <FormControlLabel
              control={
                <Switch
                  checked={formData.skipChannels ?? true}
                  onChange={(e) => onFormChange({ skipChannels: e.target.checked })}
                />
              }
              label={t('detection.skipChannels')}
            />
            <Typography
              variant="body2"
              sx={{
                color: "text.secondary",
                ml: 4
              }}>
              {t('detection.skipChannelsHelp')}
            </Typography>
          </Box>

          {/* Excluded Contacts */}
          <Box sx={{ mb: 4 }}>
            <Typography variant="subtitle2" gutterBottom sx={{
              fontWeight: "bold"
            }}>
              {t('detection.excludedContacts')}
            </Typography>
            <Typography
              variant="caption"
              sx={{
                color: "text.secondary",
                display: 'block',
                mb: 2
              }}>
              {t('detection.excludedContactsHelp')}
            </Typography>
            <Box sx={{ display: 'flex', gap: 1, mb: 2 }}>
              <TextField
                size="small"
                fullWidth
                placeholder={t('detection.enterContactName')}
                value={newContact}
                onChange={(e) => handleContactChange(e.target.value)}
                onKeyPress={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddContact();
                  }
                }}
                error={!!contactError}
                helperText={contactError}
              />
              <IconButton color="primary" onClick={handleAddContact} disabled={!newContact.trim()}>
                <Add />
              </IconButton>
            </Box>
            <Stack direction="row" spacing={1} useFlexGap sx={{
              flexWrap: "wrap"
            }}>
              {(formData.excludedContacts || []).map((contact) => (
                <Chip
                  key={contact}
                  label={contact}
                  onDelete={() => handleRemoveContact(contact)}
                  color="default"
                  sx={{ mb: 1 }}
                />
              ))}
              {(!formData.excludedContacts || formData.excludedContacts.length === 0) && (
                <Typography
                  variant="body2"
                  sx={{
                    color: "text.secondary",
                    fontStyle: 'italic'
                  }}>
                  {t('detection.noContactsExcluded')}
                </Typography>
              )}
            </Stack>
          </Box>

          {/* Excluded Groups */}
          <Box>
            <Typography variant="subtitle2" gutterBottom sx={{
              fontWeight: "bold"
            }}>
              {t('detection.excludedGroups')}
            </Typography>
            <Typography
              variant="caption"
              sx={{
                color: "text.secondary",
                display: 'block',
                mb: 2
              }}>
              {t('detection.excludedGroupsHelp')}
            </Typography>
            <Box sx={{ display: 'flex', gap: 1, mb: 2 }}>
              <TextField
                size="small"
                fullWidth
                placeholder={t('detection.enterGroupName')}
                value={newGroup}
                onChange={(e) => handleGroupChange(e.target.value)}
                onKeyPress={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddGroup();
                  }
                }}
                error={!!groupError}
                helperText={groupError}
              />
              <IconButton color="primary" onClick={handleAddGroup} disabled={!newGroup.trim()}>
                <Add />
              </IconButton>
            </Box>
            <Stack direction="row" spacing={1} useFlexGap sx={{
              flexWrap: "wrap"
            }}>
              {(formData.excludedGroups || []).map((group) => (
                <Chip
                  key={group}
                  label={group}
                  onDelete={() => handleRemoveGroup(group)}
                  color="default"
                  sx={{ mb: 1 }}
                />
              ))}
              {(!formData.excludedGroups || formData.excludedGroups.length === 0) && (
                <Typography
                  variant="body2"
                  sx={{
                    color: "text.secondary",
                    fontStyle: 'italic'
                  }}>
                  {t('detection.noGroupsExcluded')}
                </Typography>
              )}
            </Stack>
          </Box>
        </Box>
      </AnimatedCard>
    </Stack>
  );
}
