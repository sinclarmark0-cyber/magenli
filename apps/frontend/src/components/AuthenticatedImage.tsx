import { useState, useEffect } from 'react';
import { CircularProgress, Box } from '@mui/material';
import { api } from '../services/api';

interface AuthenticatedImageProps {
  src: string;
  alt: string;
  style?: React.CSSProperties;
}

/**
 * Securely loads images that require authentication
 *
 * Security benefits:
 * - Token sent in Authorization header (not query params)
 * - Token not exposed in browser history or server logs
 * - No token leakage via Referer header
 * - Uses blob URLs which are revoked on unmount or src change
 */
export function AuthenticatedImage({ src, alt, style }: AuthenticatedImageProps) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let objectUrl: string | null = null;
    let cancelled = false;

    const loadImage = async () => {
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

        if (!response.data.type.startsWith('image/')) {
          throw new Error(`Invalid MIME type: expected image/, got ${response.data.type}`);
        }

        objectUrl = URL.createObjectURL(response.data);
        setBlobUrl(objectUrl);
      } catch (err) {
        if (cancelled) return;
        console.error('Failed to load authenticated image:', err);
        setError(true);
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    loadImage();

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
        }}>Failed to load
              </Box>
    );
  }

  return <img src={blobUrl} alt={alt} style={style} />;
}
