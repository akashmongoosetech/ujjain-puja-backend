import { env } from './src/config/env.js';
import { connectDatabase, disconnectDatabase } from './src/config/db.js';
import { createApp } from './src/app.js';
import { startSeoJobWorker, stopSeoJobWorker } from './src/services/seoJobQueueService.js';
import { Server as IoServer } from 'socket.io';
import jwt from 'jsonwebtoken';
import { User } from './src/models/User.js';
import { Admin } from './src/models/Admin.js';
import { verifyEmailTransport } from './src/services/emailService.js';
import { setSocketIO } from './src/services/notificationService.js';
import { setKnowledgeSyncSocketIO } from './src/services/rag/knowledgeSyncService.js';

async function startServer() {
  try {
    await connectDatabase();
    const app = createApp();
    startSeoJobWorker();

    const server = app.listen(env.port, () => {
      console.log(`[SERVER] Poojan API running on http://localhost:${env.port} (${env.nodeEnv})`);
      console.log(`[SERVER] Allowed CORS origins: ${env.allowedOrigins.join(', ')}`);
    });

    // Log SMTP health at boot (non-blocking; missing/broken SMTP must not stop the API).
    verifyEmailTransport().catch(() => {});

    const io = new IoServer(server, {
      cors: {
        origin: env.corsOrigins,
        credentials: true,
      },
      pingTimeout: 60000,
      pingInterval: 25000,
    });

    // Authenticated Socket.IO namespace: /notifications
    const notificationNs = io.of('/notifications');

    notificationNs.use(async (socket, next) => {
      try {
        const token =
          socket.handshake.auth?.token ||
          socket.handshake.query?.token ||
          (socket.handshake.headers.cookie || '')
            .split('; ')
            .find((c) => c.startsWith(`${env.jwtCookieName}=`))
            ?.split('=')[1];
        if (!token) {
          return next(new Error('Authentication token required.'));
        }

        const payload = jwt.verify(token, env.jwtSecret);

        if (payload.role === 'ADMIN') {
          const admin = await Admin.findById(payload.sub);
          if (!admin || admin.status !== 'ACTIVE') {
            return next(new Error('Admin account unavailable or disabled.'));
          }
          socket.data.role = 'ADMIN';
          socket.data.id = admin._id.toString();
          socket.data.account = admin;
          socket.join(`role:ADMIN`);
          socket.join(`user:ALL_ADMINS`);
          return next();
        }

        if (payload.role === 'USER') {
          const user = await User.findById(payload.sub);
          if (!user || user.deletedAt || user.status !== 'ACTIVE') {
            return next(new Error('User account is deactivated or no longer exists.'));
          }
          socket.data.role = 'USER';
          socket.data.id = user._id.toString();
          socket.data.account = user;
          socket.join(`role:USER`);
          socket.join(`user:${user._id.toString()}`);
          return next();
        }

        return next(new Error('Invalid token role.'));
      } catch (err) {
        return next(new Error('Invalid or expired authentication token.'));
      }
    });

    notificationNs.on('connection', (socket) => {
      console.log(`[SOCKET] Connected: ${socket.data.role}:${socket.data.id} (${socket.id})`);

      socket.on('disconnect', () => {
        console.log(`[SOCKET] Disconnected: ${socket.data.role}:${socket.data.id} (${socket.id})`);
      });
    });

    // Expose io instance for other modules to emit real-time events
    global.io = io;
    // Also inject into notificationService for better testability (HIGH-004)
    setSocketIO(io);
    // Inject into knowledgeSyncService for real-time knowledge sync updates
    setKnowledgeSyncSocketIO(io);

    const shutdown = async (signal) => {
      console.log(`\n[SERVER] Received ${signal}. Shutting down gracefully...`);
      stopSeoJobWorker();
      server.close(async () => {
        await disconnectDatabase();
        process.exit(0);
      });
    };

    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
  } catch (err) {
    console.error('[SERVER] Failed to start:', err.message);
    process.exit(1);
  }
}

startServer();
