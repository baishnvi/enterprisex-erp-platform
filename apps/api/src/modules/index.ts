import { Router } from 'express';
import { authRouter } from './auth';
import { vendorRouter } from './vendors';
import { accountRouter } from './accounts';
import { procurementRouter } from './procurement';
import { inventoryRouter } from './inventory';
import { salesRouter } from './sales';
import { financeRouter } from './finance';
import { approvalRouter } from './approvals';
import { integrationRouter } from './integrations';
import { workflowRouter } from './workflows';
import { reportRouter } from './reports';
import { auditRouter } from './audit';

export const apiRouter = Router();

apiRouter.use('/auth', authRouter);
apiRouter.use('/vendors', vendorRouter);
apiRouter.use('/accounts', accountRouter);
apiRouter.use('/procurement', procurementRouter);
apiRouter.use('/inventory', inventoryRouter);
apiRouter.use('/sales', salesRouter);
apiRouter.use('/finance', financeRouter);
apiRouter.use('/approvals', approvalRouter);
apiRouter.use('/integrations', integrationRouter);
apiRouter.use('/workflows', workflowRouter);
apiRouter.use('/reports', reportRouter);
apiRouter.use('/audit', auditRouter);
