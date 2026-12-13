import { useState } from 'react';
import {
  Box,
  Typography,
  Select,
  MenuItem,
  FormControl,
  InputLabel,
  Button,
  Stack,
  Chip,
} from '@mui/material';
import { FilterList as FilterIcon, Refresh as RefreshIcon } from '@mui/icons-material';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { motion, AnimatePresence } from 'framer-motion';
import { BehavioralAlert, behavioralAlertsApi } from '../../services/api';
import { AlertCard } from './AlertCard';

interface AlertsListProps {
  alerts: BehavioralAlert[];
  accountId: string;
}

export function AlertsList({ alerts, accountId }: AlertsListProps) {
  const { t } = useTranslation('behavioralAlerts');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [patternFilter, setPatternFilter] = useState<string>('all');
  const [severityFilter, setSeverityFilter] = useState<number>(0);

  // Filter alerts
  const filteredAlerts = alerts.filter((alert) => {
    if (statusFilter !== 'all' && alert.status !== statusFilter) return false;
    if (patternFilter !== 'all' && alert.pattern !== patternFilter) return false;
    if (severityFilter > 0 && alert.severity < severityFilter) return false;
    return true;
  });

  // Get unique patterns from alerts
  const uniquePatterns = [...new Set(alerts.map((a) => a.pattern))];

  const hasFilters = statusFilter !== 'all' || patternFilter !== 'all' || severityFilter > 0;

  const clearFilters = () => {
    setStatusFilter('all');
    setPatternFilter('all');
    setSeverityFilter(0);
  };

  return (
    <Box>
      {/* Filters */}
      <Box
        sx={{
          mb: 3,
          p: 2,
          backgroundColor: 'background.paper',
          borderRadius: 2,
          border: '1px solid',
          borderColor: 'divider',
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
          <FilterIcon />
          <Typography variant="h6" sx={{
            fontWeight: 600
          }}>
            {t('filters.title')}
          </Typography>
          {hasFilters && (
            <Chip
              label={filteredAlerts.length}
              size="small"
              color="primary"
              sx={{ ml: 'auto' }}
            />
          )}
        </Box>

        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <FormControl fullWidth size="small">
            <InputLabel>{t('filters.status')}</InputLabel>
            <Select
              value={statusFilter}
              label={t('filters.status')}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <MenuItem value="all">{t('filters.allStatuses')}</MenuItem>
              <MenuItem value="active">{t('statuses.active')}</MenuItem>
              <MenuItem value="acknowledged">{t('statuses.acknowledged')}</MenuItem>
            </Select>
          </FormControl>

          <FormControl fullWidth size="small">
            <InputLabel>{t('filters.pattern')}</InputLabel>
            <Select
              value={patternFilter}
              label={t('filters.pattern')}
              onChange={(e) => setPatternFilter(e.target.value)}
            >
              <MenuItem value="all">{t('filters.allPatterns')}</MenuItem>
              {uniquePatterns.map((pattern) => (
                <MenuItem key={pattern} value={pattern}>
                  {t(`patterns.${pattern}`)}
                </MenuItem>
              ))}
            </Select>
          </FormControl>

          <FormControl fullWidth size="small">
            <InputLabel>{t('filters.severity')}</InputLabel>
            <Select
              value={severityFilter}
              label={t('filters.severity')}
              onChange={(e) => setSeverityFilter(e.target.value as number)}
            >
              <MenuItem value={0}>{t('filters.allPatterns')}</MenuItem>
              <MenuItem value={3}>3+</MenuItem>
              <MenuItem value={5}>5+</MenuItem>
              <MenuItem value={7}>7+</MenuItem>
              <MenuItem value={9}>9+</MenuItem>
            </Select>
          </FormControl>

          {hasFilters && (
            <Button
              variant="outlined"
              onClick={clearFilters}
              sx={{ minWidth: { xs: '100%', sm: 'auto' } }}
            >
              {t('filters.clearFilters')}
            </Button>
          )}
        </Stack>
      </Box>

      {/* Results count */}
      {hasFilters && (
        <Typography
          variant="body2"
          sx={{
            color: "text.secondary",
            mb: 2
          }}>
          {filteredAlerts.length} / {alerts.length} {t('summary.totalActive').toLowerCase()}
        </Typography>
      )}

      {/* Alerts list */}
      <Stack spacing={2}>
        <AnimatePresence mode="popLayout">
          {filteredAlerts.map((alert, index) => (
            <motion.div
              key={alert.id}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, x: -100 }}
              transition={{ duration: 0.3, delay: index * 0.05 }}
            >
              <AlertCard alert={alert} accountId={accountId} />
            </motion.div>
          ))}
        </AnimatePresence>
      </Stack>

      {filteredAlerts.length === 0 && (
        <Box
          sx={{
            py: 8,
            textAlign: 'center',
          }}
        >
          <Typography variant="h6" sx={{
            color: "text.secondary"
          }}>
            {hasFilters ? t('filters.clearFilters') : t('noAlerts')}
          </Typography>
        </Box>
      )}
    </Box>
  );
}
