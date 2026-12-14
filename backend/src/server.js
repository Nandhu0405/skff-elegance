import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { connectDB, getDatabaseStatus } from './config/db.js';
import authRoutes from './routes/authRoutes.js';
import productRoutes from './routes/productRoutes.js';
import inventoryRoutes from './routes/inventoryRoutes.js';
import orderRoutes from './routes/orderRoutes.js';
import quotationRoutes from './routes/quotationRoutes.js';
import sampleRequestRoutes from './routes/sampleRequestRoutes.js';
import wishlistRoutes from './routes/wishlistRoutes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load environment variables from backend/.env
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const app = express();
const PORT = process.env.PORT || 5000;

const rawCorsOrigin = process.env.CORS_ORIGIN || 'http://localhost:5173';
const corsOrigin = rawCorsOrigin.includes(',')
  ? rawCorsOrigin.split(',').map((origin) => origin.trim())
  : rawCorsOrigin.trim();

// Security headers & core middleware (CSP disabled so frontend integration is unaffected)
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);
app.use(cors({ origin: corsOrigin, credentials: true }));
app.use(express.json({ limit: '100kb' }));

// Health check endpoint for backend and database status
app.get('/api/health', (req, res) => {
  const dbStatus = getDatabaseStatus();
  const statusCode = dbStatus.connected ? 200 : 503;

  res.status(statusCode).json({
    status: dbStatus.connected ? 'ok' : 'degraded',
    server: 'running',
    database: dbStatus.state,
    timestamp: new Date().toISOString(),
  });
});

// Authentication, Product, Inventory, Order, Quotation, Sample Request & Wishlist routes
app.use('/api/auth', authRoutes);
app.use('/api/products', productRoutes);
app.use('/api/inventory', inventoryRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/quotations', quotationRoutes);
app.use('/api/sample-requests', sampleRequestRoutes);
app.use('/api/wishlist', wishlistRoutes);

// Consistent JSON 404 handler for unknown API and non-API routes
app.use((_req, res) => {
  return res.status(404).json({
    success: false,
    message: 'Route not found',
  });
});

// Safe JSON & fallback error handler
app.use((err, _req, res, _next) => {
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({
      success: false,
      message: 'Request payload exceeds the 100kb limit.',
    });
  }
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({
      success: false,
      message: 'Invalid JSON payload in request body.',
    });
  }
  return res.status(err.statusCode || 500).json({
    success: false,
    message: err.statusCode ? err.message : 'Internal server error.',
  });
});

// Connect to MongoDB before starting the HTTP server
async function startServer() {
  try {
    await connectDB();
    app.listen(PORT, () => {
      console.log(`SKFF backend server listening on port ${PORT} (${process.env.NODE_ENV || 'development'})`);
    });
  } catch (error) {
    console.error(`Failed to start SKFF backend server: ${error.message}`);
    process.exit(1);
  }
}

if (process.env.SKIP_AUTO_START !== 'true') {
  startServer();
}

export { app };
