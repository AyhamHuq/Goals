import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { validate } from '../../middleware/validate';
import { memberOf } from '../../middleware/requireAuth';
import { appToday } from '../../services/appClock';
import {
  buildExportDownload,
  createExport,
  EXPORT_FILES,
  listExports,
  resolveExportRange,
} from '../../services/exportService';

const router = Router();

const createSchema = z.object({
  files: z.array(z.enum(EXPORT_FILES)).min(1).max(EXPORT_FILES.length),
  range: z.enum(['month', 'year', 'all', 'custom']),
  from: z.string().optional(),
  to: z.string().optional(),
});

// GET /api/manage/exports — the last few exports
router.get('/exports', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    res.json({ exports: await listExports(memberOf(req).group_id) });
  } catch (err) {
    next(err);
  }
});

// POST /api/manage/exports — remember what to export; the client then downloads it
router.post(
  '/exports',
  validate(createSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const me = memberOf(req);
      const body = req.body as z.infer<typeof createSchema>;
      const range = resolveExportRange(body.range, appToday(), body);
      if (!range) {
        res.status(400).json({ error: 'A custom range needs a from and to date (YYYY-MM-DD), from before to' });
        return;
      }
      const files = EXPORT_FILES.filter((f) => body.files.includes(f)); // unique, in a fixed order
      res.status(201).json({ export: await createExport(me.group_id, me.id, files, range) });
    } catch (err) {
      next(err);
    }
  },
);

// GET /api/manage/exports/:id/download — a CSV, or a zip when it has several files
router.get('/exports/:id/download', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const download = await buildExportDownload(memberOf(req).group_id, req.params.id);
    if (!download) {
      res.status(404).json({ error: 'Export not found' });
      return;
    }
    res.setHeader('Content-Type', download.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${download.filename}"`);
    res.send(download.body);
  } catch (err) {
    next(err);
  }
});

export default router;
