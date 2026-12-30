import { Router } from 'express';
import membersRouter from './members';
import challengesRouter from './challenges';
import insightsRouter from './insights';
import settingsRouter from './settings';
import exportsRouter from './exports';
import notificationsRouter from './notifications';
import seasonsRouter from './seasons';

// Everything under /api/manage is for the admin of the caller's own group (requireGroupAdmin is
// applied where this router is mounted). The group always comes from the session.
const router = Router();
router.use(membersRouter);
router.use(challengesRouter);
router.use(insightsRouter);
router.use(settingsRouter);
router.use(exportsRouter);
router.use(notificationsRouter);
router.use(seasonsRouter);

export default router;
