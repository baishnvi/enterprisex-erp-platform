'use client';

import { createTheme } from '@mui/material/styles';

export const theme = createTheme({
  palette: {
    mode: 'light',
    primary: { main: '#10B981', light: '#34D399', dark: '#059669', contrastText: '#FFFFFF' },
    secondary: { main: '#0B1220', light: '#1B2A44', dark: '#070D18' },
    success: { main: '#10B981' },
    info: { main: '#0EA5E9' },
    warning: { main: '#F59E0B' },
    error: { main: '#EF4444' },
    background: { default: '#F4F7FB', paper: '#FFFFFF' },
    text: { primary: '#0B1220', secondary: '#64748B' },
    divider: '#E2E8F0',
  },
  shape: { borderRadius: 14 },
  typography: {
    fontFamily: 'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
    h1: { fontWeight: 750, letterSpacing: '-0.03em' },
    h2: { fontWeight: 750, letterSpacing: '-0.025em' },
    h3: { fontWeight: 700, letterSpacing: '-0.02em' },
    h4: { fontWeight: 700, letterSpacing: '-0.02em' },
    h5: { fontWeight: 700, letterSpacing: '-0.015em' },
    h6: { fontWeight: 700 },
    button: { textTransform: 'none', fontWeight: 650, letterSpacing: 0 },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        body: { backgroundColor: '#F4F7FB' },
      },
    },
    MuiPaper: {
      styleOverrides: {
        root: { backgroundImage: 'none' },
        rounded: { borderRadius: 14 },
      },
    },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: { borderRadius: 10, paddingInline: 16, minHeight: 38 },
        outlined: { borderColor: '#CBD5E1' },
      },
    },
    MuiIconButton: {
      styleOverrides: { root: { borderRadius: 10 } },
    },
    MuiTextField: {
      defaultProps: { size: 'small' },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          borderRadius: 10,
          backgroundColor: '#FFFFFF',
          '& fieldset': { borderColor: '#E2E8F0' },
          '&:hover fieldset': { borderColor: '#94A3B8' },
        },
      },
    },
    MuiSelect: {
      styleOverrides: { root: { borderRadius: 10, backgroundColor: '#FFFFFF' } },
    },
    MuiChip: {
      styleOverrides: {
        root: { fontWeight: 650, borderRadius: 8 },
        sizeSmall: { height: 25 },
      },
    },
    MuiTableCell: {
      styleOverrides: {
        head: { fontWeight: 700, color: '#475569', fontSize: 12, letterSpacing: '0.03em', textTransform: 'uppercase' },
        body: { fontSize: 13.5, color: '#1E293B' },
      },
    },
    MuiDialog: {
      styleOverrides: { paper: { borderRadius: 20, boxShadow: '0 24px 80px rgba(11,18,32,0.22)' } },
    },
    MuiAlert: {
      styleOverrides: { root: { borderRadius: 12, alignItems: 'center' } },
    },
    MuiTooltip: {
      styleOverrides: { tooltip: { borderRadius: 8, fontSize: 12 } },
    },
  },
});
