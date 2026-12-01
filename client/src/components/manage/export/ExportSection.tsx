import React, { useState } from 'react';
import { format, parseISO } from 'date-fns';
import { Alert, Box, Button, ButtonBase, CircularProgress, TextField, Typography } from '@mui/material';
import { useCreateExport, useExports } from '../../../hooks/useManage';
import { exportDownloadUrl, type ExportFile, type ExportRange } from '../../../api/manage';
import { CARD_SX, COLORS, SECTION_LABEL_SX } from '../../../theme/tokens';
import { useIsDesktop } from '../../shell/shell';
import { errorMessage } from '../errorMessage';
import { plural } from '../format';

const FILES: Array<{ key: ExportFile; name: string; sub: string }> = [
  { key: 'activity', name: 'Activity log', sub: 'Every entry: who, goal, amount, date' },
  { key: 'goals', name: 'Goals', sub: 'Targets, frequency, type and unit' },
  { key: 'weekly', name: 'Weekly summary', sub: 'Pace per person per week' },
  { key: 'challenges', name: 'Challenges', sub: 'Dates, prize, leader changes, winner' },
];

const RANGES: Array<{ key: ExportRange; label: string }> = [
  { key: 'month', label: 'Last month' },
  { key: 'year', label: 'This year' },
  { key: 'all', label: 'All time' },
  { key: 'custom', label: 'Custom' },
];

/** Starts a file download without leaving the page. */
function startDownload(url: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Manage group → Export: pick files and dates, download CSVs (a zip when there are several). */
export default function ExportSection() {
  const desktop = useIsDesktop();
  const exports = useExports();
  const create = useCreateExport();
  const [files, setFiles] = useState<ExportFile[]>(['activity', 'goals', 'weekly']);
  const [range, setRange] = useState<ExportRange>('month');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [error, setError] = useState<string | null>(null);

  const customOk = range !== 'custom' || (/^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to);
  const ready = files.length > 0 && customOk;

  const toggle = (key: ExportFile) =>
    setFiles((cur) => (cur.includes(key) ? cur.filter((f) => f !== key) : [...cur, key]));

  const download = async () => {
    setError(null);
    try {
      const record = await create.mutateAsync({ files, range, ...(range === 'custom' ? { from, to } : {}) });
      startDownload(exportDownloadUrl(record.id));
    } catch (err) {
      setError(errorMessage(err, 'Could not create the export.'));
    }
  };

  const form = (
    <Box component="section" aria-label="New export" sx={{ ...CARD_SX, borderRadius: desktop ? '22px' : '18px', p: desktop ? 2.5 : 1.75, display: 'flex', flexDirection: 'column', gap: 2.25, flex: desktop ? '2 1 480px' : undefined, minWidth: 0 }}>
      {desktop && <Typography component="h2" sx={{ fontSize: 18, fontWeight: 600 }}>New export</Typography>}
      <Box component="fieldset" sx={{ border: 'none', m: 0, p: 0, display: 'grid', gridTemplateColumns: desktop ? 'repeat(auto-fill, minmax(220px, 1fr))' : '1fr', gap: 1.25 }}>
        <Box component="legend" sx={{ ...SECTION_LABEL_SX, p: 0, mb: 1 }}>What to include</Box>
        {FILES.map((f) => {
          const on = files.includes(f.key);
          return (
            <Box key={f.key} component="label" sx={{ display: 'flex', gap: 1.5, alignItems: 'flex-start', p: 1.75, borderRadius: '16px', border: `1px solid ${on ? COLORS.ink : COLORS.border}`, cursor: 'pointer' }}>
              <Box component="input" type="checkbox" checked={on} onChange={() => toggle(f.key)} sx={{ width: 20, height: 20, mt: '2px', accentColor: COLORS.ink, flexShrink: 0 }} />
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                <Typography component="span" sx={{ fontSize: 15, fontWeight: 600 }}>{f.name}</Typography>
                <Typography component="span" sx={{ fontSize: 13, color: COLORS.muted }}>{f.sub}</Typography>
              </Box>
            </Box>
          );
        })}
      </Box>

      <Box component="fieldset" sx={{ border: 'none', m: 0, p: 0 }}>
        <Box component="legend" sx={{ ...SECTION_LABEL_SX, p: 0, mb: 1 }}>Date range</Box>
        <Box role="radiogroup" aria-label="Date range" sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
          {RANGES.map((r) => {
            const selected = range === r.key;
            return (
              <ButtonBase
                key={r.key}
                role="radio"
                aria-checked={selected}
                onClick={() => setRange(r.key)}
                sx={{ height: 40, px: 2.25, flex: desktop ? undefined : '1 1 0', borderRadius: '12px', border: selected ? `2px solid ${COLORS.ink}` : `1px solid ${COLORS.control}`, bgcolor: COLORS.surface, fontSize: 14, fontWeight: 600 }}
              >
                {r.label}
              </ButtonBase>
            );
          })}
        </Box>
        {range === 'custom' && (
          <Box sx={{ display: 'flex', gap: 1.25, mt: 1.5, flexWrap: 'wrap' }}>
            <TextField size="small" type="date" label="From" value={from} onChange={(e) => setFrom(e.target.value)} InputLabelProps={{ shrink: true }} />
            <TextField size="small" type="date" label="To" value={to} onChange={(e) => setTo(e.target.value)} InputLabelProps={{ shrink: true }} error={from !== '' && to !== '' && from > to} />
          </Box>
        )}
      </Box>

      {error && <Alert severity="error" role="alert">{error}</Alert>}
      <Box sx={{ display: 'flex', justifyContent: desktop ? 'flex-end' : 'stretch' }}>
        <Button variant="contained" size="large" disabled={!ready || create.isPending} onClick={() => void download()} sx={{ width: desktop ? undefined : '100%' }}>
          {files.length === 0 ? 'Pick a file' : `Download ${files.length} CSV${files.length === 1 ? '' : 's'}`}
        </Button>
      </Box>
    </Box>
  );

  const recent = (
    <Box component="section" aria-label="Recent exports" sx={{ display: 'flex', flexDirection: 'column', gap: 1, flex: desktop ? '1 1 300px' : undefined, minWidth: 0, ...(desktop ? { ...CARD_SX, borderRadius: '22px', p: 2.5 } : {}) }}>
      <Typography component="h2" sx={{ ...SECTION_LABEL_SX, mx: desktop ? 0 : 0.5 }}>Recent exports</Typography>
      {exports.isLoading && <CircularProgress size={22} />}
      {exports.isSuccess && exports.data.length === 0 && (
        <Typography sx={{ fontSize: 14, color: COLORS.muted }}>Nothing exported yet.</Typography>
      )}
      {exports.data && exports.data.length > 0 && (
        <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, ...(desktop ? {} : { ...CARD_SX, borderRadius: '18px' }), '& > li + li': { borderTop: `1px solid ${COLORS.divider}` } }}>
          {exports.data.map((e) => (
            <Box key={e.id} component="li" sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py: 1.5, px: desktop ? 0 : 1.75 }}>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography sx={{ fontSize: 14, fontWeight: 600 }}>{e.range_label} · {plural(e.files.length, 'file')}</Typography>
                <Typography sx={{ fontSize: 12, color: COLORS.muted }}>
                  {format(parseISO(e.created_at), 'MMM d')}{e.created_by_name ? ` by ${e.created_by_name}` : ''}
                </Typography>
              </Box>
              <Box component="a" href={exportDownloadUrl(e.id)} sx={{ fontSize: 13, fontWeight: 600, color: COLORS.ink }}>
                Download
              </Box>
            </Box>
          ))}
        </Box>
      )}
    </Box>
  );

  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', flexDirection: desktop ? 'row' : 'column', gap: desktop ? 3 : 2.25, alignItems: desktop ? 'flex-start' : 'stretch' }}>
      {form}
      {recent}
    </Box>
  );
}
