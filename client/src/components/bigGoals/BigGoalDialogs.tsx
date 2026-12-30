import React, { useState } from 'react';
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import { useDeleteBigGoal, useUpdateBigGoal } from '../../hooks/useBigGoals';
import { useToast } from '../Toast';
import { errorMessage } from '../../utils/apiError';
import BigGoalFields, { BigGoalValues } from './BigGoalFields';
import type { BigGoal } from '../../types';

/** Change the name, why or by when. Mounted only while open. */
export function EditBigGoalDialog({ goal, onClose }: { goal: BigGoal; onClose: () => void }) {
  const { showToast } = useToast();
  const update = useUpdateBigGoal();
  const [values, setValues] = useState<BigGoalValues>({
    title: goal.title,
    note: goal.note ?? '',
    targetDate: goal.target_date ?? '',
  });
  const [titleError, setTitleError] = useState<string>();

  const save = async () => {
    if (!values.title.trim()) {
      setTitleError('Name your big goal.');
      return;
    }
    try {
      await update.mutateAsync({
        id: goal.id,
        data: { title: values.title.trim(), note: values.note.trim() || null, target_date: values.targetDate || null },
      });
      showToast({ message: 'Big goal updated', severity: 'success' });
      onClose();
    } catch (err) {
      showToast({ message: errorMessage(err, 'Could not save the big goal.'), severity: 'error' });
    }
  };

  return (
    <Dialog open onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>Edit big goal</DialogTitle>
      <DialogContent>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <BigGoalFields values={values} onChange={(patch) => setValues((v) => ({ ...v, ...patch }))} error={titleError} />
        </Box>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button variant="outlined" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="contained" onClick={() => void save()} disabled={update.isPending}>
          Save
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export function DeleteBigGoalDialog({
  goal,
  onClose,
  onDeleted,
}: {
  goal: BigGoal;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const { showToast } = useToast();
  const remove = useDeleteBigGoal();
  return (
    <Dialog open onClose={onClose} maxWidth="xs">
      <DialogTitle>Delete this big goal?</DialogTitle>
      <DialogContent>
        <Typography variant="body2">Its smaller goals and their entries stay. This can&apos;t be undone.</Typography>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button variant="outlined" onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant="contained"
          color="error"
          disabled={remove.isPending}
          onClick={async () => {
            try {
              await remove.mutateAsync(goal.id);
              showToast({ message: 'Big goal deleted', severity: 'info' });
              onDeleted();
            } catch {
              showToast({ message: 'Could not delete the big goal.', severity: 'error' });
            }
          }}
        >
          Delete
        </Button>
      </DialogActions>
    </Dialog>
  );
}
