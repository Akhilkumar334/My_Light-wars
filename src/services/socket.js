import { io } from 'socket.io-client';

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || undefined;

class SocketService {
  constructor() {
    this.socket = null;
  }

  connect() {
    if (this.socket) {
      if (!this.socket.connected) {
        this.socket.connect();
      }
      return this.socket;
    }

    this.socket = io(SOCKET_URL, {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 800,
      reconnectionDelayMax: 4000,
      timeout: 10000,
    });

    return this.socket;
  }

  getSocket() {
    return this.connect();
  }

  emitAck(event, payload = {}) {
    const socket = this.connect();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        resolve({ ok: false, error: 'Server request timed out.' });
      }, 8000);

      socket.emit(event, payload, (response) => {
        clearTimeout(timer);
        resolve(response || { ok: false, error: 'Empty server response.' });
      });
    });
  }

  disconnect() {
    if (this.socket) {
      this.socket.disconnect();
    }
  }
}

export const socketService = new SocketService();
