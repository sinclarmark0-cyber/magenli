import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { WhatsAppAccount } from '../services/api';

interface AccountState {
  accounts: WhatsAppAccount[];
  selectedAccountId: string | null;
  isLoading: boolean;
  error: string | null;

  // Actions
  setAccounts: (accounts: WhatsAppAccount[]) => void;
  selectAccount: (accountId: string) => void;
  addAccount: (account: WhatsAppAccount) => void;
  updateAccount: (accountId: string, updates: Partial<WhatsAppAccount>) => void;
  removeAccount: (accountId: string) => void;
  setLoading: (isLoading: boolean) => void;
  setError: (error: string | null) => void;
  reset: () => void;
}

export const useAccountStore = create<AccountState>()(
  persist(
    (set, get) => ({
      accounts: [],
      selectedAccountId: null,
      isLoading: false,
      error: null,

      setAccounts: (accounts: WhatsAppAccount[]) => {
        const currentSelectedId = get().selectedAccountId;
        const accountExists = accounts.some(a => a.id === currentSelectedId);

        set({
          accounts,
          // Auto-select first account if:
          // 1. No account is selected
          // 2. Previously selected account no longer exists
          selectedAccountId: !currentSelectedId || !accountExists
            ? accounts[0]?.id || null
            : currentSelectedId
        });
      },

      selectAccount: (accountId: string) => {
        const account = get().accounts.find(a => a.id === accountId);
        if (account) {
          set({ selectedAccountId: accountId });
        }
      },

      addAccount: (account: WhatsAppAccount) => {
        set(state => ({
          accounts: [...state.accounts, account],
          selectedAccountId: account.id, // Auto-select new account
        }));
      },

      updateAccount: (accountId: string, updates: Partial<WhatsAppAccount>) => {
        set(state => ({
          accounts: state.accounts.map(a =>
            a.id === accountId ? { ...a, ...updates } : a
          )
        }));
      },

      removeAccount: (accountId: string) => {
        set(state => {
          const remaining = state.accounts.filter(a => a.id !== accountId);
          return {
            accounts: remaining,
            // If deleted account was selected, auto-select first remaining
            selectedAccountId: state.selectedAccountId === accountId
              ? remaining[0]?.id || null
              : state.selectedAccountId
          };
        });
      },

      setLoading: (isLoading: boolean) => set({ isLoading }),

      setError: (error: string | null) => set({ error }),

      reset: () => set({
        accounts: [],
        selectedAccountId: null,
        isLoading: false,
        error: null,
      }),
    }),
    {
      name: 'account-storage',
      // Only persist the selected account ID, not the full accounts array
      // (accounts will be fetched from API on mount)
      partialize: (state) => ({
        selectedAccountId: state.selectedAccountId,
      }),
    }
  )
);
