import { getStore } from '@netlify/blobs';
import { handleVoiceMessage } from '../lib/voice-handler.mjs';

export default (req, context) =>
  handleVoiceMessage(req, context, { getStore, fetch, env: process.env });

export const config = {
  path: '/api/voice-message',
  rateLimit: {
    windowLimit: 5,
    windowSize: 60,
    aggregateBy: ['ip', 'domain'],
  },
};
