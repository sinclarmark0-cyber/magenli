import { useState, useEffect, useRef } from 'react';
import {
  Select,
  MenuItem,
  Box,
  Typography,
  Divider,
  ListItemIcon,
  ListItemText,
  CircularProgress,
  Chip,
  SelectChangeEvent,
  Avatar,
} from '@mui/material';
import {
  Add as AddIcon,
  Settings as SettingsIcon,
  PhoneAndroid,
  AccountCircle as AccountCircleIcon,
} from '@mui/icons-material';
import { useAccountStore } from '../../store/accountStore';
import { useNavigate } from '@tanstack/react-router';
import { whatsappApi, type WhatsAppAccount } from '../../services/api';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

export function AccountSelector() {
  const { t } = useTranslation('accounts');
  const { accounts, selectedAccountId, selectAccount, setAccounts, isLoading, setLoading } = useAccountStore();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [isInitialLoad, setIsInitialLoad] = useState(true);
  // Track which account avatar images failed to load so we can show the
  // fallback icon instead of a broken image. The key is the account id; the
  // value is the URL that failed, so a fresh URL (e.g. after reconnect) retries.
  const [failedAvatarMap, setFailedAvatarMap] = useState<Map<string, string>>(new Map());

  // Track if we're in the initial load period (first 60 seconds)
  useEffect(() => {
    const timer = setTimeout(() => {
      setIsInitialLoad(false);
    }, 60000); // After 60 seconds, switch to slower refresh
    return () => clearTimeout(timer);
  }, []);

  // Fetch accounts with connection status
  // Refresh more frequently during initial load to catch WhatsApp connections
  const { data: fetchedAccounts, isLoading: isFetching } = useQuery({
    queryKey: ['accounts', 'status'],
    queryFn: whatsappApi.getAccountsWithStatus,
    staleTime: 15000, // Consider data fresh for 15 seconds
    refetchInterval: isInitialLoad ? 5000 : 30000, // Every 5s initially, then every 30s
    refetchOnWindowFocus: false,
  });

  // Reset failed avatars only for accounts whose profile-picture URL changed.
  // Clearing on every refetch would make broken images retry repeatedly and
  // flash the fallback icon.
  const prevAccountUrlsRef = useRef<Map<string, string>>(new Map());
  useEffect(() => {
    if (!fetchedAccounts) return;

    const nextUrls = new Map(fetchedAccounts.map((a) => [a.id, a.profilePictureUrl || '']));
    const prevUrls = prevAccountUrlsRef.current;

    setFailedAvatarMap((prev) => {
      const next = new Map(prev);
      for (const [id, url] of nextUrls) {
        if (prevUrls.get(id) !== url) {
          next.delete(id);
        }
      }
      return next;
    });

    prevAccountUrlsRef.current = nextUrls;
  }, [fetchedAccounts]);

  // Update store when accounts are fetched
  useEffect(() => {
    if (fetchedAccounts) {
      setAccounts(fetchedAccounts);
    }
  }, [fetchedAccounts, setAccounts]);

  // Update loading state
  useEffect(() => {
    setLoading(isFetching);
  }, [isFetching, setLoading]);

  const selectedAccount = accounts.find(a => a.id === selectedAccountId);
  const canAddMore = accounts.length < 3;

  const handleChange = (event: SelectChangeEvent<string>) => {
    const value = event.target.value;

    if (value === '__add__') {
      navigate({ to: '/accounts/add' });
    } else if (value === '__manage__') {
      navigate({ to: '/accounts/manage' });
    } else {
      selectAccount(value);
      setOpen(false);
      // Invalidate queries to refetch with new account, but keep profile
      // pictures: their query keys are already account-scoped, and a blanket
      // refetch of every visible avatar triggers WhatsApp rate limiting
      // (not-authorized -> backend negative-caches the JID for 15 minutes).
      queryClient.invalidateQueries({
        predicate: (query) => query.queryKey[0] !== 'profile-picture',
      });
    }
  };

  const shouldShowAvatarImage = (account: WhatsAppAccount): boolean => {
    return !!account.profilePictureUrl && failedAvatarMap.get(account.id) !== account.profilePictureUrl;
  };

  const handleAvatarError = (account: WhatsAppAccount) => {
    if (account.profilePictureUrl) {
      setFailedAvatarMap(prev => new Map(prev).set(account.id, account.profilePictureUrl));
    }
  };

  if (isLoading) {
    return (
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minWidth: 180 }}>
        <CircularProgress size={24} sx={{ color: 'white' }} />
      </Box>
    );
  }

  if (accounts.length === 0) {
    return (
      <Chip
        icon={<PhoneAndroid />}
        label={t('manage.addAccount')}
        onClick={() => navigate({ to: '/accounts/add' })}
        clickable
        sx={{
          bgcolor: 'rgba(255, 255, 255, 0.15)',
          color: 'white',
          '&:hover': {
            bgcolor: 'rgba(255, 255, 255, 0.25)',
          },
        }}
      />
    );
  }

  return (
    <Select
      value={selectedAccountId || ''}
      onChange={handleChange}
      open={open}
      onOpen={() => setOpen(true)}
      onClose={() => setOpen(false)}
      size="small"
      sx={{
        minWidth: 180,
        bgcolor: 'rgba(255, 255, 255, 0.15)',
        color: 'text.primary',
        '& .MuiSelect-icon': { color: 'text.primary' },
        '& .MuiOutlinedInput-notchedOutline': {
          borderColor: 'rgba(0, 0, 0, 0.23)',
        },
        '&:hover .MuiOutlinedInput-notchedOutline': {
          borderColor: 'rgba(0, 0, 0, 0.5)',
        },
        '&.Mui-focused .MuiOutlinedInput-notchedOutline': {
          borderColor: 'primary.main',
        },
      }}
      renderValue={(value) => {
        const account = accounts.find(a => a.id === value);
        if (!account) return null;

        return (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            {shouldShowAvatarImage(account) ? (
              <Avatar
                src={account.profilePictureUrl}
                alt={account.name}
                sx={{ width: 32, height: 32 }}
                onError={() => handleAvatarError(account)}
              />
            ) : (
              <Avatar
                sx={{ width: 32, height: 32, bgcolor: 'primary.main' }}
              >
                <AccountCircleIcon />
              </Avatar>
            )}
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {account.name}
            </Typography>
            {account.phoneNumber && (
              <Typography variant="caption" sx={{ opacity: 0.7 }}>
                ({account.phoneNumber})
              </Typography>
            )}
          </Box>
        );
      }}
    >
      {accounts.map((account) => (
        <MenuItem key={account.id} value={account.id}>
          <ListItemIcon>
            {shouldShowAvatarImage(account) ? (
              <Avatar
                src={account.profilePictureUrl}
                alt={account.name}
                sx={{ width: 32, height: 32 }}
                onError={() => handleAvatarError(account)}
              />
            ) : (
              <Avatar
                sx={{ width: 32, height: 32, bgcolor: 'primary.main' }}
              >
                <AccountCircleIcon fontSize="small" />
              </Avatar>
            )}
          </ListItemIcon>
          <ListItemText
            primary={account.name}
            secondary={account.phoneNumber || undefined}
            slotProps={{
              primary: { sx: { fontWeight: account.id === selectedAccountId ? 600 : 400 } }
            }}
          />
        </MenuItem>
      ))}

      <Divider sx={{ my: 1 }} />

      <MenuItem value="__add__" disabled={!canAddMore}>
        <ListItemIcon><AddIcon fontSize="small" /></ListItemIcon>
        <ListItemText
          primary={t('manage.addAccount')}
          secondary={!canAddMore ? t('manage.maxAccounts') : undefined}
        />
      </MenuItem>

      <MenuItem value="__manage__">
        <ListItemIcon><SettingsIcon fontSize="small" /></ListItemIcon>
        <ListItemText primary={t('manage.title')} />
      </MenuItem>
    </Select>
  );
}
