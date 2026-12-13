import { Box, Typography } from '@mui/material';

export const VersionFooter = () => {
  return (
    <Box sx={{ flexShrink: 0, py: 1, textAlign: 'center' }}>
      <Typography variant="caption" sx={{
        color: "text.secondary"
      }}>
        v{__APP_VERSION__}
      </Typography>
    </Box>
  );
};
