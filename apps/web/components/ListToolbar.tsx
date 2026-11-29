'use client';

import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import { Plus, RefreshCw, Search } from 'lucide-react';

interface ListToolbarProps {
  search: string;
  onSearch: (value: string) => void;
  onRefresh?: () => void;
  refreshing?: boolean;
  addLabel?: string;
  onAdd?: () => void;
  searchPlaceholder?: string;
}

export function ListToolbar({
  search,
  onSearch,
  onRefresh,
  refreshing = false,
  addLabel,
  onAdd,
  searchPlaceholder = 'Search records…',
}: ListToolbarProps) {
  return (
    <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center gap-2">
        <TextField
          size="small"
          value={search}
          onChange={(event) => onSearch(event.target.value)}
          placeholder={searchPlaceholder}
          sx={{ width: { xs: '100%', sm: 300 } }}
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <Search size={17} className="text-slate-400" />
              </InputAdornment>
            ),
          }}
        />
        {onRefresh && (
          <Tooltip title="Refresh data">
            <IconButton onClick={onRefresh} disabled={refreshing} aria-label="Refresh data" sx={{ border: '1px solid #E2E8F0' }}>
              <RefreshCw size={17} className={refreshing ? 'animate-spin' : ''} />
            </IconButton>
          </Tooltip>
        )}
      </div>
      {addLabel && onAdd && (
        <Button variant="contained" startIcon={<Plus size={17} />} onClick={onAdd} sx={{ alignSelf: { xs: 'stretch', sm: 'auto' } }}>
          {addLabel}
        </Button>
      )}
    </div>
  );
}
