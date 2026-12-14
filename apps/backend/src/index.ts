import 'dotenv/config';
import cors from 'cors';
import express from 'express';
import { chatStreamHandler } from './chat/stream.js';
import { dataRouter } from './routes/data.js';

const app = express();

app.use(
  cors({
    origin: process.env.CORS_ORIGIN ?? 'http://localhost:3000',
  })
);
app.use(express.json());

app.post('/api/chat', chatStreamHandler);
app.use('/api', dataRouter);

app.get('/health', (_req, res) => res.json({ ok: true }));

const port = Number(process.env.PORT) || 4000;
app.listen(port, () => {
  console.log(`Backend listening on http://localhost:${port}`);
});
