import { useState } from 'react';
import { createRoute, useNavigate, Navigate } from '@tanstack/react-router';
import {
  Container,
  Typography,
  Box,
  Paper,
  TextField,
  Button,
  Alert,
  CircularProgress,
} from '@mui/material';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { rootRoute } from '../__root';
import { accountsApi, WhatsAppAccount } from '../../services/api';
import { useAccountStore } from '../../store/accountStore';
import { useAuthStore } from '../../store/authStore';

export const addAccountRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/accounts/add',
  component: AddAccountPage,
});

function AddAccountPage() {
  const { t } = useTranslation('accounts');
  const { isAuthenticated } = useAuthStore();
  const { addAccount, accounts } = useAccountStore();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [accountName, setAccountName] = useState('');

  const createAccountMutation = useMutation({
    mutationFn: accountsApi.createAccount,
    onSuccess: (newAccount) => {
      addAccount(newAccount);
      // Seed the cache so the dashboard's redirect check sees the new account
      // immediately — invalidateQueries alone doesn't refetch unobserved queries.
      queryClient.setQueryData<WhatsAppAccount[]>(['accounts'], (old) => [...(old ?? []), newAccount]);
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      navigate({
        to: '/whatsapp-setup',
        // Pass account info if needed by whatsapp-setup page
      });
    },
  });

  if (!isAuthenticated()) {
    return <Navigate to="/login" />;
  }

  const canAddMore = accounts.length < 3;

  if (!canAddMore) {
    return (
      <Container maxWidth="sm">
        <Box sx={{ py: 4 }}>
          <Alert severity="warning" sx={{ mb: 2 }}>
            {t('limit.maxAccountsReached')}
            {' '}
            {t('limit.deleteToAddMore')}
          </Alert>
          <Button
            variant="outlined"
            onClick={() => navigate({ to: '/accounts/manage' })}
          >
            {t('limit.manageAccounts')}
          </Button>
        </Box>
      </Container>
    );
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (!accountName.trim()) {
      return;
    }

    createAccountMutation.mutate({
      name: accountName.trim(),
    });
  };

  const isFirstAccount = accounts.length === 0;

  return (
    <Container maxWidth="sm">
      <Box sx={{ py: 4 }}>
        {isFirstAccount ? (
          <>
            <Typography variant="h4" gutterBottom>
              {t('add.welcomeTitle')}
            </Typography>
            <Typography
              variant="body1"
              sx={{
                color: "text.secondary",
                mb: 3
              }}>
              {t('add.welcomeSubtitle')}
            </Typography>
          </>
        ) : (
          <Typography variant="h4" gutterBottom>
            {t('add.title')}
          </Typography>
        )}

        <Paper sx={{ p: 3, mt: 3 }}>
          <form onSubmit={handleSubmit}>
            <Typography
              variant="body2"
              sx={{
                color: "text.secondary",
                mb: 2
              }}>
              {isFirstAccount
                ? t('add.firstAccountDescription')
                : t('add.additionalAccountDescription')}
            </Typography>

            {createAccountMutation.isError && (
              <Alert severity="error" sx={{ mb: 2 }}>
                {(createAccountMutation.error as any)?.response?.data?.message ||
                  t('add.createError')}
              </Alert>
            )}

            <TextField
              fullWidth
              label={t('add.accountName')}
              value={accountName}
              onChange={(e) => setAccountName(e.target.value)}
              placeholder={t('add.accountNamePlaceholder')}
              autoFocus
              required
              disabled={createAccountMutation.isPending}
              error={!accountName.trim() && accountName.length > 0}
              helperText={
                !accountName.trim() && accountName.length > 0
                  ? t('add.accountNameRequired')
                  : t('add.accountCountOfMax', { current: accounts.length + 1, max: 3 })
              }
              sx={{ mb: 3 }}
            />

            <Box sx={{ display: 'flex', gap: 2 }}>
              {!isFirstAccount && (
                <Button
                  variant="outlined"
                  onClick={() => navigate({ to: '/' })}
                  disabled={createAccountMutation.isPending}
                >
                  {t('add.cancel')}
                </Button>
              )}
              <Button
                variant="contained"
                type="submit"
                disabled={createAccountMutation.isPending || !accountName.trim()}
                startIcon={createAccountMutation.isPending ? <CircularProgress size={20} /> : undefined}
                fullWidth={isFirstAccount}
              >
                {createAccountMutation.isPending ? t('add.creating') : (isFirstAccount ? t('add.getStarted') : t('add.continueToSetup'))}
              </Button>
            </Box>
          </form>
        </Paper>

        {accounts.length > 0 && (
          <Box sx={{ mt: 3 }}>
            <Typography variant="caption" sx={{
              color: "text.secondary"
            }}>
              {t('add.existingAccountsInfo', { count: accounts.length })}
            </Typography>
          </Box>
        )}
      </Box>
    </Container>
  );
}
