import { useState, useEffect } from 'react';
import { CircularProgress, Box } from '@mui/material';
import { api } from '../services/api';

interface AuthenticatedVideoProps {
  src: string;
  style?: React.CSSProperties;
}

/**
 * Securely loads videos that require authentication
 *
 * Fetches video via axios with auth headers, then creates a blob URL
 * for the native video element. Blob URL is revoked on unmount or src change.
 */
export function AuthenticatedVideo({ src, style }: AuthenticatedVideoProps) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let objectUrl: string | null = null;
    let cancelled = false;

    const loadVideo = async () => {
      try {
        setLoading(true);
        setError(false);

        const response = await api.get(src, {
          responseType: 'blob',
        });

        if (cancelled) return;

        if (!response.data || !(response.data instanceof Blob)) {
          throw new Error('Invalid response data: expected Blob');
        }

        if (!response.data.type.startsWith('video/')) {
          throw new Error(`Invalid MIME type: expected video/, got ${response.data.type}`);
        }

        objectUrl = URL.createObjectURL(response.data);
        setBlobUrl(objectUrl);
      } catch (err) {
        if (cancelled) return;
        console.error('Failed to load authenticated video:', err);
        setError(true);
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    loadVideo();

    return () => {
      cancelled = true;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [src]);

  if (loading) {
    return (
      <Box
        style={style}
        sx={{
          display: "flex",
          justifyContent: "center",
          alignItems: "center"
        }}>
        <CircularProgress size={24} />
      </Box>
    );
  }

  if (error || !blobUrl) {
    return (
      <Box
        style={{
          ...style,
          backgroundColor: '#f5f5f5',
          color: '#999',
        }}
        sx={{
          display: "flex",
          justifyContent: "center",
          alignItems: "center"
        }}>Failed to load video
              </Box>
    );
  }

  return (
    <video
      src={blobUrl}
      controls
      preload="metadata"
      style={{ maxHeight: 300, maxWidth: '100%', borderRadius: 8, ...style }}
    />
  );
}
