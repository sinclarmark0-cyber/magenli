import { Avatar, SxProps, Theme } from '@mui/material';
import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { extractInitials } from '../utils/formatters';
import { whatsappApi } from '../services/api';

interface ContactAvatarProps {
  /** Contact name for initials fallback */
  name: string;
  /** Profile picture URL (optional, deprecated - use jid + accountId instead) */
  profilePicUrl?: string | null;
  /** WhatsApp JID (e.g., "1234567890@s.whatsapp.net" or "123456789@g.us") */
  jid?: string;
  /** Account ID for fetching profile picture via proxy */
  accountId?: string;
  /** Avatar size */
  size?: 'small' | 'medium' | 'large';
  /** Material-UI style overrides */
  sx?: SxProps<Theme>;
}

const STALE_TIME_MS = 60 * 60 * 1000; // 1 hour - consider fresh
const GC_TIME_MS = 7 * 24 * 60 * 60 * 1000; // 7 days - keep in cache

/**
 * ContactAvatar displays a contact's profile picture or initials.
 *
 * Uses React Query for stale-while-revalidate: 1h staleTime, 7d gcTime.
 * Fetches via authenticated backend (persistent profile picture cache).
 * Falls back to initials on error or when no picture is available.
 *
 * Automatically retries every 15s (up to ~90s) if the initial fetch fails (e.g., socket still initializing).
 */
export function ContactAvatar({
  name,
  profilePicUrl,
  jid,
  accountId,
  size = 'medium',
  sx,
}: ContactAvatarProps) {
  const [loadFailed, setLoadFailed] = useState(false);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);

  const enabled = !!(jid && accountId);

  useEffect(() => {
    setLoadFailed(false);
  }, [jid, accountId]);

  const { data: blob, isFetching } = useQuery({
    queryKey: ['profile-picture', jid, accountId],
    queryFn: () => whatsappApi.getProfilePicture(jid!, accountId!, { force: false }),
    enabled,
    staleTime: STALE_TIME_MS,
    gcTime: GC_TIME_MS,
    refetchOnWindowFocus: false,
    retry: false,
    // Keep retrying every 15s while picture is missing (socket may be initializing).
    // Stops after data arrives or after ~90s (6 failures). Kept slow to avoid
    // hammering WhatsApp with fetch storms (rate limiting -> negative cache).
    refetchInterval: (query) => {
      if (!query.state.data && query.state.dataUpdateCount === 0 && query.state.fetchFailureCount < 6) {
        return 15000;
      }
      return false;
    },
  });

  // Create/revoke the object URL in the commit phase (never during render):
  // a render-phase revoke can kill a URL that ends up committed, firing the
  // img onError and hiding a perfectly valid picture behind initials.
  useEffect(() => {
    // Only create object URL if blob is a valid Blob object with image MIME type
    if (!(blob && blob instanceof Blob && blob.type.startsWith('image/'))) {
      setBlobUrl(null);
      return;
    }
    let url: string;
    try {
      url = URL.createObjectURL(blob);
    } catch (error) {
      console.error('Failed to create object URL:', error);
      setBlobUrl(null);
      return;
    }
    setBlobUrl(url);
    // A fresh picture arrived - clear any stale load failure so it gets shown
    setLoadFailed(false);
    return () => URL.revokeObjectURL(url);
  }, [blob]);

  // Legacy: direct URL when jid/accountId not provided
  const legacyUrl = !enabled && profilePicUrl ? profilePicUrl : null;

  const showImage = (blobUrl || legacyUrl) && !loadFailed;
  const isStale = enabled && (isFetching && blobUrl); // show subtle cue while refetching

  const sizeMap = {
    small: 32,
    medium: 40,
    large: 56,
  };
  const avatarSize = sizeMap[size];
  const initials = extractInitials(name);

  const getBackgroundColor = (contactName: string): string => {
    let hash = 0;
    for (let i = 0; i < contactName.length; i++) {
      hash = contactName.charCodeAt(i) + ((hash << 5) - hash);
    }
    const colors = [
      '#1976d2', '#388e3c', '#d32f2f', '#f57c00', '#7b1fa2', '#0097a7',
      '#c2185b', '#5d4037', '#455a64', '#00796b',
    ];
    return colors[Math.abs(hash) % colors.length];
  };

  return (
    <Avatar
      src={showImage ? (blobUrl ?? legacyUrl ?? undefined) : undefined}
      alt={name}
      onError={() => setLoadFailed(true)}
      sx={{
        width: avatarSize,
        height: avatarSize,
        bgcolor: showImage ? undefined : getBackgroundColor(name),
        fontSize: size === 'small' ? '0.875rem' : size === 'large' ? '1.25rem' : '1rem',
        fontWeight: 500,
        opacity: isStale ? 0.85 : 1,
        transition: 'opacity 0.2s ease',
        ...sx,
      }}
    >
      {!showImage && initials}
    </Avatar>
  );
}
