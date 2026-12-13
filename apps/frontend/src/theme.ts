import { createTheme, Theme } from '@mui/material/styles';
import type { Direction } from './store/languageStore';

// Design tokens for modern, playful SaaS aesthetic
export const designTokens = {
  // Modern color palette - emerald/mint aligned with WhatsApp branding
  colors: {
    primary: {
      main: '#10B981', // Emerald
      light: '#34D399', // Mint
      dark: '#059669',
      gradient: 'linear-gradient(135deg, #10B981 0%, #34D399 100%)',
    },
    secondary: {
      main: '#84CC16', // Lime
      light: '#22C55E', // Green
      dark: '#65A30D',
      gradient: 'linear-gradient(135deg, #84CC16 0%, #22C55E 100%)',
    },
    accent: {
      main: '#14B8A6', // Teal
      light: '#06B6D4', // Cyan
      dark: '#0D9488',
      gradient: 'linear-gradient(135deg, #14B8A6 0%, #06B6D4 100%)',
    },
    success: {
      main: '#10B981',
      light: '#34D399',
      dark: '#059669',
      gradient: 'linear-gradient(135deg, #10B981 0%, #14B8A6 100%)',
    },
    warning: {
      main: '#F59E0B', // Warm amber
      light: '#FBBF24',
      dark: '#D97706',
    },
    error: {
      main: '#EF4444', // Coral red (softer)
      light: '#F87171',
      dark: '#DC2626',
    },
    info: {
      main: '#06B6D4',
      light: '#22D3EE',
      dark: '#0891B2',
    },
    background: {
      default: '#FAFBFC', // Soft off-white
      paper: '#FFFFFF',
      gradient: 'linear-gradient(180deg, #FAFBFC 0%, #F3F4F6 100%)',
    },
  },

  // Border radius scale
  borderRadius: {
    small: 12, // chips, buttons
    medium: 16, // cards
    large: 24, // modals
  },

  // Layered elevation system (softer shadows)
  shadows: {
    level1: '0 1px 3px rgba(0,0,0,0.08), 0 2px 6px rgba(0,0,0,0.04)',
    level2: '0 4px 12px rgba(0,0,0,0.08), 0 8px 24px rgba(0,0,0,0.04)',
    level3: '0 8px 24px rgba(0,0,0,0.12), 0 16px 48px rgba(0,0,0,0.08)',
  },

  // Animation timings
  transitions: {
    quick: '150ms', // hover, click feedback
    normal: '300ms', // transitions, page changes
    slow: '500ms', // complex animations, charts
  },
};

// Create theme with direction support for RTL languages
export const createAppTheme = (direction: Direction = 'ltr'): Theme => {
  // Use Heebo font for Hebrew (RTL), Inter for English (LTR)
  const fontFamily =
    direction === 'rtl'
      ? 'Heebo, Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
      : 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

  const headingFontFamily =
    direction === 'rtl'
      ? 'Heebo, "Plus Jakarta Sans", Inter, sans-serif'
      : '"Plus Jakarta Sans", Inter, sans-serif';

  return createTheme({
    direction,
    cssVariables: true,

    palette: {
    mode: 'light',
    primary: {
      main: designTokens.colors.primary.main,
      light: designTokens.colors.primary.light,
      dark: designTokens.colors.primary.dark,
    },
    secondary: {
      main: designTokens.colors.secondary.main,
      light: designTokens.colors.secondary.light,
      dark: designTokens.colors.secondary.dark,
    },
    error: {
      main: designTokens.colors.error.main,
      light: designTokens.colors.error.light,
      dark: designTokens.colors.error.dark,
    },
    warning: {
      main: designTokens.colors.warning.main,
      light: designTokens.colors.warning.light,
      dark: designTokens.colors.warning.dark,
    },
    info: {
      main: designTokens.colors.info.main,
      light: designTokens.colors.info.light,
      dark: designTokens.colors.info.dark,
    },
    success: {
      main: designTokens.colors.success.main,
      light: designTokens.colors.success.light,
      dark: designTokens.colors.success.dark,
    },
    background: {
      default: designTokens.colors.background.default,
      paper: designTokens.colors.background.paper,
    },
  },

  typography: {
    fontFamily,

    // Headings use Plus Jakarta Sans (or Heebo for RTL)
    h1: {
      fontFamily: headingFontFamily,
      fontWeight: 700,
      fontSize: '3rem',
      lineHeight: 1.2,
      letterSpacing: '-0.02em',
      '@media (max-width:600px)': {
        fontSize: '2rem',
      },
    },
    h2: {
      fontFamily: headingFontFamily,
      fontWeight: 700,
      fontSize: '2.5rem',
      lineHeight: 1.2,
      letterSpacing: '-0.01em',
      '@media (max-width:600px)': {
        fontSize: '1.75rem',
      },
    },
    h3: {
      fontFamily: headingFontFamily,
      fontWeight: 600,
      fontSize: '2rem',
      lineHeight: 1.3,
      '@media (max-width:600px)': {
        fontSize: '1.5rem',
      },
    },
    h4: {
      fontFamily: headingFontFamily,
      fontWeight: 600,
      fontSize: '1.75rem',
      lineHeight: 1.3,
      '@media (max-width:600px)': {
        fontSize: '1.5rem',
      },
    },
    h5: {
      fontFamily: headingFontFamily,
      fontWeight: 600,
      fontSize: '1.5rem',
      lineHeight: 1.4,
      '@media (max-width:600px)': {
        fontSize: '1.25rem',
      },
    },
    h6: {
      fontFamily: headingFontFamily,
      fontWeight: 600,
      fontSize: '1.25rem',
      lineHeight: 1.4,
      '@media (max-width:600px)': {
        fontSize: '1.1rem',
      },
    },

    // Body text uses Inter
    body1: {
      fontSize: '1rem',
      lineHeight: 1.6,
      fontWeight: 400,
    },
    body2: {
      fontSize: '0.875rem',
      lineHeight: 1.6,
      fontWeight: 400,
    },
    button: {
      textTransform: 'none', // No uppercase buttons
      fontWeight: 500,
      fontSize: '0.9375rem',
      letterSpacing: '0.01em',
    },
  },

  shape: {
    borderRadius: designTokens.borderRadius.small, // Default for most components
  },

  breakpoints: {
    values: {
      xs: 0,
      sm: 600,
      md: 900,
      lg: 1200,
      xl: 1536,
    },
  },

  components: {
    // Global baseline styles
    MuiCssBaseline: {
      styleOverrides: {
        body: {
          // Warm light scrollbars matching the soft off-white background
          scrollbarColor: '#c4c7cc #f0f1f3',
          '&::-webkit-scrollbar, & *::-webkit-scrollbar': {
            backgroundColor: '#f0f1f3',
            width: 10,
            height: 10,
          },
          '&::-webkit-scrollbar-thumb, & *::-webkit-scrollbar-thumb': {
            borderRadius: 8,
            backgroundColor: '#c4c7cc',
            minHeight: 24,
            border: '2px solid #f0f1f3',
          },
          '&::-webkit-scrollbar-thumb:focus, & *::-webkit-scrollbar-thumb:focus': {
            backgroundColor: '#a0a5ad',
          },
          '&::-webkit-scrollbar-thumb:active, & *::-webkit-scrollbar-thumb:active': {
            backgroundColor: '#a0a5ad',
          },
          '&::-webkit-scrollbar-thumb:hover, & *::-webkit-scrollbar-thumb:hover': {
            backgroundColor: '#a0a5ad',
          },
          '&::-webkit-scrollbar-corner, & *::-webkit-scrollbar-corner': {
            backgroundColor: '#f0f1f3',
          },
        },
        '@media (prefers-reduced-motion: reduce)': {
          '*': {
            animationDuration: '0.01ms !important',
            animationIterationCount: '1 !important',
            transitionDuration: '0.01ms !important',
          },
        },
      },
    },

    // Button styles - gradient backgrounds, no text transform
    MuiButton: {
      styleOverrides: {
        root: {
          borderRadius: designTokens.borderRadius.small,
          textTransform: 'none',
          fontWeight: 500,
          padding: '10px 20px',
          transition: `all ${designTokens.transitions.quick} ease-out`,
          '&:hover': {
            transform: 'translateY(-1px)',
            boxShadow: designTokens.shadows.level2,
          },
          '&:focus-visible': {
            outline: `3px solid ${designTokens.colors.primary.main}`,
            outlineOffset: '2px',
          },
          '@media (max-width:600px)': {
            minHeight: 48, // Larger tap targets on mobile
          },
          variants: [
            {
              props: { variant: 'contained', color: 'primary' },
              style: {
                background: designTokens.colors.primary.gradient,
                '&:hover': {
                  background: designTokens.colors.primary.gradient,
                  filter: 'brightness(1.05)',
                },
              },
            },
          ],
        },
        contained: {
          boxShadow: designTokens.shadows.level1,
        },
        outlined: {
          borderWidth: 2,
          '&:hover': {
            borderWidth: 2,
          },
        },
      },
    },

    // Card styles - rounded corners, subtle border, hover lift
    MuiCard: {
      styleOverrides: {
        root: {
          borderRadius: designTokens.borderRadius.medium,
          border: '1px solid rgba(0, 0, 0, 0.06)',
          boxShadow: designTokens.shadows.level1,
          transition: `all ${designTokens.transitions.quick} ease-out`,
          '&:hover': {
            boxShadow: designTokens.shadows.level2,
          },
          '@media (max-width:600px)': {
            borderRadius: designTokens.borderRadius.small, // Smaller on mobile
          },
        },
      },
    },

    // Chip styles - rounded, colored backgrounds
    MuiChip: {
      styleOverrides: {
        root: {
          borderRadius: designTokens.borderRadius.small,
          fontWeight: 500,
          fontSize: '0.875rem',
        },
        colorPrimary: {
          background: designTokens.colors.primary.gradient,
        },
        colorSecondary: {
          background: designTokens.colors.secondary.gradient,
        },
      },
    },

    // TextField styles - rounded, larger focus ring
    MuiTextField: {
      styleOverrides: {
        root: {
          '& .MuiOutlinedInput-root': {
            borderRadius: designTokens.borderRadius.small,
            transition: `all ${designTokens.transitions.quick} ease-out`,
            '&.Mui-focused': {
              boxShadow: `0 0 0 3px ${designTokens.colors.primary.main}20`,
            },
          },
        },
      },
    },

    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          borderRadius: designTokens.borderRadius.small,
          '&.Mui-focused .MuiOutlinedInput-notchedOutline': {
            borderWidth: 2,
          },
        },
      },
    },

    // AppBar styles - no shadow, bottom border
    MuiAppBar: {
      styleOverrides: {
        root: {
          boxShadow: 'none',
          borderBottom: '1px solid rgba(0, 0, 0, 0.08)',
          backgroundColor: designTokens.colors.background.paper,
        },
      },
    },

    // Paper styles
    MuiPaper: {
      styleOverrides: {
        root: {
          borderRadius: designTokens.borderRadius.medium,
        },
        elevation1: {
          boxShadow: designTokens.shadows.level1,
        },
        elevation2: {
          boxShadow: designTokens.shadows.level2,
        },
        elevation3: {
          boxShadow: designTokens.shadows.level3,
        },
      },
    },

    // Dialog styles - large border radius
    MuiDialog: {
      styleOverrides: {
        paper: {
          borderRadius: designTokens.borderRadius.large,
          '@media (max-width:600px)': {
            borderRadius: designTokens.borderRadius.medium,
            margin: 16,
          },
        },
      },
    },

    // Container styles
    MuiContainer: {
      styleOverrides: {
        root: {
          '@media (max-width:600px)': {
            paddingLeft: 16,
            paddingRight: 16,
          },
        },
      },
    },

    // Table container
    MuiTableContainer: {
      styleOverrides: {
        root: {
          borderRadius: designTokens.borderRadius.medium,
          '@media (max-width:600px)': {
            '&::-webkit-scrollbar': {
              height: 8,
            },
          },
        },
      },
    },

    // Tab styles
    MuiTab: {
      styleOverrides: {
        root: {
          textTransform: 'none',
          fontWeight: 500,
          fontSize: '0.9375rem',
          transition: `all ${designTokens.transitions.quick} ease-out`,
        },
      },
    },

    // IconButton styles
    MuiIconButton: {
      styleOverrides: {
        root: {
          transition: `all ${designTokens.transitions.quick} ease-out`,
          '&:hover': {
            transform: 'scale(1.1)',
          },
          '&:focus-visible': {
            outline: `3px solid ${designTokens.colors.primary.main}`,
            outlineOffset: '2px',
          },
          '@media (max-width:600px)': {
            minWidth: 48,
            minHeight: 48, // Larger tap targets on mobile
          },
        },
      },
    },

    // Switch styles
    MuiSwitch: {
      styleOverrides: {
        root: {
          '& .MuiSwitch-switchBase.Mui-checked': {
            color: designTokens.colors.primary.main,
          },
          '& .MuiSwitch-switchBase.Mui-checked + .MuiSwitch-track': {
            backgroundColor: designTokens.colors.primary.main,
          },
        },
      },
    },
  },
  });
};

// Default LTR theme for backward compatibility
export const muiTheme = createAppTheme('ltr');
