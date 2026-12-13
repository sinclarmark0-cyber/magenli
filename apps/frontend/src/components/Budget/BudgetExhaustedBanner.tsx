import { Alert, Typography, useTheme } from '@mui/material';
import AccountBalanceWalletIcon from '@mui/icons-material/AccountBalanceWallet';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useAuthStore } from '../../store/authStore';
import { budgetApi } from '../../services/api';

export function BudgetExhaustedBanner() {
  const { t } = useTranslation('budget');
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const theme = useTheme();

  const { data } = useQuery({
    queryKey: ['budget', 'status'],
    queryFn: budgetApi.getStatus,
    enabled: isAuthenticated,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

  if (!data?.overBudget) return null;

  return (
    <Alert
      severity="warning"
      icon={<AccountBalanceWalletIcon />}
      sx={{
        borderRadius: 0,
        borderBottom: `1px solid ${theme.palette.warning.dark}`,
      }}
    >
      <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
        {t('exhausted.title')}
      </Typography>
      <Typography variant="body2">
        {t('exhausted.message')}
      </Typography>
    </Alert>
  );
}
