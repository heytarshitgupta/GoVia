import { Server } from 'socket.io';
import env from '../config/env.js';
import { query } from '../config/db.js';
import { verifyToken } from '../middleware/auth.js';
import { SOCKET_EVENTS } from '../config/constants.js';
import { logger } from '../utils/logger.js';
import { recordSocketEvent, setSocketConnections } from '../utils/metrics.js';

let ioInstance = null;

const userRoom = (userId) => `user:${userId}`;
const rideRoom = (rideId) => `ride:${rideId}`;

export function getIO() {
  return ioInstance;
}

export function emitToUser(userId, event, payload) {
  if (!ioInstance) return;
  ioInstance.to(userRoom(userId)).emit(event, payload);
  recordSocketEvent();
}

export function emitToRide(rideId, event, payload) {
  if (!ioInstance) return;
  ioInstance.to(rideRoom(rideId)).emit(event, payload);
  recordSocketEvent();
}

// Exported so the authorization rule can be exercised without a live socket.
export async function canAccessRide(user, rideId) {
  if (user.role === 'ADMIN') return true;
  const result = await query('SELECT rider_id, driver_id FROM rides WHERE ride_id = $1', [rideId]);
  if (result.rowCount === 0) return false;
  const ride = result.rows[0];
  return Number(ride.rider_id) === Number(user.user_id) || Number(ride.driver_id) === Number(user.user_id);
}

export function initSocket(server) {
  ioInstance = new Server(server, {
    cors: { origin: env.frontendUrl, methods: ['GET', 'POST'] },
    connectionStateRecovery: { maxDisconnectionDuration: 2 * 60 * 1000 },
  });

  ioInstance.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token
        || (socket.handshake.headers.authorization || '').replace(/^Bearer /, '');
      if (!token) return next(new Error('Authentication required'));
      const payload = verifyToken(token);
      const result = await query('SELECT user_id, name, role FROM users WHERE user_id = $1', [payload.sub]);
      if (result.rowCount === 0) return next(new Error('Account not found'));
      socket.user = result.rows[0];
      return next();
    } catch {
      return next(new Error('Invalid or expired token'));
    }
  });

  ioInstance.on('connection', (socket) => {
    const { user_id: userId, role, name } = socket.user;
    socket.join(userRoom(userId));
    setSocketConnections(ioInstance.engine.clientsCount);
    logger.info('socket_connected', { userId, role });

    socket.emit('connection_ready', { userId: Number(userId), role, name });

    socket.on('ride:subscribe', async ({ rideId } = {}, acknowledge) => {
      try {
        const id = Number(rideId);
        if (!Number.isInteger(id)) throw new Error('Invalid ride id');
        if (!(await canAccessRide(socket.user, id))) throw new Error('Not authorized for this ride');
        socket.join(rideRoom(id));
        if (typeof acknowledge === 'function') acknowledge({ ok: true, room: rideRoom(id) });
      } catch (error) {
        if (typeof acknowledge === 'function') acknowledge({ ok: false, error: error.message });
      }
    });

    socket.on('ride:unsubscribe', ({ rideId } = {}) => {
      const id = Number(rideId);
      if (Number.isInteger(id)) socket.leave(rideRoom(id));
    });

    socket.on('disconnect', () => {
      setSocketConnections(ioInstance.engine.clientsCount);
      logger.info('socket_disconnected', { userId });
    });
  });

  return ioInstance;
}

export const sockets = { SOCKET_EVENTS, userRoom, rideRoom };
