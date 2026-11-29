'use client';

import TextField, { type TextFieldProps } from '@mui/material/TextField';

interface FormFieldProps extends Omit<TextFieldProps, 'label'> {
  label: string;
  hint?: string;
}

export function FormField({ label, hint, helperText, ...props }: FormFieldProps) {
  return (
    <TextField
      fullWidth
      label={label}
      helperText={helperText ?? hint}
      margin="dense"
      {...props}
    />
  );
}
