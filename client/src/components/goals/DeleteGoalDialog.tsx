import React from 'react';
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Typography,
} from '@mui/material';
import { useDeleteGoal } from '../../hooks/useGoals';
import { useToast } from '../Toast';

/** "Delete this goal?" confirmation, shared by the goal detail and the not-approved goal cards. */
export default function DeleteGoalDialog({
  open,
  goalId,
  onClose,
  onDeleted,
}: {
  open: boolean;
  goalId: string;
  onClose: () => void;
  /** Called after the goal is gone (the dialog has closed itself) */
  onDeleted?: () => void;
}) {
  const { showToast } = useToast();
  const deleteGoal = useDeleteGoal();

  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs">
      <DialogTitle>Delete this goal?</DialogTitle>
      <DialogContent>
        <Typography variant="body2">
          The goal and all of its entries will be deleted. This can&apos;t be undone.
        </Typography>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button variant="outlined" onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant="contained"
          color="error"
          disabled={deleteGoal.isPending}
          onClick={async () => {
            try {
              await deleteGoal.mutateAsync(goalId);
              showToast({ message: 'Goal deleted', severity: 'info' });
              onClose();
              onDeleted?.();
            } catch {
              showToast({ message: 'Could not delete the goal.', severity: 'error' });
            }
          }}
        >
          Delete
        </Button>
      </DialogActions>
    </Dialog>
  );
}
