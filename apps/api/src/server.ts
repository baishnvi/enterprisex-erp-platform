import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { StatusCodes } from 'http-status-codes';
import { apiRouter } from './modules';
import { errorHandler, requestIdMiddleware } from './middleware';

const app = express();

app.disable('x-powered-by');
app.use(helmet());
app.use(
  cors({
    origin: process.env.WEB_URL?.split(',') ?? ['http://localhost:3000'],
    credentials: true,
  }),
);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(requestIdMiddleware);
app.use(
  '/api',
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 1000,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests' } },
  }),
);

app.get('/health', (_req, res) => {
  res.status(StatusCodes.OK).json({ status: 'ok', service: 'enterprisex-api', uptime: process.uptime() });
});

app.get('/api/health', (_req, res) => {
  res.status(StatusCodes.OK).json({ status: 'ok', service: 'enterprisex-api' });
});

app.use('/api', apiRouter);

app.use((_req, res) => {
  res.status(StatusCodes.NOT_FOUND).json({
    success: false,
    error: { code: 'NOT_FOUND', message: 'Endpoint not found' },
    meta: { requestId: res.locals.requestId },
  });
});

app.use(errorHandler);

const port = Number(process.env.PORT || 4000);
if (require.main === module) {
  app.listen(port, () => {
    console.log(`EnterpriseX API listening on http://localhost:${port}`);
  });
}

export default app;
