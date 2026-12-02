import dns from 'dns';
import mongoose from 'mongoose';

async function connectWithUri(mongoUri) {
  const conn = await mongoose.connect(mongoUri);
  console.log(`MongoDB connected successfully (host: ${conn.connection.host}, db: ${conn.connection.name})`);
  return conn;
}

/**
 * Connects to MongoDB Atlas using the MONGODB_URI environment variable.
 * Never logs connection strings or credentials.
 */
export async function connectDB() {
  const mongoUri = process.env.MONGODB_URI;

  if (!mongoUri) {
    throw new Error('MONGODB_URI is missing in environment variables. Please configure backend/.env.');
  }

  try {
    return await connectWithUri(mongoUri);
  } catch (error) {
    const isSrvRefused =
      mongoUri.startsWith('mongodb+srv://') &&
      error.message.includes('querySrv ECONNREFUSED');

    const dnsServers = dns.getServers();
    const onlyLoopbackDns =
      dnsServers.length > 0 &&
      dnsServers.every((s) => s === '127.0.0.1' || s === '::1');

    // Node.js on Windows may default c-ares to 127.0.0.1 where no local DNS server listens on :53
    if (isSrvRefused && onlyLoopbackDns) {
      try {
        dns.setServers(['8.8.8.8', '1.1.1.1']);
        return await connectWithUri(mongoUri);
      } catch (retryError) {
        console.error(`MongoDB connection failed: ${retryError.message}`);
        throw retryError;
      }
    }

    console.error(`MongoDB connection failed: ${error.message}`);
    throw error;
  }
}

export function getDatabaseStatus() {
  const states = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting',
  };
  const readyState = mongoose.connection.readyState;

  return {
    connected: readyState === 1,
    state: states[readyState] || 'unknown',
  };
}
