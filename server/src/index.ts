import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { billingHealthHandler, checkoutHandler, planHandler, portalHandler, webhookHandler } from './billing.js';
import { authEmailHookHandler } from './authEmailHook.js';
import { contactHandler } from './contact.js';
import { emailHealth } from './email.js';
import { explainHandler } from './explain.js';
import { bookFileHandler, bookKeyHandler } from './bookFiles.js';
import { practiceHandler } from './practice.js';
import { vocabSentencesHandler, vocabTranslateHandler } from './vocabPlan.js';
import { drillHandler, overviewHandler, resultHandler, testHandler, translateHandler, reportHandler, reportsHandler, deleteReportHandler } from './coach.js';

const port = Number(process.env.PORT) || 4000;
const clientOrigin = process.env.CLIENT_ORIGIN ?? 'http://localhost:5173';

const app = express();

// Railway sits behind one proxy; req.ip must be the reader's address for the rate limit.
app.set('trust proxy', 1);

app.disable('x-powered-by');
app.use(helmet());
app.use(
  cors({
    origin: clientOrigin.split(',').map((value) => value.trim()),
  }),
);
// Stripe signs the exact bytes it sent, so this route reads the raw body (before express.json).
app.post('/api/stripe/webhook', express.raw({ type: 'application/json', limit: '1mb' }), (req, res) => {
  void webhookHandler(req, res);
});

// Supabase auth emails (signup, password reset...) arrive here signed; the check needs the raw body.
app.post('/api/auth/email-hook', express.raw({ type: '*/*', limit: '256kb' }), (req, res) => {
  void authEmailHookHandler(req, res);
});

// Writing practice chat (subscribers only; checked inside). Registered before the 32 kB parser:
// a long chat history can be bigger than that.
app.post('/api/practice', express.json({ limit: '256kb' }), (req, res) => {
  void practiceHandler(req, res);
});

// A conversation review carries the whole transcript.
app.post('/api/coach/report', express.json({ limit: '256kb' }), (req, res) => {
  void reportHandler(req, res);
});

app.use(express.json({ limit: '32kb' }));

// AI coach (subscribers only; checked inside).
app.get('/api/coach/overview', (req, res) => {
  void overviewHandler(req, res);
});
app.post('/api/coach/drill', (req, res) => {
  void drillHandler(req, res);
});
app.post('/api/coach/test', (req, res) => {
  void testHandler(req, res);
});
app.post('/api/coach/result', (req, res) => {
  void resultHandler(req, res);
});
app.post('/api/coach/translate', (req, res) => {
  void translateHandler(req, res);
});
app.post('/api/vocab/translate', (req, res) => {
  void vocabTranslateHandler(req, res);
});
app.post('/api/vocab/sentences', (req, res) => {
  void vocabSentencesHandler(req, res);
});
app.get('/api/coach/reports', (req, res) => {
  void reportsHandler(req, res);
});
app.delete('/api/coach/reports/:id', (req, res) => {
  void deleteReportHandler(req, res);
});

app.get('/health', (_req, res) => {
  res.json({ ok: true, service: 'bookeep-server' });
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'bookeep-server' });
});

// Public values only. The service role key must never be returned here.
app.get('/api/config', (_req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.json({
    supabaseUrl: process.env.SUPABASE_URL ?? '',
    supabasePublishableKey: process.env.SUPABASE_PUBLISHABLE_KEY ?? '',
  });
});

// Explains a selected word or phrase from a book, in simple English or Finnish.
app.post('/api/explain', (req, res) => {
  void explainHandler(req, res);
});

// Book PDFs for the reader, encrypted; the key comes separately. Plain files never leave storage.
app.get('/api/books/:id/file', (req, res) => {
  void bookFileHandler(req, res);
});

app.get('/api/books/:id/key', (req, res) => {
  void bookKeyHandler(req, res);
});

// Subscription: Stripe Checkout (with the free trial) and Stripe's billing portal.
app.get('/api/billing/plan', (req, res) => {
  void planHandler(req, res);
});

app.get('/api/billing/health', billingHealthHandler);

app.post('/api/billing/checkout', (req, res) => {
  void checkoutHandler(req, res);
});

app.post('/api/billing/portal', (req, res) => {
  void portalHandler(req, res);
});

app.get('/api/email/health', (_req, res) => {
  res.json(emailHealth());
});

// Contact form: delivered to contact@bookeep.cloud through Resend.
app.post('/api/contact', (req, res) => {
  void contactHandler(req, res);
});

app.listen(port, '0.0.0.0', () => {
  console.log(`Bookeep server listening on ${port}`);
});
